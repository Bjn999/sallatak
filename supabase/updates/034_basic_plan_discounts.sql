-- ============================================================================
-- Migration 034: Enable Product Discounts (`compare_at_price`) for Basic Plan
-- ============================================================================
-- 1. Update `basic_annual` plan features list to include product discounts.
-- 2. Update `public.store_allows_discounts(p_store_id)` to allow Basic + Pro
--    + active Trial via `public.is_store_basic_or_pro_active(p_store_id)`.
-- 3. Update `public.get_public_store_products(p_store_slug)` so storefronts on
--    Basic plan display `compare_at_price` discounts while still enforcing
--    the active-product cap (`v_limit` = 25).
-- ============================================================================

-- 1. Update `basic_annual` features JSONB
update public.plans
set features = jsonb_build_array(
  'حتى 25 منتجاً أساسياً في متجرك',
  'تخصيص ألوان المتجر الـ 6 وإضافة صورة الغلاف',
  'خصومات المنتجات والسعر قبل التخفيض',
  'شعار المتجر وبيانات التواصل وروابط السوشيال',
  'إدارة كاملة للطلبات والمخزون والمرتجعات والعملاء',
  'ترقية مرنة للاحترافية مع ترحيل الأيام المتبقية'
)
where code = 'basic_annual';

-- 2. Allow product discounts for Basic, Pro, and active Trial
create or replace function public.store_allows_discounts(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_store_basic_or_pro_active(p_store_id);
$$;

grant execute on function public.store_allows_discounts(uuid) to authenticated;

-- 3. Return `compare_at_price` on storefront whenever `store_allows_discounts` is true
drop function if exists public.get_public_store_products(text);
create or replace function public.get_public_store_products(p_store_slug text)
returns table (
  id uuid,
  product_code text,
  name text,
  price numeric(12,2),
  compare_at_price numeric(12,2),
  currency text,
  stock int,
  description text,
  image_url text,
  images text[],
  options jsonb,
  category_id uuid,
  category_name text,
  category_sort_order int,
  sold_count int,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_store_id uuid;
  v_store_currency text;
  v_store_status text;
  v_paid_expired boolean;
  v_is_pro boolean;
  v_allows_discounts boolean;
  v_limit int;
begin
  select s.id, s.currency, s.status into v_store_id, v_store_currency, v_store_status
  from public.stores s
  where s.slug = p_store_slug;

  if v_store_id is null or coalesce(v_store_status, 'active') <> 'active' then
    return;
  end if;

  v_paid_expired := public.is_store_subscription_expired(v_store_id);
  v_is_pro := public.is_store_pro_active(v_store_id);
  v_allows_discounts := public.store_allows_discounts(v_store_id);
  v_limit := public.get_store_effective_product_limit(v_store_id);

  if v_paid_expired then
    return query
    with ordered_sales as (
      select
        coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
        sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as qty
      from public.orders o
      cross join lateral jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) as item
      where o.store_id = v_store_id
        and o.status <> 'cancelled'
        and coalesce(item->>'product_id', item->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      group by 1
    ),
    returned_sales as (
      select
        coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
        sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as qty
      from public.order_returns r
      cross join lateral jsonb_array_elements(coalesce(r.items, '[]'::jsonb)) as item
      where r.store_id = v_store_id
        and coalesce(item->>'product_id', item->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      group by 1
    ),
    net_sales as (
      select
        os.pid,
        greatest(0, os.qty - coalesce(rs.qty, 0))::int as sold_qty
      from ordered_sales os
      left join returned_sales rs on rs.pid = os.pid
    ),
    ranked as (
      select
        p.id,
        p.product_code,
        p.name,
        p.price,
        null::numeric(12,2) as eff_compare_at_price,
        case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end as eff_currency,
        p.stock,
        p.description,
        p.image_url,
        p.images,
        coalesce(p.options, '[]'::jsonb) as prod_options,
        pc.id as cat_id,
        pc.name as cat_name,
        pc.sort_order as cat_sort_order,
        coalesce(ns.sold_qty, 0)::int as sold_qty,
        p.created_at,
        p.is_active,
        row_number() over (order by p.created_at asc, p.id asc) as rn
      from public.products p
      left join public.product_categories pc
        on pc.id = p.category_id
       and pc.store_id = v_store_id
       and pc.is_active = true
      left join net_sales ns on ns.pid = p.id
      where p.store_id = v_store_id
    )
    select
      r.id, r.product_code, r.name, r.price, r.eff_compare_at_price,
      r.eff_currency, r.stock, r.description, r.image_url, r.images,
      r.prod_options, r.cat_id, r.cat_name, r.cat_sort_order, r.sold_qty, r.created_at
    from ranked r
    where r.rn <= v_limit and r.is_active = true
    order by r.created_at desc;

  elsif not v_is_pro then
    -- Free plan, expired trial, or Basic plan: cap visible active products at `v_limit`
    -- (Basic plan keeps discounts enabled via `v_allows_discounts`; Free hides them!)
    return query
    with ordered_sales as (
      select
        coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
        sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as qty
      from public.orders o
      cross join lateral jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) as item
      where o.store_id = v_store_id
        and o.status <> 'cancelled'
        and coalesce(item->>'product_id', item->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      group by 1
    ),
    returned_sales as (
      select
        coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
        sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as qty
      from public.order_returns r
      cross join lateral jsonb_array_elements(coalesce(r.items, '[]'::jsonb)) as item
      where r.store_id = v_store_id
        and coalesce(item->>'product_id', item->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      group by 1
    ),
    net_sales as (
      select
        os.pid,
        greatest(0, os.qty - coalesce(rs.qty, 0))::int as sold_qty
      from ordered_sales os
      left join returned_sales rs on rs.pid = os.pid
    ),
    active_ranked as (
      select
        p.id,
        p.product_code,
        p.name,
        p.price,
        case
          when v_allows_discounts and p.compare_at_price is not null and p.compare_at_price > p.price
            then p.compare_at_price
          else null
        end as eff_compare_at_price,
        case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end as eff_currency,
        p.stock,
        p.description,
        p.image_url,
        p.images,
        coalesce(p.options, '[]'::jsonb) as prod_options,
        pc.id as cat_id,
        pc.name as cat_name,
        pc.sort_order as cat_sort_order,
        coalesce(ns.sold_qty, 0)::int as sold_qty,
        p.created_at,
        row_number() over (order by p.created_at asc, p.id asc) as rn
      from public.products p
      left join public.product_categories pc
        on pc.id = p.category_id
       and pc.store_id = v_store_id
       and pc.is_active = true
      left join net_sales ns on ns.pid = p.id
      where p.store_id = v_store_id
        and p.is_active = true
    )
    select
      r.id, r.product_code, r.name, r.price, r.eff_compare_at_price,
      r.eff_currency, r.stock, r.description, r.image_url, r.images,
      r.prod_options, r.cat_id, r.cat_name, r.cat_sort_order, r.sold_qty, r.created_at
    from active_ranked r
    where r.rn <= v_limit
    order by r.created_at desc;

  else
    return query
    with ordered_sales as (
      select
        coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
        sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as qty
      from public.orders o
      cross join lateral jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) as item
      where o.store_id = v_store_id
        and o.status <> 'cancelled'
        and coalesce(item->>'product_id', item->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      group by 1
    ),
    returned_sales as (
      select
        coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
        sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as qty
      from public.order_returns r
      cross join lateral jsonb_array_elements(coalesce(r.items, '[]'::jsonb)) as item
      where r.store_id = v_store_id
        and coalesce(item->>'product_id', item->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      group by 1
    ),
    net_sales as (
      select
        os.pid,
        greatest(0, os.qty - coalesce(rs.qty, 0))::int as sold_qty
      from ordered_sales os
      left join returned_sales rs on rs.pid = os.pid
    )
    select
      p.id,
      p.product_code,
      p.name,
      p.price,
      case
        when p.compare_at_price is not null and p.compare_at_price > p.price then p.compare_at_price
        else null
      end,
      case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end,
      p.stock,
      p.description,
      p.image_url,
      p.images,
      coalesce(p.options, '[]'::jsonb),
      pc.id,
      pc.name,
      pc.sort_order,
      coalesce(ns.sold_qty, 0)::int,
      p.created_at
    from public.products p
    left join public.product_categories pc
      on pc.id = p.category_id
     and pc.store_id = v_store_id
     and pc.is_active = true
    left join net_sales ns on ns.pid = p.id
    where p.store_id = v_store_id
      and p.is_active = true
    order by p.created_at desc;
  end if;
end;
$$;

grant execute on function public.get_public_store_products(text) to anon, authenticated;
