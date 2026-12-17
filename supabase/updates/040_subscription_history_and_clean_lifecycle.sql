-- ============================================================================
-- Sallatak (سلتك) Database Update #040:
-- Clean Subscription Lifecycle, Immutable Audit History & Admin Store Detail RPCs
-- ============================================================================
-- Fixes two issues in `public.store_subscriptions`:
--   1. Previously, expiring the current subscription via `admin_manage_store_subscription`
--      left the old row with status = 'active' (is_current = false) and inserted a fake
--      duplicate row with starts_at = now() and status = 'expired'.
--      Now, marking the SAME plan as 'expired' updates the current row in-place cleanly
--      (preserving starts_at and avoiding duplicate rows).
--   2. Previously, upgrading/renewing/replacing a subscription only set `is_current = false`
--      without closing the old row's `status`, so historical rows still looked 'active' or
--      'trial' in the history table.
--      Now, every superseded row is cleanly closed (`is_current = false`, `status = 'expired'`,
--      `closed_at = now()`, and an explicit `ended_reason`).
--
-- Also adds:
--   * Audit columns on `public.store_subscriptions`: `source`, `ended_reason`, `closed_at`,
--     `note`, `created_by`.
--   * One-time backfill for existing historical records.
--   * `public.get_admin_store_detail(p_store_id uuid)` for the dedicated Admin Store page.
--   * `public.get_admin_store_subscriptions_history(p_store_id uuid)` ordered descending
--     (current / newest subscription first).
-- ============================================================================

-- 1. Add audit columns to `public.store_subscriptions`
alter table public.store_subscriptions
  add column if not exists source text not null default 'admin_manual',
  add column if not exists ended_reason text,
  add column if not exists closed_at timestamptz,
  add column if not exists note text,
  add column if not exists created_by uuid references public.profiles(id) on delete set null;

create index if not exists store_subscriptions_store_history_idx
  on public.store_subscriptions (store_id, is_current desc, starts_at desc, created_at desc);

-- 2. Backfill `source`, `status`, `ended_reason`, and `closed_at` for existing rows
update public.store_subscriptions ss
set source = case
  when ss.status = 'trial' then 'trial'
  when exists (
    select 1 from public.deposit_requests dr where dr.subscription_id = ss.id
  ) then 'deposit'
  when exists (
    select 1 from public.platform_gift_code_redemptions gr where gr.subscription_id = ss.id
  ) then 'gift_code'
  when exists (
    select 1 from public.plans p where p.id = ss.plan_id and p.code = 'free'
  ) then 'free_default'
  else 'admin_manual'
end
where ss.source = 'admin_manual';

-- Close any legacy non-current rows that were left as 'active' or 'trial'
update public.store_subscriptions ss
set
  ended_reason = coalesce(
    ss.ended_reason,
    case
      when ss.ends_at is not null and ss.ends_at <= now() then 'expired'
      when ss.status = 'trial' then 'upgraded'
      else 'replaced'
    end
  ),
  closed_at = coalesce(ss.closed_at, ss.ends_at, ss.created_at),
  status = 'expired'
where ss.is_current = false
  and ss.status in ('active', 'trial');

-- Ensure expired current rows also have closed_at / ended_reason populated
update public.store_subscriptions ss
set
  ended_reason = coalesce(ss.ended_reason, 'expired'),
  closed_at = coalesce(ss.closed_at, ss.ends_at, ss.created_at)
where ss.status = 'expired'
  and ss.closed_at is null;

-- 3. Update `create_default_store_subscription()` to tag `source`
create or replace function public.create_default_store_subscription()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trial_cfg jsonb;
  v_trial_enabled boolean := true;
  v_trial_days int := 30;
  v_pro_plan_id uuid;
  v_free_plan_id uuid;
begin
  select value into v_trial_cfg
  from public.platform_settings
  where key = 'trial_config'
  limit 1;

  if v_trial_cfg is not null then
    v_trial_enabled := coalesce((v_trial_cfg->>'enabled')::boolean, true);
    v_trial_days := greatest(coalesce((v_trial_cfg->>'trial_days')::int, 30), 0);
  end if;

  if v_trial_enabled and v_trial_days > 0 then
    select id into v_pro_plan_id from public.plans where code = 'pro_annual' limit 1;
    if v_pro_plan_id is not null then
      insert into public.store_subscriptions (
        store_id, plan_id, status, starts_at, ends_at, is_current, source
      ) values (
        new.id, v_pro_plan_id, 'trial', now(), now() + make_interval(days => v_trial_days), true, 'trial'
      )
      on conflict do nothing;
      return new;
    end if;
  end if;

  select id into v_free_plan_id from public.plans where code = 'free' limit 1;
  if v_free_plan_id is not null then
    insert into public.store_subscriptions (
      store_id, plan_id, status, starts_at, ends_at, is_current, source
    ) values (
      new.id, v_free_plan_id, 'active', now(), null, true, 'free_default'
    )
    on conflict do nothing;
  end if;
  return new;
end;
$$;

-- 4. Update `approve_deposit_request()` to cleanly close superseded row & tag source = 'deposit'
create or replace function public.approve_deposit_request(
  p_deposit_id uuid,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dep record;
  v_cur_sub record;
  v_target_plan record;
  v_calc record;
  v_new_end timestamptz;
  v_new_sub_id uuid;
  v_cur_sub_id uuid;
  v_addon_id uuid;
  v_cur_featured_until timestamptz;
  v_new_featured_until timestamptz;
  v_days int;
  v_close_reason text;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  select * into v_dep
  from public.deposit_requests
  where id = p_deposit_id
  for update;

  if not found then
    raise exception 'طلب الإيداع غير موجود.';
  end if;

  if v_dep.status <> 'pending' then
    raise exception 'تمت مراجعة هذا الطلب مسبقاً.';
  end if;

  if v_dep.request_type = 'plan_upgrade' then
    select * into v_target_plan
    from public.plans
    where id = v_dep.plan_id
    limit 1;

    if not found then
      raise exception 'الباقة المطلوبة غير موجودة.';
    end if;

    select ss.id, ss.status, ss.ends_at,
           p.code as plan_code, p.price_sar as plan_price_sar
      into v_cur_sub
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = v_dep.store_id
      and ss.is_current = true
    limit 1
    for update of ss;

    select * into v_calc
    from public.calculate_plan_upgrade_end_date(
      v_cur_sub.plan_code,
      v_cur_sub.plan_price_sar,
      v_cur_sub.status::text,
      v_cur_sub.ends_at,
      v_target_plan.code,
      v_target_plan.price_sar,
      365
    );

    v_new_end := v_calc.new_ends_at;

    v_close_reason := case
      when v_cur_sub.id is null then null
      when v_cur_sub.status = 'trial' then 'upgraded'
      when v_cur_sub.plan_code = v_target_plan.code then 'renewed'
      else 'upgraded'
    end;

    update public.store_subscriptions
    set is_current = false,
        status = 'expired',
        closed_at = coalesce(closed_at, now()),
        ended_reason = coalesce(ended_reason, v_close_reason, 'replaced')
    where store_id = v_dep.store_id and is_current = true;

    insert into public.store_subscriptions (
      store_id, plan_id, status, starts_at, ends_at, is_current, source, created_by, note
    ) values (
      v_dep.store_id,
      v_dep.plan_id,
      'active',
      now(),
      v_new_end,
      true,
      'deposit',
      auth.uid(),
      nullif(trim(coalesce(p_note, '')), '')
    )
    returning id into v_new_sub_id;

    if coalesce(v_target_plan.allows_extra_slots, false) then
      update public.store_product_addons
      set status = 'active'
      where store_id = v_dep.store_id and status = 'expired';
    end if;

    update public.deposit_requests
    set status = 'approved',
        subscription_id = v_new_sub_id,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note)
    where id = v_dep.id;

    if v_dep.gift_code_id is not null then
      update public.platform_gift_code_redemptions
      set status = 'applied',
          subscription_id = v_new_sub_id,
          updated_at = now()
      where deposit_request_id = v_dep.id
        and status = 'reserved';
    end if;

    insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'approve_plan_upgrade',
      'deposit_request',
      v_dep.id,
      jsonb_build_object(
        'store_id', v_dep.store_id,
        'plan_code', v_target_plan.code,
        'plan_name', v_target_plan.name,
        'subscription_id', v_new_sub_id,
        'ends_at', v_new_end,
        'carryover_days', coalesce(v_calc.carryover_days, 0),
        'is_prorated', coalesce(v_calc.is_prorated, false),
        'amount', v_dep.amount,
        'original_amount', v_dep.original_amount,
        'discount_amount', v_dep.discount_amount,
        'gift_code', v_dep.gift_code,
        'note', p_note
      )
    );

    return jsonb_build_object(
      'status', 'approved',
      'subscription_id', v_new_sub_id,
      'plan_code', v_target_plan.code,
      'ends_at', v_new_end,
      'carryover_days', coalesce(v_calc.carryover_days, 0),
      'is_prorated', coalesce(v_calc.is_prorated, false)
    );

  elsif v_dep.request_type = 'extra_slots' then
    select id into v_cur_sub_id
    from public.store_subscriptions
    where store_id = v_dep.store_id and is_current = true
    limit 1;

    if v_cur_sub_id is null then
      raise exception 'لا يوجد اشتراك فعّال لهذا المتجر.';
    end if;

    insert into public.store_product_addons (
      store_id, subscription_id, deposit_request_id, slots_added, price_sar, status
    ) values (
      v_dep.store_id,
      v_cur_sub_id,
      v_dep.id,
      v_dep.requested_extra_slots,
      v_dep.amount,
      'active'
    )
    returning id into v_addon_id;

    update public.deposit_requests
    set status = 'approved',
        subscription_id = v_cur_sub_id,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note)
    where id = v_dep.id;

    if v_dep.gift_code_id is not null then
      update public.platform_gift_code_redemptions
      set status = 'applied',
          addon_id = v_addon_id,
          updated_at = now()
      where deposit_request_id = v_dep.id
        and status = 'reserved';
    end if;

    insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'approve_extra_slots',
      'deposit_request',
      v_dep.id,
      jsonb_build_object(
        'store_id', v_dep.store_id,
        'addon_id', v_addon_id,
        'slots_added', v_dep.requested_extra_slots,
        'amount', v_dep.amount,
        'original_amount', v_dep.original_amount,
        'discount_amount', v_dep.discount_amount,
        'gift_code', v_dep.gift_code,
        'note', p_note
      )
    );

    return jsonb_build_object('status', 'approved', 'addon_id', v_addon_id);

  elsif v_dep.request_type = 'store_featured' then
    select featured_until into v_cur_featured_until
    from public.stores
    where id = v_dep.store_id
    for update;

    if not found then
      raise exception 'المتجر غير موجود.';
    end if;

    v_days := greatest(coalesce(v_dep.requested_featured_days, 30), 1);
    v_new_featured_until := greatest(coalesce(v_cur_featured_until, now()), now()) + make_interval(days => v_days);

    perform set_config('dukany.bypass_store_admin_guard', 'on', true);

    update public.stores
    set is_featured = true,
        featured_until = v_new_featured_until
    where id = v_dep.store_id;

    perform set_config('dukany.bypass_store_admin_guard', 'off', true);

    update public.deposit_requests
    set status = 'approved',
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note)
    where id = v_dep.id;

    if v_dep.gift_code_id is not null then
      update public.platform_gift_code_redemptions
      set status = 'applied',
          updated_at = now()
      where deposit_request_id = v_dep.id
        and status = 'reserved';
    end if;

    insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'approve_store_featured',
      'deposit_request',
      v_dep.id,
      jsonb_build_object(
        'store_id', v_dep.store_id,
        'featured_period', v_dep.featured_period,
        'days', v_days,
        'featured_until', v_new_featured_until,
        'amount', v_dep.amount,
        'original_amount', v_dep.original_amount,
        'discount_amount', v_dep.discount_amount,
        'gift_code', v_dep.gift_code,
        'note', p_note
      )
    );

    return jsonb_build_object('status', 'approved', 'featured_until', v_new_featured_until);
  end if;

  raise exception 'نوع الطلب غير معروف.';
end;
$$;

grant execute on function public.approve_deposit_request(uuid, text) to authenticated;

-- 5. Update `redeem_platform_gift_code()` to cleanly close superseded row & tag source = 'gift_code'
create or replace function public.redeem_platform_gift_code(
  p_store_id uuid,
  p_code text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store record;
  v_sub record;
  v_clean_code text;
  v_code record;
  v_target_plan record;
  v_calc record;
  v_new_end timestamptz;
  v_new_sub_id uuid;
  v_addon_id uuid;
  v_elig_error text;
  v_prev_featured_until timestamptz;
  v_new_featured_until timestamptz;
  v_message text;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً.';
  end if;

  select s.id, s.name, s.owner_id, s.status, s.is_featured, s.featured_until
    into v_store
  from public.stores s
  where s.id = p_store_id
  for update;

  if not found or (v_store.owner_id <> auth.uid() and not public.is_admin()) then
    raise exception 'لا تملك صلاحية تفعيل كود لهذا المتجر.';
  end if;

  v_clean_code := public.normalize_gift_code(p_code);
  if length(v_clean_code) < 3 then
    raise exception 'يرجى إدخال كود صحيح.';
  end if;

  select * into v_code
  from public.platform_gift_codes
  where code = v_clean_code
  for update;

  if not found then
    raise exception 'الكود غير موجود أو غير صحيح.';
  end if;

  if v_code.reward_type = 'deposit_discount' then
    raise exception 'هذا الكود هو كود خصم على الطلب؛ استخدمه داخل نافذة الترقية أو التوثيق لتخفيض المبلغ.';
  end if;

  if v_code.status = 'revoked' then
    raise exception 'تم إيقاف هذا الكود من قِبل الإدارة.';
  end if;

  if v_code.expires_at is not null and v_code.expires_at <= now() then
    raise exception 'انتهت صلاحية هذا الكود.';
  end if;

  if v_code.status = 'depleted' or v_code.used_count >= v_code.max_uses then
    raise exception 'تم استنفاد الحد الأقصى لاستخدام هذا الكود.';
  end if;

  if v_code.assigned_store_id is not null and v_code.assigned_store_id <> p_store_id then
    raise exception 'هذا الكود مخصص لمتجر آخر ولا يمكن استخدامه هنا.';
  end if;

  if exists (
    select 1
    from public.platform_gift_code_redemptions r
    where r.gift_code_id = v_code.id
      and r.store_id = p_store_id
      and r.status in ('reserved', 'applied')
  ) then
    raise exception 'سبق أن استخدم متجرك هذا الكود بالفعل.';
  end if;

  select ss.id as sub_id, ss.plan_id, ss.status, ss.ends_at,
         p.code as plan_code, p.name as plan_name, p.price_sar as plan_price_sar, p.allows_extra_slots
    into v_sub
  from public.store_subscriptions ss
  join public.plans p on p.id = ss.plan_id
  where ss.store_id = p_store_id
    and ss.is_current = true
  limit 1
  for update of ss;

  if v_code.reward_type = 'plan_activation' then
    select * into v_target_plan
    from public.plans
    where id = v_code.plan_id
    limit 1;

    if not found then
      select * into v_target_plan from public.plans where code = 'pro_annual' limit 1;
    end if;

    if not found then
      raise exception 'الباقة المستهدفة غير موجودة.';
    end if;

    select * into v_calc
    from public.calculate_plan_upgrade_end_date(
      v_sub.plan_code,
      v_sub.plan_price_sar,
      v_sub.status::text,
      v_sub.ends_at,
      v_target_plan.code,
      v_target_plan.price_sar,
      v_code.duration_days
    );

    v_new_end := v_calc.new_ends_at;

    update public.store_subscriptions
    set is_current = false,
        status = 'expired',
        closed_at = coalesce(closed_at, now()),
        ended_reason = coalesce(ended_reason, 'gift_replaced')
    where store_id = p_store_id and is_current = true;

    insert into public.store_subscriptions (
      store_id, plan_id, status, starts_at, ends_at, is_current, source, created_by, note
    ) values (
      p_store_id,
      v_target_plan.id,
      'active',
      now(),
      v_new_end,
      true,
      'gift_code',
      auth.uid(),
      'كود هدية: ' || v_code.code
    )
    returning id into v_new_sub_id;

    if coalesce(v_target_plan.allows_extra_slots, false) then
      update public.store_product_addons
      set status = 'active'
      where store_id = p_store_id and status = 'expired';
    end if;

    update public.platform_gift_codes
    set used_count = used_count + 1,
        status = case when used_count + 1 >= max_uses then 'depleted' else status end,
        updated_at = now()
    where id = v_code.id;

    insert into public.platform_gift_code_redemptions (
      gift_code_id, store_id, redeemed_by, status, subscription_id, details
    ) values (
      v_code.id,
      p_store_id,
      auth.uid(),
      'applied',
      v_new_sub_id,
      jsonb_build_object(
        'reward_type', v_code.reward_type,
        'plan_code', v_target_plan.code,
        'duration_days', v_code.duration_days,
        'carryover_days', coalesce(v_calc.carryover_days, 0),
        'is_prorated', coalesce(v_calc.is_prorated, false),
        'previous_ends_at', v_sub.ends_at,
        'new_ends_at', v_new_end
      )
    );

    v_message := format('تم تفعيل/تمديد %s لمدة %s يوماً بنجاح!', coalesce(v_target_plan.name, 'الباقة الاحترافية'), v_code.duration_days);

    return jsonb_build_object(
      'status', 'applied',
      'reward_type', v_code.reward_type,
      'code', v_code.code,
      'subscription_id', v_new_sub_id,
      'duration_days', v_code.duration_days,
      'new_ends_at', v_new_end,
      'message', v_message
    );

  elsif v_code.reward_type = 'extra_slots' then
    if v_sub.sub_id is null
       or coalesce(v_sub.allows_extra_slots, false) = false
       or v_sub.status <> 'active'
       or public.is_store_subscription_expired(p_store_id) then
      raise exception 'تفعيل حصص المنتجات الإضافية متاح فقط للمشتركين في الباقة الاحترافية المدفوعة السارية.';
    end if;

    insert into public.store_product_addons (
      store_id, subscription_id, slots_added, price_sar, status
    ) values (
      p_store_id,
      v_sub.sub_id,
      v_code.extra_slots,
      0,
      'active'
    )
    returning id into v_addon_id;

    update public.platform_gift_codes
    set used_count = used_count + 1,
        status = case when used_count + 1 >= max_uses then 'depleted' else status end,
        updated_at = now()
    where id = v_code.id;

    insert into public.platform_gift_code_redemptions (
      gift_code_id, store_id, redeemed_by, status, subscription_id, addon_id, details
    ) values (
      v_code.id,
      p_store_id,
      auth.uid(),
      'applied',
      v_sub.sub_id,
      v_addon_id,
      jsonb_build_object(
        'reward_type', v_code.reward_type,
        'slots_added', v_code.extra_slots
      )
    );

    v_message := format('تمت إضافة +%s منتج إلى حصة متجرك بنجاح!', v_code.extra_slots);

    return jsonb_build_object(
      'status', 'applied',
      'reward_type', v_code.reward_type,
      'code', v_code.code,
      'addon_id', v_addon_id,
      'slots_added', v_code.extra_slots,
      'new_limit', public.get_store_effective_product_limit(p_store_id),
      'message', v_message
    );

  elsif v_code.reward_type = 'store_featured' then
    if coalesce(v_store.status, 'active') <> 'active' then
      raise exception 'لا يمكن توثيق متجر غير نشط أو موقوف.';
    end if;

    if not coalesce(v_code.bypass_eligibility, false) then
      v_elig_error := public.check_store_featured_eligibility(p_store_id);
      if v_elig_error is not null then
        raise exception '%', v_elig_error;
      end if;
    end if;

    v_prev_featured_until := v_store.featured_until;
    v_new_featured_until := greatest(coalesce(v_store.featured_until, now()), now()) + make_interval(days => v_code.duration_days);

    perform set_config('dukany.bypass_store_admin_guard', 'on', true);

    update public.stores
    set is_featured = true,
        featured_until = v_new_featured_until
    where id = p_store_id;

    perform set_config('dukany.bypass_store_admin_guard', 'off', true);

    update public.platform_gift_codes
    set used_count = used_count + 1,
        status = case when used_count + 1 >= max_uses then 'depleted' else status end,
        updated_at = now()
    where id = v_code.id;

    insert into public.platform_gift_code_redemptions (
      gift_code_id, store_id, redeemed_by, status, details
    ) values (
      v_code.id,
      p_store_id,
      auth.uid(),
      'applied',
      jsonb_build_object(
        'reward_type', v_code.reward_type,
        'duration_days', v_code.duration_days,
        'bypass_eligibility', coalesce(v_code.bypass_eligibility, false),
        'previous_featured_until', v_prev_featured_until,
        'new_featured_until', v_new_featured_until
      )
    );

    v_message := format('تم تفعيل/تمديد توثيق وتمييز متجرك لمدة %s يوماً بنجاح!', v_code.duration_days);

    return jsonb_build_object(
      'status', 'applied',
      'reward_type', v_code.reward_type,
      'code', v_code.code,
      'duration_days', v_code.duration_days,
      'new_featured_until', v_new_featured_until,
      'message', v_message
    );
  end if;

  raise exception 'نوع الكود غير معروف.';
end;
$$;

grant execute on function public.redeem_platform_gift_code(uuid, text) to authenticated;

-- 6. Fix `admin_manage_store_subscription()` to avoid fake duplicate expired rows
--    and cleanly close superseded subscriptions
drop function if exists public.admin_manage_store_subscription(uuid, text, public.subscription_status, timestamptz);

create or replace function public.admin_manage_store_subscription(
  p_store_id uuid,
  p_plan_code text,
  p_status public.subscription_status,
  p_ends_at timestamptz default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan record;
  v_cur record;
  v_new_sub_id uuid;
  v_ends timestamptz;
  v_owner_id uuid;
  v_clean_note text := nullif(trim(coalesce(p_note, '')), '');
  v_close_reason text;
  v_source text;
  v_effective_status public.subscription_status;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  select * into v_plan from public.plans where code = p_plan_code limit 1;
  if not found then
    raise exception 'الباقة المحددة غير موجودة.';
  end if;

  select owner_id into v_owner_id from public.stores where id = p_store_id;
  if not found then
    raise exception 'المتجر غير موجود.';
  end if;

  select ss.id, ss.plan_id, ss.status, ss.starts_at, ss.ends_at,
         p.code as plan_code, p.price_sar as plan_price_sar
    into v_cur
  from public.store_subscriptions ss
  join public.plans p on p.id = ss.plan_id
  where ss.store_id = p_store_id
    and ss.is_current = true
  limit 1
  for update of ss;

  if p_plan_code = 'free' then
    v_ends := null;
    v_effective_status := 'active';
  else
    v_ends := coalesce(p_ends_at, now() + interval '1 year');
    v_effective_status := p_status;
  end if;

  -- Case A: Admin is marking the CURRENT same-plan subscription as expired -> update in-place!
  if v_cur.id is not null
     and v_cur.plan_code = p_plan_code
     and p_plan_code <> 'free'
     and v_effective_status = 'expired' then

    update public.store_subscriptions
    set status = 'expired',
        ends_at = least(coalesce(p_ends_at, v_cur.ends_at, now()), now()),
        closed_at = coalesce(closed_at, now()),
        ended_reason = 'admin_expired',
        note = coalesce(v_clean_note, note)
    where id = v_cur.id
    returning id, ends_at into v_new_sub_id, v_ends;

  -- Case B: Already on 'free' and keeping 'free' -> no duplicate free row
  elsif v_cur.id is not null
        and v_cur.plan_code = 'free'
        and p_plan_code = 'free' then

    update public.store_subscriptions
    set status = 'active',
        ends_at = null,
        note = coalesce(v_clean_note, note)
    where id = v_cur.id
    returning id into v_new_sub_id;

  -- Case C: Plan change, renewal, trial->paid upgrade, or first subscription -> close old row & insert new row
  else
    if v_cur.id is not null then
      v_close_reason := case
        when v_cur.status = 'trial' and p_plan_code = 'free' then 'trial_ended'
        when v_cur.status = 'trial' and p_plan_code <> 'free' then 'upgraded'
        when p_plan_code = 'free' then 'downgraded'
        when v_cur.plan_code = p_plan_code then 'renewed'
        when coalesce(v_plan.price_sar, 0) > coalesce(v_cur.plan_price_sar, 0) then 'upgraded'
        else 'admin_replaced'
      end;

      update public.store_subscriptions
      set is_current = false,
          status = 'expired',
          closed_at = coalesce(closed_at, now()),
          ended_reason = coalesce(ended_reason, v_close_reason)
      where id = v_cur.id;
    end if;

    v_source := case
      when p_plan_code = 'free' then 'downgrade_free'
      else 'admin_manual'
    end;

    insert into public.store_subscriptions(
      store_id, plan_id, status, starts_at, ends_at, is_current,
      source, created_by, note, closed_at, ended_reason
    ) values (
      p_store_id,
      v_plan.id,
      v_effective_status,
      now(),
      v_ends,
      true,
      v_source,
      auth.uid(),
      v_clean_note,
      case when v_effective_status = 'expired' then now() else null end,
      case when v_effective_status = 'expired' then 'admin_expired' else null end
    )
    returning id into v_new_sub_id;
  end if;

  if coalesce(v_plan.allows_extra_slots, false) and v_effective_status = 'active' then
    update public.store_product_addons
    set status = 'active'
    where store_id = p_store_id and status = 'expired';
  end if;

  if v_owner_id is not null then
    insert into public.notifications (user_id, type, title, body, url, metadata)
    values (
      v_owner_id,
      'subscription_updated',
      'تم تحديث اشتراك متجرك',
      'حدّثت إدارة سلتك باقة متجرك إلى «' || coalesce(v_plan.name, p_plan_code) || '»' ||
        case when v_effective_status = 'expired' then ' (منتهي).' else ' بنجاح.' end,
      '/dashboard/settings?tab=subscription',
      jsonb_build_object('store_id', p_store_id, 'plan_code', p_plan_code, 'status', v_effective_status, 'ends_at', v_ends)
    );
  end if;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'manage_store_subscription',
    'store',
    p_store_id,
    jsonb_build_object(
      'plan_code', p_plan_code,
      'status', v_effective_status,
      'ends_at', v_ends,
      'subscription_id', v_new_sub_id,
      'note', v_clean_note
    )
  );

  return jsonb_build_object(
    'subscription_id', v_new_sub_id,
    'plan_code', p_plan_code,
    'status', v_effective_status,
    'ends_at', v_ends
  );
end;
$$;

grant execute on function public.admin_manage_store_subscription(uuid, text, public.subscription_status, timestamptz, text) to authenticated;

-- 7. Admin RPC: Single store full detail for `/admin/stores/[id]`
create or replace function public.get_admin_store_detail(p_store_id uuid)
returns table (
  id uuid,
  name text,
  slug text,
  category text,
  description text,
  logo_url text,
  whatsapp text,
  currency text,
  city text,
  status text,
  status_reason text,
  is_featured boolean,
  featured_until timestamptz,
  is_featured_active boolean,
  created_at timestamptz,
  owner_id uuid,
  owner_name text,
  owner_email text,
  subscription_id uuid,
  plan_code text,
  plan_name text,
  subscription_status text,
  subscription_source text,
  subscription_starts_at timestamptz,
  subscription_ends_at timestamptz,
  is_trial_active boolean,
  is_expired boolean,
  effective_limit int,
  active_addon_slots int,
  products_count int,
  orders_count int,
  customers_count int
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  return query
  select
    s.id,
    s.name,
    s.slug,
    s.category,
    s.description,
    s.logo_url,
    s.whatsapp,
    s.currency,
    s.city,
    s.status,
    s.status_reason,
    s.is_featured,
    s.featured_until,
    public.is_store_featured_active(s.is_featured, s.featured_until) as is_featured_active,
    s.created_at,
    s.owner_id,
    coalesce(pr.full_name, '') as owner_name,
    coalesce(pr.email, '') as owner_email,
    ss.id as subscription_id,
    coalesce(pl.code, 'free') as plan_code,
    coalesce(pl.name, 'الباقة المجانية') as plan_name,
    coalesce(ss.status::text, 'active') as subscription_status,
    coalesce(ss.source, 'admin_manual') as subscription_source,
    ss.starts_at as subscription_starts_at,
    ss.ends_at as subscription_ends_at,
    (ss.status = 'trial' and ss.ends_at is not null and ss.ends_at > now()) as is_trial_active,
    public.is_store_subscription_expired(s.id) as is_expired,
    public.get_store_effective_product_limit(s.id) as effective_limit,
    coalesce((
      select sum(a.slots_added)::int
      from public.store_product_addons a
      where a.store_id = s.id and a.status = 'active'
    ), 0) as active_addon_slots,
    (select count(*)::int from public.products p where p.store_id = s.id) as products_count,
    (select count(*)::int from public.orders o where o.store_id = s.id) as orders_count,
    (select count(*)::int from public.customers c where c.store_id = s.id) as customers_count
  from public.stores s
  left join public.profiles pr on pr.id = s.owner_id
  left join public.store_subscriptions ss on ss.store_id = s.id and ss.is_current = true
  left join public.plans pl on pl.id = ss.plan_id
  where s.id = p_store_id
  limit 1;
end;
$$;

grant execute on function public.get_admin_store_detail(uuid) to authenticated;

-- 8. Admin RPC: Full immutable subscription history for a single store (ordered descending)
create or replace function public.get_admin_store_subscriptions_history(p_store_id uuid)
returns table (
  id uuid,
  plan_code text,
  plan_name text,
  plan_price_sar numeric(10,2),
  status text,
  source text,
  ended_reason text,
  note text,
  starts_at timestamptz,
  ends_at timestamptz,
  closed_at timestamptz,
  is_current boolean,
  is_trial_active boolean,
  is_expired boolean,
  created_by_name text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  return query
  select
    ss.id,
    coalesce(pl.code, 'free') as plan_code,
    coalesce(pl.name, 'الباقة المجانية') as plan_name,
    coalesce(pl.price_sar, 0)::numeric(10,2) as plan_price_sar,
    ss.status::text as status,
    coalesce(ss.source, 'admin_manual') as source,
    ss.ended_reason,
    ss.note,
    ss.starts_at,
    ss.ends_at,
    ss.closed_at,
    ss.is_current,
    (ss.is_current and ss.status = 'trial' and ss.ends_at is not null and ss.ends_at > now()) as is_trial_active,
    (
      not ss.is_current
      or ss.status = 'expired'
      or (ss.status = 'active' and coalesce(pl.code, 'free') <> 'free' and ss.ends_at is not null and ss.ends_at <= now())
    ) as is_expired,
    coalesce(cb.full_name, cb.email, '') as created_by_name,
    ss.created_at
  from public.store_subscriptions ss
  left join public.plans pl on pl.id = ss.plan_id
  left join public.profiles cb on cb.id = ss.created_by
  where ss.store_id = p_store_id
  order by ss.is_current desc, ss.starts_at desc, ss.created_at desc;
end;
$$;

grant execute on function public.get_admin_store_subscriptions_history(uuid) to authenticated;
