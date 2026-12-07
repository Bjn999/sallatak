-- ============================================================================
-- Marketly Database Update #010
-- - Make store_product_addons permanent per-store entitlements (one-time purchase):
--   frozen when annual subscription expires, auto-restored when renewed
-- - Update paid annual plan price to 100 SAR / year (was 30 SAR)
-- - Make extra_slot_size & extra_slot_price_sar nullable and NULL on free plan
--   with a strict CHECK constraint tying them to allows_extra_slots
-- ============================================================================

-- 1. Clean up plans table: 100 SAR annual price + NULL addon columns on free plan
alter table public.plans alter column extra_slot_size drop not null;
alter table public.plans alter column extra_slot_size drop default;
alter table public.plans alter column extra_slot_price_sar drop not null;
alter table public.plans alter column extra_slot_price_sar drop default;

update public.plans
set
  extra_slot_size = null,
  extra_slot_price_sar = null
where code = 'free' or allows_extra_slots = false;

update public.plans
set
  price_sar = 100,
  monthly_price = 100,
  extra_slot_size = 10,
  extra_slot_price_sar = 5,
  features = '["حتى 50 منتجاً أساسياً","إمكانية زيادة 10 منتجات إضافية بـ 5 ر.س (شراء لمرة واحدة)","رابط متجر مباشر","إدارة كاملة للمخزون والطلبات والمرتجعات والعملاء"]'::jsonb
where code = 'pro_annual';

alter table public.plans drop constraint if exists plans_extra_slots_consistency_check;
alter table public.plans
  add constraint plans_extra_slots_consistency_check
  check (
    (allows_extra_slots = false and extra_slot_size is null and extra_slot_price_sar is null)
    or
    (allows_extra_slots = true and extra_slot_size > 0 and extra_slot_price_sar > 0)
  );

-- 2. Make store_product_addons.subscription_id nullable (historical purchase reference;
--    entitlement belongs to store_id and persists across annual renewals)
alter table public.store_product_addons
  alter column subscription_id drop not null;

-- 3. Update get_store_effective_product_limit to sum all active addons for store_id
--    while freezing them automatically whenever the annual subscription is expired
create or replace function public.get_store_effective_product_limit(p_store_id uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select
      case
        when public.is_store_subscription_expired(ss.store_id) then 50
        when coalesce(p.allows_extra_slots, false) and ss.status = 'active' then
          coalesce(p.max_products, 50) + coalesce((
            select sum(a.slots_added)
            from public.store_product_addons a
            where a.store_id = ss.store_id
              and a.status = 'active'
          ), 0)
        else
          coalesce(p.max_products, 10)
      end
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = p_store_id
      and ss.is_current = true
    limit 1
  ), 10);
$$;

-- 4. Update approve_deposit_request so renewing annual plan also restores any previously expired addons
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
  v_is_admin boolean := false;
  v_dep record;
  v_new_sub_id uuid;
  v_cur_sub_id uuid;
  v_addon_id uuid;
begin
  if auth.uid() is not null then
    select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin')
      into v_is_admin;
  else
    v_is_admin := true;
  end if;

  if not v_is_admin then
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
      now() + interval '1 year',
      true
    )
    returning id into v_new_sub_id;

    -- Auto-restore any previously frozen/expired addons for this store upon annual renewal
    update public.store_product_addons
    set status = 'active'
    where store_id = v_dep.store_id and status = 'expired';

    update public.deposit_requests
    set status = 'approved',
        subscription_id = v_new_sub_id,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note)
    where id = v_dep.id;

    return jsonb_build_object('status', 'approved', 'subscription_id', v_new_sub_id);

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

    return jsonb_build_object('status', 'approved', 'addon_id', v_addon_id);
  end if;

  raise exception 'نوع الطلب غير معروف.';
end;
$$;

grant execute on function public.approve_deposit_request(uuid, text) to authenticated;
