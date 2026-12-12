-- ============================================================================
-- Migration 033: Add Basic Annual Plan (100 SAR / 25 Products + Branding)
--               & Dynamic Prorated Carryover on Mid-Cycle Tier Upgrades
-- ============================================================================
-- Summary:
--   1. Insert `basic_annual` plan (100 SAR/year · 25 products · 6 theme colors
--      + cover image · no discounts / announcement bar / extra slots / featured).
--   2. Set clean sort_order across all 3 plans: free (1), basic_annual (2), pro_annual (3).
--   3. Split branding permissions (`is_store_basic_or_pro_active`) from full Pro
--      marketing/growth permissions (`is_store_pro_active`).
--   4. Update `get_public_store_access`, `protect_store_admin_fields`,
--      `get_store_category_limit`, `get_store_option_limits`, and
--      `check_store_featured_eligibility`.
--   5. Add shared `calculate_plan_upgrade_end_date()` helper implementing fair
--      price-ratio prorated carryover when upgrading from Basic -> Pro, and
--      wire it into `approve_deposit_request`, `preview_platform_gift_code`,
--      and `redeem_platform_gift_code`.
-- ============================================================================

-- 1. Seed `basic_annual` plan & set clean display order (works with partial or full unique index on code)
update public.plans set sort_order = 1 where code = 'free';
update public.plans set sort_order = 3 where code = 'pro_annual';

do $$
declare
  v_features jsonb := jsonb_build_array(
    'حتى 25 منتجاً أساسياً في متجرك',
    'تخصيص ألوان المتجر الـ 6 وإضافة صورة الغلاف',
    'شعار المتجر وبيانات التواصل وروابط السوشيال',
    'إدارة كاملة للطلبات والمخزون والمرتجعات والعملاء',
    'ترقية مرنة للاحترافية مع ترحيل الأيام المتبقية'
  );
begin
  if exists (select 1 from public.plans where code = 'basic_annual') then
    update public.plans
    set name = 'الباقة الأساسية (سنوية)',
        monthly_price = 100,
        price_sar = 100,
        billing_period = 'yearly',
        max_products = 25,
        allows_extra_slots = false,
        extra_slot_size = null,
        extra_slot_price_sar = null,
        is_active = true,
        sort_order = 2,
        features = v_features
    where code = 'basic_annual';
  else
    insert into public.plans (
      code,
      name,
      monthly_price,
      price_sar,
      billing_period,
      max_products,
      allows_extra_slots,
      extra_slot_size,
      extra_slot_price_sar,
      is_active,
      sort_order,
      features
    )
    values (
      'basic_annual',
      'الباقة الأساسية (سنوية)',
      100,
      100,
      'yearly',
      25,
      false,
      null,
      null,
      true,
      2,
      v_features
    );
  end if;
end;
$$;

-- ============================================================================
-- 2. TIERED PERMISSION HELPERS (BRANDING vs FULL PRO)
-- ============================================================================

-- Branding features (6 theme colors + cover image): Basic, Pro, or active Trial
create or replace function public.is_store_basic_or_pro_active(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = p_store_id
      and ss.is_current = true
      and coalesce(p.code, 'free') <> 'free'
      and ss.status in ('active', 'trial')
      and (ss.ends_at is null or ss.ends_at > now())
  );
$$;

grant execute on function public.is_store_basic_or_pro_active(uuid) to anon, authenticated;

-- Full Pro features (discounts + scheduled announcement bar + Pro limits): Pro or active Pro Trial ONLY (excludes free & basic_annual)
create or replace function public.is_store_pro_active(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = p_store_id
      and ss.is_current = true
      and coalesce(p.code, 'free') not in ('free', 'basic_annual')
      and ss.status in ('active', 'trial')
      and (ss.ends_at is null or ss.ends_at > now())
  );
$$;

grant execute on function public.is_store_pro_active(uuid) to anon, authenticated;

-- Lightweight public access helper for storefront rendering (theme, cover, announcement)
create or replace function public.get_public_store_access(p_store_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_store_id uuid;
  v_is_pro boolean := false;
  v_allows_branding boolean := false;
begin
  select id into v_store_id
  from public.stores
  where slug = trim(coalesce(p_store_slug, ''))
  limit 1;

  if v_store_id is null then
    return jsonb_build_object(
      'is_pro_active', false,
      'is_basic_or_pro_active', false,
      'allows_custom_theme', false,
      'allows_cover_image', false,
      'allows_announcement_bar', false,
      'is_trial_active', false,
      'effective_limit', 10
    );
  end if;

  v_is_pro := public.is_store_pro_active(v_store_id);
  v_allows_branding := public.is_store_basic_or_pro_active(v_store_id);

  return jsonb_build_object(
    'is_pro_active', v_is_pro,
    'is_basic_or_pro_active', v_allows_branding,
    'allows_custom_theme', v_allows_branding,
    'allows_cover_image', v_allows_branding,
    'allows_announcement_bar', v_is_pro,
    'is_trial_active', public.is_store_trial_active(v_store_id),
    'effective_limit', public.get_store_effective_product_limit(v_store_id)
  );
end;
$$;

grant execute on function public.get_public_store_access(text) to anon, authenticated;

-- Tiered category limits: Pro = 30, Basic = 10, Free = 3
create or replace function public.get_store_category_limit(p_store_id uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.is_store_pro_active(p_store_id) then 30
    when public.is_store_basic_or_pro_active(p_store_id) then 10
    else 3
  end;
$$;

grant execute on function public.get_store_category_limit(uuid) to authenticated;

-- Tiered option limits: Pro = 3/15, Basic = 2/10, Free = 1/8
create or replace function public.get_store_option_limits(p_store_id uuid)
returns table (
  max_groups int,
  max_values int
)
language sql
stable
security definer
set search_path = public
as $$
  select
    case
      when public.is_store_pro_active(p_store_id) then 3
      when public.is_store_basic_or_pro_active(p_store_id) then 2
      else 1
    end as max_groups,
    case
      when public.is_store_pro_active(p_store_id) then 15
      when public.is_store_basic_or_pro_active(p_store_id) then 10
      else 8
    end as max_values;
$$;

grant execute on function public.get_store_option_limits(uuid) to authenticated;

-- ============================================================================
-- 3. UPDATE STORE APPEARANCE GUARD & FEATURED ELIGIBILITY CHECK
-- ============================================================================

create or replace function public.protect_store_admin_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := false;
  v_allows_branding boolean := false;
  v_allows_pro boolean := false;
begin
  if current_setting('dukany.bypass_store_admin_guard', true) = 'on' then
    return new;
  end if;

  if auth.uid() is not null then
    select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin')
      into v_is_admin;
  else
    v_is_admin := true;
  end if;

  if tg_op = 'INSERT' then
    if new.slug is null or trim(new.slug) = '' then
      new.slug := public.generate_store_slug(10);
    end if;
    if not v_is_admin then
      new.is_featured := false;
      new.featured_until := null;
      new.status := 'active';
      new.status_reason := null;
      new.suspended_at := null;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and not v_is_admin then
    if new.owner_id is distinct from old.owner_id
       or new.is_featured is distinct from old.is_featured
       or new.featured_until is distinct from old.featured_until
       or new.status is distinct from old.status
       or new.status_reason is distinct from old.status_reason
       or new.suspended_at is distinct from old.suspended_at then
      raise exception 'لا تملك صلاحية تعديل حالة المتجر أو تمييزه أو ملكيته مباشرة.';
    end if;

    v_allows_branding := public.is_store_basic_or_pro_active(new.id);
    v_allows_pro := public.is_store_pro_active(new.id);

    -- Theme colors & cover image: Basic + Pro (or active Trial)
    if not v_allows_branding then
      if new.theme_color is distinct from old.theme_color
         and coalesce(new.theme_color, 'emerald') <> 'emerald' then
        raise exception 'تخصيص ألوان المتجر متاح لمشتركي الباقة الأساسية والاحترافية فقط.';
      end if;

      if new.cover_url is distinct from old.cover_url
         and nullif(trim(coalesce(new.cover_url, '')), '') is not null then
        raise exception 'صورة غلاف المتجر متاحة لمشتركي الباقة الأساسية والاحترافية فقط.';
      end if;
    end if;

    -- Scheduled announcement bar + countdown: Pro (or active Trial) ONLY
    if not v_allows_pro then
      if (coalesce(new.announcement_enabled, false) = true
          and coalesce(old.announcement_enabled, false) = false)
         or (
           coalesce(new.announcement_enabled, false) = true
           and (
             new.announcement_text is distinct from old.announcement_text
             or new.announcement_starts_at is distinct from old.announcement_starts_at
             or new.announcement_ends_at is distinct from old.announcement_ends_at
             or new.announcement_show_countdown is distinct from old.announcement_show_countdown
           )
         ) then
        raise exception 'الشريط الإعلاني المجدول متاح لمشتركي الباقة الاحترافية فقط.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

-- Restrict store verification eligibility strictly to active paid Pro (excludes free & basic_annual)
create or replace function public.check_store_featured_eligibility(p_store_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_store record;
  v_sub record;
  v_pricing jsonb;
  v_min_age_days int;
  v_min_completed_orders int;
  v_min_available_products int;
  v_require_profile boolean;
  v_store_age_days int;
  v_completed_orders int;
  v_available_products int;
  v_missing text[] := array[]::text[];
begin
  select id, status, created_at, logo_url, description, city, address, working_hours, whatsapp
    into v_store
  from public.stores
  where id = p_store_id
  limit 1;

  if not found then
    return 'المتجر غير موجود.';
  end if;

  if coalesce(v_store.status, 'active') <> 'active' then
    return 'لا يمكن توثيق متجر غير نشط أو موقوف.';
  end if;

  select ss.id as sub_id, ss.status, p.code as plan_code
    into v_sub
  from public.store_subscriptions ss
  join public.plans p on p.id = ss.plan_id
  where ss.store_id = p_store_id
    and ss.is_current = true
  limit 1;

  if v_sub.sub_id is null
     or coalesce(v_sub.plan_code, 'free') in ('free', 'basic_annual')
     or v_sub.status <> 'active'
     or public.is_store_subscription_expired(p_store_id) then
    return 'ميزة توثيق وتمييز المتجر متاحة فقط لمشتركي الباقة الاحترافية السارية.';
  end if;

  select value into v_pricing
  from public.platform_settings
  where key = 'featured_pricing'
  limit 1;

  v_min_age_days := greatest(coalesce((v_pricing->>'min_store_age_days')::int, 30), 0);
  v_min_completed_orders := greatest(coalesce((v_pricing->>'min_completed_orders')::int, 10), 0);
  v_min_available_products := greatest(coalesce((v_pricing->>'min_available_products')::int, 5), 0);
  v_require_profile := coalesce((v_pricing->>'require_complete_profile')::boolean, true);

  if v_min_age_days > 0 then
    v_store_age_days := greatest(floor(extract(epoch from (now() - v_store.created_at)) / 86400)::int, 0);
    if v_store_age_days < v_min_age_days then
      return format('يجب أن يمر %s يوماً على الأقل منذ إنشاء المتجر للتأهل للتوثيق (مر %s يوماً حتى الآن).', v_min_age_days, v_store_age_days);
    end if;
  end if;

  if v_min_completed_orders > 0 then
    v_completed_orders := public.get_store_eligible_completed_orders_count(p_store_id);

    if v_completed_orders < v_min_completed_orders then
      return format('يجب إكمال %s طلبات من عملاء حقيقيين على الأقل للتأهل للتوثيق (لديك %s طلب مؤهل مكتمل حالياً؛ لا تُحتسب الطلبات المسجّلة بنفس رقم واتساب المتجر).', v_min_completed_orders, v_completed_orders);
    end if;
  end if;

  if v_min_available_products > 0 then
    select count(*)::int into v_available_products
    from public.products
    where store_id = p_store_id
      and coalesce(stock, 0) > 0;

    if v_available_products < v_min_available_products then
      return format('يجب توفر %s منتجات متاحة في المخزون على الأقل للتأهل للتوثيق (لديك %s منتج متوفر حالياً).', v_min_available_products, v_available_products);
    end if;
  end if;

  if v_require_profile then
    if nullif(trim(coalesce(v_store.logo_url, '')), '') is null then
      v_missing := array_append(v_missing, 'شعار المتجر');
    end if;
    if length(trim(coalesce(v_store.description, ''))) < 10 then
      v_missing := array_append(v_missing, 'وصف واضح للمتجر');
    end if;
    if nullif(trim(coalesce(v_store.city, '')), '') is null then
      v_missing := array_append(v_missing, 'المدينة');
    end if;
    if nullif(trim(coalesce(v_store.address, '')), '') is null then
      v_missing := array_append(v_missing, 'العنوان التفصيلي');
    end if;
    if nullif(trim(coalesce(v_store.working_hours, '')), '') is null then
      v_missing := array_append(v_missing, 'ساعات العمل');
    end if;
    if length(regexp_replace(coalesce(v_store.whatsapp, ''), '[^0-9]', '', 'g')) < 7 then
      v_missing := array_append(v_missing, 'رقم التواصل (واتساب)');
    end if;

    if array_length(v_missing, 1) is not null then
      return 'يرجى استكمال بيانات المتجر التالية أولاً: ' || array_to_string(v_missing, '، ') || '.';
    end if;
  end if;

  return null;
end;
$$;

-- ============================================================================
-- 4. FAIR PRORATED CARRYOVER HELPER FOR PLAN UPGRADES & RENEWALS
-- ============================================================================

create or replace function public.calculate_plan_upgrade_end_date(
  p_current_plan_code text,
  p_current_price_sar numeric,
  p_current_status text,
  p_current_ends_at timestamptz,
  p_target_plan_code text,
  p_target_price_sar numeric,
  p_duration_days int default 365
)
returns table (
  new_ends_at timestamptz,
  carryover_days int,
  is_prorated boolean,
  is_extension boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_has_remaining boolean := false;
  v_remaining_days numeric := 0;
  v_duration interval;
  v_carry int := 0;
begin
  v_duration := case
    when coalesce(p_duration_days, 365) = 365 then interval '1 year'
    else make_interval(days => greatest(coalesce(p_duration_days, 365), 1))
  end;

  v_has_remaining := (
    coalesce(p_current_plan_code, 'free') <> 'free'
    and coalesce(p_current_status, '') in ('active', 'trial')
    and p_current_ends_at is not null
    and p_current_ends_at > v_now
  );

  if not v_has_remaining then
    return query select
      v_now + v_duration,
      0,
      false,
      false;
    return;
  end if;

  v_remaining_days := extract(epoch from (p_current_ends_at - v_now)) / 86400.0;

  -- Active trial OR same-tier renewal -> full cumulative stacking
  if p_current_status = 'trial' or coalesce(p_current_plan_code, '') = coalesce(p_target_plan_code, '') then
    v_carry := greatest(floor(v_remaining_days)::int, 0);
    return query select
      p_current_ends_at + v_duration,
      v_carry,
      false,
      true;
    return;
  end if;

  -- Mid-cycle upgrade to a higher-priced tier (e.g. basic_annual 100 -> pro_annual 200)
  if coalesce(p_current_price_sar, 0) > 0
     and coalesce(p_target_price_sar, 0) > coalesce(p_current_price_sar, 0) then
    v_carry := greatest(floor(v_remaining_days * (p_current_price_sar / p_target_price_sar))::int, 0);
    return query select
      v_now + v_duration + make_interval(days => v_carry),
      v_carry,
      true,
      (v_carry > 0);
    return;
  end if;

  -- Fallback (e.g. equal/lower price switch while active): keep remaining time safely
  v_carry := greatest(floor(v_remaining_days)::int, 0);
  return query select
    p_current_ends_at + v_duration,
    v_carry,
    false,
    true;
end;
$$;

-- Update `approve_deposit_request` to use `calculate_plan_upgrade_end_date` & reactivate addons only for plans that allow addons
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

    update public.store_subscriptions
    set is_current = false
    where store_id = v_dep.store_id and is_current = true;

    insert into public.store_subscriptions (
      store_id, plan_id, status, starts_at, ends_at, is_current
    ) values (
      v_dep.store_id,
      v_dep.plan_id,
      'active',
      now(),
      v_new_end,
      true
    )
    returning id into v_new_sub_id;

    -- Only reactivate frozen extra product addons when activating a plan that allows extra slots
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

-- Update `preview_platform_gift_code` & `redeem_platform_gift_code` to use `calculate_plan_upgrade_end_date`
create or replace function public.preview_platform_gift_code(
  p_store_id uuid,
  p_code text,
  p_request_type text default null,
  p_base_amount numeric default null
)
returns jsonb
language plpgsql
stable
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
  v_base_end timestamptz;
  v_projected_end timestamptz;
  v_is_extension boolean := false;
  v_eligible boolean := true;
  v_ineligible_reason text := null;
  v_current_limit int;
  v_discount numeric(10,2) := 0;
  v_final_amount numeric(10,2) := null;
  v_matches_request boolean := true;
  v_mismatch_reason text := null;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً.';
  end if;

  select s.id, s.owner_id, s.status, s.is_featured, s.featured_until
    into v_store
  from public.stores s
  where s.id = p_store_id
  limit 1;

  if not found or (v_store.owner_id <> auth.uid() and not public.is_admin()) then
    raise exception 'لا تملك صلاحية الوصول إلى هذا المتجر.';
  end if;

  v_clean_code := public.normalize_gift_code(p_code);
  if length(v_clean_code) < 3 then
    raise exception 'يرجى إدخال كود صحيح.';
  end if;

  select * into v_code
  from public.platform_gift_codes
  where code = v_clean_code
  limit 1;

  if not found then
    raise exception 'الكود غير موجود أو غير صحيح. تأكد من كتابته بشكل سليم.';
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
  limit 1;

  if v_code.reward_type = 'plan_activation' then
    select * into v_target_plan
    from public.plans
    where id = v_code.plan_id
    limit 1;

    if not found then
      select * into v_target_plan from public.plans where code = 'pro_annual' limit 1;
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

    return jsonb_build_object(
      'valid', true,
      'code', v_code.code,
      'reward_type', v_code.reward_type,
      'plan_id', v_target_plan.id,
      'plan_code', v_target_plan.code,
      'plan_name', coalesce(v_target_plan.name, 'الباقة الاحترافية (سنوية)'),
      'duration_days', v_code.duration_days,
      'current_ends_at', v_sub.ends_at,
      'projected_ends_at', v_calc.new_ends_at,
      'carryover_days', coalesce(v_calc.carryover_days, 0),
      'is_prorated', coalesce(v_calc.is_prorated, false),
      'is_extension', coalesce(v_calc.is_extension, false),
      'eligible', true,
      'ineligible_reason', null,
      'expires_at', v_code.expires_at
    );

  elsif v_code.reward_type = 'extra_slots' then
    v_current_limit := public.get_store_effective_product_limit(p_store_id);

    if v_sub.sub_id is null
       or coalesce(v_sub.allows_extra_slots, false) = false
       or v_sub.status <> 'active'
       or public.is_store_subscription_expired(p_store_id) then
      v_eligible := false;
      v_ineligible_reason := 'تفعيل حصص المنتجات الإضافية متاح فقط للمشتركين في الباقة الاحترافية المدفوعة السارية.';
    end if;

    return jsonb_build_object(
      'valid', true,
      'code', v_code.code,
      'reward_type', v_code.reward_type,
      'extra_slots', v_code.extra_slots,
      'current_limit', v_current_limit,
      'projected_limit', v_current_limit + v_code.extra_slots,
      'eligible', v_eligible,
      'ineligible_reason', v_ineligible_reason,
      'expires_at', v_code.expires_at
    );

  elsif v_code.reward_type = 'store_featured' then
    if coalesce(v_store.status, 'active') <> 'active' then
      v_eligible := false;
      v_ineligible_reason := 'لا يمكن توثيق متجر غير نشط أو موقوف.';
    elsif not coalesce(v_code.bypass_eligibility, false) then
      v_ineligible_reason := public.check_store_featured_eligibility(p_store_id);
      v_eligible := (v_ineligible_reason is null);
    end if;

    if public.is_store_featured_active(v_store.is_featured, v_store.featured_until)
       and v_store.featured_until is not null
       and v_store.featured_until > now() then
      v_base_end := v_store.featured_until;
      v_is_extension := true;
    else
      v_base_end := now();
      v_is_extension := false;
    end if;

    v_projected_end := v_base_end + make_interval(days => v_code.duration_days);

    return jsonb_build_object(
      'valid', true,
      'code', v_code.code,
      'reward_type', v_code.reward_type,
      'duration_days', v_code.duration_days,
      'bypass_eligibility', coalesce(v_code.bypass_eligibility, false),
      'current_featured_until', v_store.featured_until,
      'projected_featured_until', v_projected_end,
      'is_extension', v_is_extension,
      'eligible', v_eligible,
      'ineligible_reason', v_ineligible_reason,
      'expires_at', v_code.expires_at
    );

  elsif v_code.reward_type = 'deposit_discount' then
    if p_request_type is not null then
      if not (p_request_type = any(coalesce(v_code.applicable_request_types, array[]::text[]))) then
        v_matches_request := false;
        v_mismatch_reason := 'هذا الكود غير مخصص لهذا النوع من الطلبات.';
      elsif p_base_amount is not null and p_base_amount > 0 then
        if v_code.discount_type = 'percent' then
          v_discount := round((p_base_amount * v_code.discount_value) / 100.0, 2);
          if v_code.max_discount_sar is not null and v_discount > v_code.max_discount_sar then
            v_discount := v_code.max_discount_sar;
          end if;
        else
          v_discount := round(v_code.discount_value, 2);
        end if;

        v_final_amount := round(p_base_amount - v_discount, 2);
        if v_discount <= 0 or v_final_amount < 1 then
          v_matches_request := false;
          v_mismatch_reason := 'قيمة هذا الخصم تساوي أو تتجاوز مبلغ الطلب؛ لا ينطبق على هذا الطلب.';
          v_discount := 0;
          v_final_amount := p_base_amount;
        end if;
      end if;
    end if;

    return jsonb_build_object(
      'valid', true,
      'code', v_code.code,
      'reward_type', v_code.reward_type,
      'discount_type', v_code.discount_type,
      'discount_value', v_code.discount_value,
      'max_discount_sar', v_code.max_discount_sar,
      'applicable_request_types', coalesce(v_code.applicable_request_types, array[]::text[]),
      'matches_request_type', v_matches_request,
      'mismatch_reason', v_mismatch_reason,
      'base_amount', p_base_amount,
      'discount_amount', v_discount,
      'final_amount', v_final_amount,
      'eligible', true,
      'ineligible_reason', null,
      'expires_at', v_code.expires_at
    );
  end if;

  raise exception 'نوع الكود غير معروف.';
end;
$$;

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
    set is_current = false
    where store_id = p_store_id and is_current = true;

    insert into public.store_subscriptions (
      store_id, plan_id, status, starts_at, ends_at, is_current
    ) values (
      p_store_id,
      v_target_plan.id,
      'active',
      now(),
      v_new_end,
      true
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

-- Update admin_manage_store_subscription so expired addons only reactivate on plans that allow extra slots
create or replace function public.admin_manage_store_subscription(
  p_store_id uuid,
  p_plan_code text,
  p_status public.subscription_status,
  p_ends_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan record;
  v_new_sub_id uuid;
  v_ends timestamptz;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  select * into v_plan from public.plans where code = p_plan_code limit 1;
  if not found then
    raise exception 'الباقة المحددة غير موجودة.';
  end if;

  if not exists (select 1 from public.stores where id = p_store_id) then
    raise exception 'المتجر غير موجود.';
  end if;

  if p_plan_code = 'free' then
    v_ends := null;
  else
    v_ends := coalesce(p_ends_at, now() + interval '1 year');
  end if;

  update public.store_subscriptions
  set is_current = false
  where store_id = p_store_id and is_current = true;

  insert into public.store_subscriptions(
    store_id, plan_id, status, starts_at, ends_at, is_current
  ) values (
    p_store_id, v_plan.id, p_status, now(), v_ends, true
  )
  returning id into v_new_sub_id;

  if coalesce(v_plan.allows_extra_slots, false) and p_status = 'active' then
    update public.store_product_addons
    set status = 'active'
    where store_id = p_store_id and status = 'expired';
  end if;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'manage_store_subscription',
    'store',
    p_store_id,
    jsonb_build_object('plan_code', p_plan_code, 'status', p_status, 'ends_at', v_ends, 'subscription_id', v_new_sub_id)
  );

  return jsonb_build_object('subscription_id', v_new_sub_id, 'plan_code', p_plan_code, 'status', p_status, 'ends_at', v_ends);
end;
$$;
