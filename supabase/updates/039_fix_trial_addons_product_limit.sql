-- ============================================================================
-- Sallatak (سلتك) Database Update #039:
-- Count Active Extra-Slot Addons During Active Pro Trial
-- ============================================================================
-- Previously, `get_store_effective_product_limit()` only summed active
-- `store_product_addons` when `ss.status = 'active'` (paid Pro), ignoring
-- active addons granted by admin or gift codes while a store was on an
-- active Pro trial (`ss.status = 'trial' AND ss.ends_at > now()`).
--
-- This update includes active addons whenever the store's current active plan
-- allows extra slots (`allows_extra_slots = true`) — whether paid active OR
-- active trial — while still falling back to Free limit when trial expires.
-- ============================================================================

create or replace function public.get_store_effective_product_limit(p_store_id uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  with free_plan as (
    select coalesce((select max_products from public.plans where code = 'free' limit 1), 10) as free_max
  )
  select coalesce((
    select
      case
        -- Expired paid subscription keeps base plan limit (locked from editing)
        when public.is_store_subscription_expired(ss.store_id) then
          coalesce(p.max_products, 50)
        -- Active paid Pro OR active Pro trial gets base limit + any active addon slots
        when coalesce(p.allows_extra_slots, false)
             and (
               ss.status = 'active'
               or (ss.status = 'trial' and ss.ends_at is not null and ss.ends_at > now())
             ) then
          coalesce(p.max_products, 50) + coalesce((
            select sum(a.slots_added)
            from public.store_product_addons a
            where a.store_id = ss.store_id
              and a.status = 'active'
          ), 0)
        -- Active trial on a plan without extra slots
        when ss.status = 'trial' and ss.ends_at is not null and ss.ends_at > now() then
          coalesce(p.max_products, 50)
        -- Expired trial falls back smoothly to Free plan limit
        when ss.status = 'trial' then
          (select free_max from free_plan)
        else
          coalesce(p.max_products, (select free_max from free_plan))
      end
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = p_store_id
      and ss.is_current = true
    limit 1
  ), (select free_max from free_plan));
$$;
