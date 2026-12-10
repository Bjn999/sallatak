-- ============================================================================
-- Sallatak (سلتك) Database Update #026: Product Discounts (`compare_at_price`)
-- - Add nullable `compare_at_price numeric(12,2)` to `public.products`
-- - Exclusive to Pro Annual plan (`code <> 'free'`) enforced in DB & UI
-- - Enforce `compare_at_price > price` and logical upper bound (`<= 99999999.99`)
-- - Upgrade `get_public_store_products` to return `compare_at_price`
-- ============================================================================

-- 1. Column on `public.products`
alter table public.products
  add column if not exists compare_at_price numeric(12,2)
  check (compare_at_price is null or compare_at_price > 0);

-- 2. Helper: Does store plan allow product discounts (Pro Annual exclusive)
create or replace function public.store_allows_discounts(p_store_id uuid)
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
  );
$$;

grant execute on function public.store_allows_discounts(uuid) to authenticated;

-- 3. Upgrade `guard_product_mutations` to enforce `compare_at_price` rules & Pro plan exclusivity
create or replace function public.guard_product_mutations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store_id uuid;
  v_is_admin boolean := false;
  v_expired boolean;
  v_limit int;
  v_current_count int;
  v_max_groups int := 3;
  v_max_values int := 15;
  v_group jsonb;
  v_val jsonb;
  v_gname text;
  v_vlabel text;
  v_vdelta numeric;
  v_seen_groups text[] := array[]::text[];
  v_seen_vals text[];
begin
  if auth.uid() is not null then
    select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin')
      into v_is_admin;
  else
    v_is_admin := true;
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    new.name := trim(coalesce(new.name, ''));
    if length(new.name) < 2 or length(new.name) > 100 then
      raise exception 'يجب أن يكون اسم المنتج بين حرفين و100 حرف.';
    end if;

    if new.description is not null and length(trim(new.description)) > 600 then
      raise exception 'الحد الأقصى لوصف المنتج هو 600 حرف.';
    end if;

    if new.price is null or new.price < 0 or new.price > 99999999.99 then
      raise exception 'السعر يجب أن يكون بين 0 و 99,999,999.';
    end if;

    -- Validate `compare_at_price` (السعر قبل الخصم — حصري للباقة الاحترافية السنوية)
    if new.compare_at_price is not null then
      if not v_is_admin
         and current_setting('dukany.bypass_product_guard', true) <> 'on'
         and not public.store_allows_discounts(new.store_id) then
        raise exception 'ميزة الخصومات والسعر قبل التخفيض متاحة لمشتركي الباقة الاحترافية (السنوية) فقط.';
      end if;

      if new.compare_at_price > 99999999.99 then
        raise exception 'السعر قبل الخصم يجب ألا يتجاوز 99,999,999.';
      end if;

      if new.compare_at_price <= new.price then
        raise exception 'السعر قبل الخصم يجب أن يكون أكبر من سعر البيع الحالي.';
      end if;
    end if;

    if new.stock is null or new.stock < 0 or new.stock > 999999 then
      raise exception 'الكمية يجب أن تكون عدداً صحيحاً بين 0 و 999,999.';
    end if;

    if new.category_id is not null then
      if not exists (
        select 1
        from public.product_categories pc
        where pc.id = new.category_id
          and pc.store_id = new.store_id
      ) then
        raise exception 'القسم المختار غير تابع لهذا المتجر.';
      end if;
    end if;

    -- Normalize & validate `options`
    if new.options is null then
      new.options := '[]'::jsonb;
    end if;

    if jsonb_typeof(new.options) <> 'array' then
      raise exception 'صيغة خيارات المنتج غير صالحة.';
    end if;

    if jsonb_array_length(new.options) > 0 then
      if not v_is_admin and current_setting('dukany.bypass_product_guard', true) <> 'on' then
        select l.max_groups, l.max_values
          into v_max_groups, v_max_values
        from public.get_store_option_limits(new.store_id) l;
      end if;

      if jsonb_array_length(new.options) > v_max_groups then
        if v_max_groups = 1 then
          raise exception 'الباقة المجانية تتيح مجموعة خيارات واحدة لكل منتج. قم بالترقية للباقة الاحترافية لإضافة حتى 3 مجموعات.';
        else
          raise exception 'الحد الأقصى لمجموعات الخيارات لكل منتج هو % مجموعات.', v_max_groups;
        end if;
      end if;

      for v_group in select * from jsonb_array_elements(new.options) loop
        if jsonb_typeof(v_group) <> 'object' then
          raise exception 'صيغة مجموعة الخيارات غير صالحة.';
        end if;

        v_gname := trim(coalesce(v_group->>'name', ''));
        if length(v_gname) < 1 or length(v_gname) > 30 then
          raise exception 'يجب أن يكون اسم مجموعة الخيارات بين حرف واحد و30 حرفاً.';
        end if;

        if lower(v_gname) = any(v_seen_groups) then
          raise exception 'لا يمكن تكرار اسم مجموعة الخيارات "%" في نفس المنتج.', v_gname;
        end if;
        v_seen_groups := array_append(v_seen_groups, lower(v_gname));

        if v_group->'values' is null
           or jsonb_typeof(v_group->'values') <> 'array'
           or jsonb_array_length(v_group->'values') = 0 then
          raise exception 'يجب إضافة قيمة واحدة على الأقل داخل خيار "%".', v_gname;
        end if;

        if jsonb_array_length(v_group->'values') > v_max_values then
          raise exception 'الحد الأقصى لعدد القيم داخل خيار "%" هو % قيمة.', v_gname, v_max_values;
        end if;

        v_seen_vals := array[]::text[];
        for v_val in select * from jsonb_array_elements(v_group->'values') loop
          v_vlabel := trim(coalesce(v_val->>'label', ''));
          if length(v_vlabel) < 1 or length(v_vlabel) > 30 then
            raise exception 'يجب أن يكون اسم كل قيمة خيار بين حرف واحد و30 حرفاً.';
          end if;

          if lower(v_vlabel) = any(v_seen_vals) then
            raise exception 'لا يمكن تكرار القيمة "%" داخل خيار "%".', v_vlabel, v_gname;
          end if;
          v_seen_vals := array_append(v_seen_vals, lower(v_vlabel));

          v_vdelta := coalesce((v_val->>'price_delta')::numeric, 0);
          if v_vdelta < 0 or v_vdelta > 99999999.99 then
            raise exception 'فرق السعر للخيار "%" غير صالح.', v_vlabel;
          end if;
        end loop;
      end loop;
    end if;
  end if;

  if current_setting('dukany.bypass_product_guard', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if v_is_admin then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  v_store_id := case when tg_op = 'DELETE' then old.store_id else new.store_id end;
  v_expired := public.is_store_subscription_expired(v_store_id);

  if v_expired then
    raise exception 'انتهت صلاحية اشتراك المتجر. يرجى تجديد الاشتراك لرفع القيد عن إضافة وتعديل وحذف المنتجات.';
  end if;

  if tg_op = 'INSERT' then
    v_limit := public.get_store_effective_product_limit(v_store_id);
    select count(*) into v_current_count from public.products where store_id = v_store_id;
    if v_current_count >= v_limit then
      raise exception 'لقد وصلت إلى الحد الأقصى المسموح به للمنتجات (%). قم بترقية الباقة أو زيادة حصة المنتجات من الإعدادات.', v_limit;
    end if;
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- 4. Upgrade `get_public_store_products` to return `compare_at_price`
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
  v_expired boolean;
begin
  select s.id, s.currency, s.status into v_store_id, v_store_currency, v_store_status
  from public.stores s
  where s.slug = p_store_slug;

  if v_store_id is null or coalesce(v_store_status, 'active') <> 'active' then
    return;
  end if;

  v_expired := public.is_store_subscription_expired(v_store_id);

  if v_expired then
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
        case
          when p.compare_at_price is not null and p.compare_at_price > p.price then p.compare_at_price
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
      r.id,
      r.product_code,
      r.name,
      r.price,
      r.eff_compare_at_price,
      r.eff_currency,
      r.stock,
      r.description,
      r.image_url,
      r.images,
      r.prod_options,
      r.cat_id,
      r.cat_name,
      r.cat_sort_order,
      r.sold_qty,
      r.created_at
    from ranked r
    where r.rn <= 50 and r.is_active = true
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
