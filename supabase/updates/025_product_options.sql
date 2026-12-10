-- ============================================================================
-- Sallatak (سلتك) Database Update #025: Flexible Product Options (خيارات المنتج)
-- - Add `options jsonb` column to `public.products`
--   Shape: [{ "name": "المقاس", "values": [{ "label": "M", "price_delta": 0, "available": true }] }]
-- - Plan limits enforced in DB:
--     Free plan: up to 1 option group per product, up to 8 values per group
--     Pro Annual plan: up to 3 option groups per product, up to 15 values per group
-- - Upgrade `get_public_store_products` to return `options`
-- - Upgrade `place_order`, `transition_order_status`, `update_order_items`,
--   and `create_order_return` to validate selected options server-side, compute
--   option price deltas securely, key distinct option lines via `line_key`,
--   and aggregate stock deductions/restocks cleanly per `product_id`.
-- ============================================================================

-- 1. Column on `public.products`
alter table public.products
  add column if not exists options jsonb not null default '[]'::jsonb;

-- 2. Plan Option Limits Helper (Free: 1 group / 8 values, Pro: 3 groups / 15 values)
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
  with current_plan as (
    select coalesce(p.code, 'free') as plan_code
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = p_store_id
      and ss.is_current = true
    limit 1
  )
  select
    case when coalesce((select plan_code from current_plan), 'free') = 'free' then 1 else 3 end as max_groups,
    case when coalesce((select plan_code from current_plan), 'free') = 'free' then 8 else 15 end as max_values;
$$;

grant execute on function public.get_store_option_limits(uuid) to authenticated;

-- 3. Deterministic Order Line Key Helper (matches frontend `buildOrderLineKey`)
create or replace function public.build_order_line_key(
  p_product_id uuid,
  p_selected_options jsonb default null
)
returns text
language plpgsql
immutable
as $$
declare
  v_pairs text;
begin
  if p_selected_options is null
     or jsonb_typeof(p_selected_options) <> 'object' then
    return p_product_id::text;
  end if;

  select string_agg(trim(k) || '=' || trim(v), '|' order by trim(k) asc)
    into v_pairs
  from jsonb_each_text(p_selected_options) as t(k, v)
  where length(trim(k)) > 0 and length(trim(coalesce(v, ''))) > 0;

  if v_pairs is null or v_pairs = '' then
    return p_product_id::text;
  end if;

  return p_product_id::text || '::' || v_pairs;
end;
$$;

-- 4. Server-side Option Validation & Price Delta Calculation Helper
create or replace function public.validate_and_price_product_options(
  p_product_options jsonb,
  p_selected_options jsonb,
  p_product_name text
)
returns table (
  clean_options jsonb,
  options_label text,
  price_delta numeric(12,2)
)
language plpgsql
immutable
as $$
declare
  v_group jsonb;
  v_val jsonb;
  v_gname text;
  v_chosen text;
  v_found boolean;
  v_available boolean;
  v_val_delta numeric(12,2);
  v_clean jsonb := '{}'::jsonb;
  v_parts text[] := array[]::text[];
  v_total_delta numeric(12,2) := 0;
begin
  if p_product_options is null
     or jsonb_typeof(p_product_options) <> 'array'
     or jsonb_array_length(p_product_options) = 0 then
    clean_options := '{}'::jsonb;
    options_label := null;
    price_delta := 0;
    return next;
    return;
  end if;

  for v_group in select * from jsonb_array_elements(p_product_options) loop
    v_gname := trim(coalesce(v_group->>'name', ''));
    if v_gname = '' then
      continue;
    end if;

    v_chosen := null;
    if p_selected_options is not null and jsonb_typeof(p_selected_options) = 'object' then
      v_chosen := nullif(trim(coalesce(p_selected_options->>v_gname, '')), '');
    end if;

    if v_chosen is null then
      raise exception 'يرجى تحديد خيار "%" للمنتج "%".', v_gname, p_product_name;
    end if;

    v_found := false;
    v_available := false;
    v_val_delta := 0;

    for v_val in select * from jsonb_array_elements(coalesce(v_group->'values', '[]'::jsonb)) loop
      if trim(coalesce(v_val->>'label', '')) = v_chosen then
        v_found := true;
        v_available := coalesce((v_val->>'available')::boolean, true);
        v_val_delta := greatest(0, coalesce((v_val->>'price_delta')::numeric, 0));
        exit;
      end if;
    end loop;

    if not v_found then
      raise exception 'الخيار "%" غير صالح للمنتج "%".', v_chosen, p_product_name;
    end if;

    if not v_available then
      raise exception 'الخيار "%: %" غير متوفر حالياً للمنتج "%".', v_gname, v_chosen, p_product_name;
    end if;

    v_clean := jsonb_set(v_clean, array[v_gname], to_jsonb(v_chosen), true);
    v_parts := array_append(v_parts, v_gname || ': ' || v_chosen);
    v_total_delta := v_total_delta + v_val_delta;
  end loop;

  clean_options := v_clean;
  options_label := case when coalesce(array_length(v_parts, 1), 0) > 0 then array_to_string(v_parts, ' · ') else null end;
  price_delta := round(v_total_delta, 2);
  return next;
end;
$$;

-- 5. Upgrade `guard_product_mutations` to validate `options` & enforce plan limits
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

-- 6. Upgrade `get_public_store_products` to return `options`
drop function if exists public.get_public_store_products(text);
create or replace function public.get_public_store_products(p_store_slug text)
returns table (
  id uuid,
  product_code text,
  name text,
  price numeric(12,2),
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

-- 7. Upgrade `place_order` to validate options, price deltas, and merge identical `line_key`
create or replace function public.place_order(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_customer_address text,
  p_items jsonb,
  p_dial_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store record;
  v_country record;
  v_customer_id uuid;
  v_order_id uuid;
  v_clean_name text;
  v_clean_phone text;
  v_local_phone text;
  v_clean_address text;
  v_effective_dial text;
  v_item jsonb;
  v_product record;
  v_opt record;
  v_qty int;
  v_unit_price numeric(12,2);
  v_item_currency text;
  v_line_key text;
  v_line_total numeric(12,2);
  v_total numeric(12,2) := 0;
  v_prev_curr_total numeric(12,2);
  v_totals_by_currency jsonb := '{}'::jsonb;
  v_merged_map jsonb := '{}'::jsonb;
  v_merged_order text[] := array[]::text[];
  v_existing_line jsonb;
  v_new_qty int;
  v_verified_items jsonb := '[]'::jsonb;
  v_expired boolean;
  v_product_rank int;
begin
  v_clean_name := trim(coalesce(p_customer_name, ''));
  v_clean_address := nullif(trim(coalesce(p_customer_address, '')), '');

  if length(v_clean_name) < 2 then
    raise exception 'يرجى إدخال اسم صحيح.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'السلة فارغة.';
  end if;

  select s.id, s.name, s.whatsapp, s.currency, s.status, coalesce(c.dial_code, '967') as dial_code
    into v_store
  from public.stores s
  left join public.countries c on c.code = s.country_code
  where s.slug = p_store_slug;

  if not found then
    raise exception 'المتجر غير موجود.';
  end if;

  if coalesce(v_store.status, 'active') <> 'active' then
    raise exception 'هذا المتجر موقوف مؤقتاً ولا يستقبل طلبات حالياً.';
  end if;

  v_effective_dial := coalesce(
    nullif(regexp_replace(coalesce(p_dial_code, ''), '[^0-9]', '', 'g'), ''),
    v_store.dial_code
  );
  v_clean_phone := public.normalize_phone(p_customer_phone, v_effective_dial);

  if left(v_clean_phone, length(v_effective_dial)) = v_effective_dial then
    v_local_phone := substr(v_clean_phone, length(v_effective_dial) + 1);
  else
    v_local_phone := v_clean_phone;
  end if;

  select name_ar, phone_min_length, phone_max_length, phone_pattern, phone_example
    into v_country
  from public.countries
  where dial_code = v_effective_dial
  order by sort_order asc
  limit 1;

  if found then
    if length(v_local_phone) < v_country.phone_min_length
       or length(v_local_phone) > v_country.phone_max_length
       or (v_country.phone_pattern is not null and v_local_phone !~ v_country.phone_pattern) then
      raise exception 'رقم الهاتف غير صالح لدولة %. يجب أن يتكون من % أرقام مثل: %',
        v_country.name_ar,
        v_country.phone_max_length,
        coalesce(v_country.phone_example, '');
    end if;
  elsif v_clean_phone !~ '^\d{9,15}$' then
    raise exception 'يرجى إدخال رقم هاتف صحيح.';
  end if;

  v_expired := public.is_store_subscription_expired(v_store.id);

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_qty <= 0 then
      raise exception 'كمية المنتج غير صالحة.';
    end if;

    select p.id, p.product_code, p.name, p.price, p.currency, p.stock, p.is_active, coalesce(p.options, '[]'::jsonb) as options
      into v_product
    from public.products p
    where p.id = (v_item->>'product_id')::uuid
      and p.store_id = v_store.id;

    if not found or not v_product.is_active then
      raise exception 'أحد المنتجات المطلوبة غير متاح حالياً.';
    end if;

    if v_expired then
      select rn into v_product_rank from (
        select id, row_number() over (order by created_at asc, id asc) as rn
        from public.products
        where store_id = v_store.id
      ) ranked where id = v_product.id;

      if coalesce(v_product_rank, 999999) > 50 then
        raise exception 'المنتج "%" غير متاح حالياً.', v_product.name;
      end if;
    end if;

    if v_product.stock <= 0 then
      raise exception 'المنتج "%" منتهي الكمية.', v_product.name;
    end if;

    select *
      into v_opt
    from public.validate_and_price_product_options(
      v_product.options,
      v_item->'selected_options',
      v_product.name
    );

    v_unit_price := round(v_product.price + coalesce(v_opt.price_delta, 0), 2);
    v_item_currency := case
      when v_store.currency = 'UNSPECIFIED' then coalesce(v_product.currency, 'YER')
      else v_store.currency
    end;
    v_line_key := public.build_order_line_key(v_product.id, v_opt.clean_options);

    if v_merged_map ? v_line_key then
      v_existing_line := v_merged_map->v_line_key;
      v_new_qty := coalesce((v_existing_line->>'quantity')::int, 0) + v_qty;
      v_line_total := round(v_unit_price * v_new_qty, 2);
      v_existing_line := jsonb_set(v_existing_line, array['quantity'], to_jsonb(v_new_qty), true);
      v_existing_line := jsonb_set(v_existing_line, array['line_total'], to_jsonb(v_line_total), true);
      v_merged_map := jsonb_set(v_merged_map, array[v_line_key], v_existing_line, true);
    else
      v_line_total := round(v_unit_price * v_qty, 2);
      v_merged_order := array_append(v_merged_order, v_line_key);
      v_merged_map := jsonb_set(
        v_merged_map,
        array[v_line_key],
        jsonb_build_object(
          'line_key', v_line_key,
          'product_id', v_product.id,
          'product_code', v_product.product_code,
          'name', v_product.name,
          'selected_options', coalesce(v_opt.clean_options, '{}'::jsonb),
          'options_label', v_opt.options_label,
          'price', v_unit_price,
          'currency', v_item_currency,
          'quantity', v_qty,
          'line_total', v_line_total
        ),
        true
      );
    end if;
  end loop;

  foreach v_line_key in array v_merged_order loop
    v_existing_line := v_merged_map->v_line_key;
    v_line_total := coalesce((v_existing_line->>'line_total')::numeric, 0);
    v_item_currency := coalesce(v_existing_line->>'currency', 'YER');
    v_total := v_total + v_line_total;

    v_prev_curr_total := coalesce((v_totals_by_currency->>v_item_currency)::numeric, 0);
    v_totals_by_currency := jsonb_set(
      v_totals_by_currency,
      array[v_item_currency],
      to_jsonb(v_prev_curr_total + v_line_total),
      true
    );

    v_verified_items := v_verified_items || jsonb_build_array(v_existing_line);
  end loop;

  insert into public.customers (store_id, name, phone, address)
  values (v_store.id, v_clean_name, v_clean_phone, v_clean_address)
  on conflict (store_id, phone) do update set
    name = excluded.name,
    address = coalesce(excluded.address, public.customers.address)
  returning id into v_customer_id;

  insert into public.orders (store_id, customer_id, total, status, items, stock_deducted)
  values (v_store.id, v_customer_id, v_total, 'new', v_verified_items, false)
  returning id into v_order_id;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_code', '#' || upper(substr(replace(v_order_id::text, '-', ''), 1, 6)),
    'total', v_total,
    'currency', v_store.currency,
    'totals_by_currency', v_totals_by_currency,
    'store_name', v_store.name,
    'store_whatsapp', v_store.whatsapp,
    'customer_phone', v_clean_phone,
    'items', v_verified_items
  );
end;
$$;

grant execute on function public.place_order(text, text, text, text, jsonb, text) to anon, authenticated;

-- 8. Upgrade `transition_order_status` to aggregate quantities per `product_id` across option lines
create or replace function public.transition_order_status(
  p_order_id uuid,
  p_new_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_order_code text;
  v_agg record;
  v_product record;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً.';
  end if;

  if p_new_status not in ('processing', 'completed', 'cancelled') then
    raise exception 'حالة الطلب غير صالحة.';
  end if;

  select o.*
    into v_order
  from public.orders o
  join public.stores s on s.id = o.store_id
  where o.id = p_order_id
    and s.owner_id = auth.uid()
  for update of o;

  if not found then
    raise exception 'الطلب غير موجود أو لا تملك صلاحية تعديله.';
  end if;

  if v_order.status = 'cancelled' then
    raise exception 'لا يمكن تغيير حالة طلب ملغي.';
  end if;

  if v_order.status = 'completed' then
    raise exception 'الطلب مكتمل ومغلق بالفعل.';
  end if;

  if v_order.status = 'new' and p_new_status = 'completed' then
    raise exception 'يجب تجهيز الطلب أولاً قبل إكماله.';
  end if;

  if v_order.status = 'processing' and p_new_status = 'processing' then
    return jsonb_build_object('order_id', v_order.id, 'status', v_order.status, 'stock_deducted', v_order.stock_deducted);
  end if;

  v_order_code := '#' || upper(substr(replace(v_order.id::text, '-', ''), 1, 6));

  if v_order.status = 'new' and p_new_status = 'processing' then
    perform set_config('dukany.bypass_product_guard', 'on', true);
    perform set_config('dukany.order_transition', 'on', true);
    perform set_config('dukany.stock_log_reason', 'order_sale', true);
    perform set_config('dukany.stock_log_order_id', v_order.id::text, true);
    perform set_config('dukany.stock_log_order_code', v_order_code, true);
    perform set_config('dukany.stock_log_note', '', true);

    for v_agg in
      select
        coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
        sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as total_qty
      from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) as item
      where coalesce(item->>'product_id', item->>'id') is not null
      group by 1
      order by 1
    loop
      if v_agg.pid is not null and v_agg.total_qty > 0 then
        select id, name, stock
          into v_product
        from public.products
        where id = v_agg.pid and store_id = v_order.store_id
        for update;

        if not found then
          raise exception 'أحد منتجات هذا الطلب لم يعد موجوداً في الكتالوج.';
        end if;

        if v_product.stock < v_agg.total_qty then
          raise exception 'المخزون غير كافٍ للمنتج "%" (المتوفر: %، المطلوب: %).', v_product.name, v_product.stock, v_agg.total_qty;
        end if;

        update public.products
        set stock = stock - v_agg.total_qty
        where id = v_product.id;
      end if;
    end loop;

    perform set_config('dukany.stock_log_reason', '', true);

    update public.orders
    set status = 'processing', stock_deducted = true
    where id = v_order.id;

    return jsonb_build_object('order_id', v_order.id, 'status', 'processing', 'stock_deducted', true);
  end if;

  if v_order.status = 'processing' and p_new_status = 'completed' then
    perform set_config('dukany.order_transition', 'on', true);

    update public.orders
    set status = 'completed'
    where id = v_order.id;

    return jsonb_build_object('order_id', v_order.id, 'status', 'completed', 'stock_deducted', v_order.stock_deducted);
  end if;

  if p_new_status = 'cancelled' then
    perform set_config('dukany.bypass_product_guard', 'on', true);
    perform set_config('dukany.order_transition', 'on', true);

    if v_order.stock_deducted then
      perform set_config('dukany.stock_log_reason', 'order_cancel_restock', true);
      perform set_config('dukany.stock_log_order_id', v_order.id::text, true);
      perform set_config('dukany.stock_log_order_code', v_order_code, true);
      perform set_config('dukany.stock_log_note', '', true);

      for v_agg in
        select
          coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
          sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as total_qty
        from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) as item
        where coalesce(item->>'product_id', item->>'id') is not null
        group by 1
        order by 1
      loop
        if v_agg.pid is not null and v_agg.total_qty > 0 then
          update public.products
          set stock = stock + v_agg.total_qty
          where id = v_agg.pid and store_id = v_order.store_id;
        end if;
      end loop;

      perform set_config('dukany.stock_log_reason', '', true);
    end if;

    update public.orders
    set status = 'cancelled', stock_deducted = false
    where id = v_order.id;

    return jsonb_build_object('order_id', v_order.id, 'status', 'cancelled', 'stock_deducted', false);
  end if;

  raise exception 'انتقال الحالة غير مسموح به.';
end;
$$;

grant execute on function public.transition_order_status(uuid, text) to authenticated;

-- 9. Upgrade `update_order_items` to preserve distinct option lines (`line_key`) & aggregate stock deltas by `product_id`
create or replace function public.update_order_items(
  p_order_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_order_code text;
  v_store_currency text;
  v_old_line_map jsonb := '{}'::jsonb;
  v_old_prod_qty jsonb := '{}'::jsonb;
  v_new_prod_qty jsonb := '{}'::jsonb;
  v_new_line_map jsonb := '{}'::jsonb;
  v_new_line_order text[] := array[]::text[];
  v_item jsonb;
  v_pid text;
  v_lkey text;
  v_qty int;
  v_old_qty int;
  v_new_qty int;
  v_delta int;
  v_product record;
  v_opt record;
  v_existing_old jsonb;
  v_existing_new jsonb;
  v_unit_price numeric(12,2);
  v_item_currency text;
  v_sel_opts jsonb;
  v_opt_label text;
  v_line_total numeric(12,2);
  v_total numeric(12,2) := 0;
  v_verified_items jsonb := '[]'::jsonb;
  v_all_pid text;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'لا يمكن حفظ طلب فارغ. إذا كنت تريد حذف جميع الأصناف، قم بإلغاء الطلب بدلاً من ذلك.';
  end if;

  select o.*, s.currency as store_currency
    into v_order
  from public.orders o
  join public.stores s on s.id = o.store_id
  where o.id = p_order_id
    and s.owner_id = auth.uid()
  for update of o;

  if not found then
    raise exception 'الطلب غير موجود أو لا تملك صلاحية تعديله.';
  end if;

  if v_order.status not in ('new', 'processing') then
    raise exception 'لا يمكن تعديل أصناف الطلب بعد إكماله أو إلغائه.';
  end if;

  v_store_currency := coalesce(v_order.store_currency, 'YER');
  v_order_code := '#' || upper(substr(replace(v_order.id::text, '-', ''), 1, 6));

  -- Index old lines by `line_key` and aggregate old quantities per `product_id`
  for v_item in select * from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) loop
    v_pid := coalesce(v_item->>'product_id', v_item->>'id');
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_pid is not null and v_qty > 0 then
      v_lkey := coalesce(
        nullif(trim(coalesce(v_item->>'line_key', '')), ''),
        public.build_order_line_key(v_pid::uuid, v_item->'selected_options')
      );
      v_old_line_map := jsonb_set(v_old_line_map, array[v_lkey], v_item, true);
      v_old_prod_qty := jsonb_set(
        v_old_prod_qty,
        array[v_pid],
        to_jsonb(coalesce((v_old_prod_qty->>v_pid)::int, 0) + v_qty),
        true
      );
    end if;
  end loop;

  -- Build verified new lines & aggregate new quantities per `product_id`
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := coalesce(v_item->>'product_id', v_item->>'id');
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_pid is null or v_qty <= 0 then
      raise exception 'بيانات الأصناف أو الكميات غير صالحة.';
    end if;

    v_lkey := nullif(trim(coalesce(v_item->>'line_key', '')), '');
    if v_lkey is not null and v_old_line_map ? v_lkey then
      v_existing_old := v_old_line_map->v_lkey;
      v_sel_opts := coalesce(v_existing_old->'selected_options', '{}'::jsonb);
      v_opt_label := nullif(trim(coalesce(v_existing_old->>'options_label', '')), '');
      v_unit_price := coalesce((v_existing_old->>'price')::numeric, 0);
      v_item_currency := coalesce(v_existing_old->>'currency', case when v_store_currency = 'UNSPECIFIED' then 'YER' else v_store_currency end);

      select id, product_code, name
        into v_product
      from public.products
      where id = v_pid::uuid and store_id = v_order.store_id;

      if not found then
        raise exception 'أحد المنتجات المحددة لم يعد موجوداً في الكتالوج.';
      end if;
    else
      select id, product_code, name, price, currency, coalesce(options, '[]'::jsonb) as options
        into v_product
      from public.products
      where id = v_pid::uuid and store_id = v_order.store_id;

      if not found then
        raise exception 'أحد المنتجات المحددة لم يعد موجوداً في الكتالوج.';
      end if;

      select *
        into v_opt
      from public.validate_and_price_product_options(
        v_product.options,
        v_item->'selected_options',
        v_product.name
      );

      v_sel_opts := coalesce(v_opt.clean_options, '{}'::jsonb);
      v_opt_label := v_opt.options_label;
      v_lkey := public.build_order_line_key(v_product.id, v_sel_opts);

      if v_old_line_map ? v_lkey then
        v_existing_old := v_old_line_map->v_lkey;
        v_unit_price := coalesce((v_existing_old->>'price')::numeric, round(v_product.price + coalesce(v_opt.price_delta, 0), 2));
        v_item_currency := coalesce(v_existing_old->>'currency', case when v_store_currency = 'UNSPECIFIED' then coalesce(v_product.currency, 'YER') else v_store_currency end);
      else
        v_unit_price := round(v_product.price + coalesce(v_opt.price_delta, 0), 2);
        v_item_currency := case
          when v_store_currency = 'UNSPECIFIED' then coalesce(v_product.currency, 'YER')
          else v_store_currency
        end;
      end if;
    end if;

    v_new_prod_qty := jsonb_set(
      v_new_prod_qty,
      array[v_pid],
      to_jsonb(coalesce((v_new_prod_qty->>v_pid)::int, 0) + v_qty),
      true
    );

    if v_new_line_map ? v_lkey then
      v_existing_new := v_new_line_map->v_lkey;
      v_new_qty := coalesce((v_existing_new->>'quantity')::int, 0) + v_qty;
      v_line_total := round(v_unit_price * v_new_qty, 2);
      v_existing_new := jsonb_set(v_existing_new, array['quantity'], to_jsonb(v_new_qty), true);
      v_existing_new := jsonb_set(v_existing_new, array['line_total'], to_jsonb(v_line_total), true);
      v_new_line_map := jsonb_set(v_new_line_map, array[v_lkey], v_existing_new, true);
    else
      v_line_total := round(v_unit_price * v_qty, 2);
      v_new_line_order := array_append(v_new_line_order, v_lkey);
      v_new_line_map := jsonb_set(
        v_new_line_map,
        array[v_lkey],
        jsonb_build_object(
          'line_key', v_lkey,
          'product_id', v_product.id,
          'product_code', v_product.product_code,
          'name', v_product.name,
          'selected_options', v_sel_opts,
          'options_label', v_opt_label,
          'price', v_unit_price,
          'currency', v_item_currency,
          'quantity', v_qty,
          'line_total', v_line_total
        ),
        true
      );
    end if;
  end loop;

  -- Adjust stock per `product_id` when order is already deducted (`processing`)
  if v_order.status = 'processing' and v_order.stock_deducted then
    perform set_config('dukany.bypass_product_guard', 'on', true);
    perform set_config('dukany.stock_log_order_id', v_order.id::text, true);
    perform set_config('dukany.stock_log_order_code', v_order_code, true);
    perform set_config('dukany.stock_log_note', '', true);

    for v_all_pid in
      select distinct k
      from (
        select jsonb_object_keys(v_old_prod_qty) as k
        union
        select jsonb_object_keys(v_new_prod_qty) as k
      ) keys
      order by k asc
    loop
      v_old_qty := coalesce((v_old_prod_qty->>v_all_pid)::int, 0);
      v_new_qty := coalesce((v_new_prod_qty->>v_all_pid)::int, 0);
      v_delta := v_new_qty - v_old_qty;

      if v_delta > 0 then
        select id, name, stock
          into v_product
        from public.products
        where id = v_all_pid::uuid and store_id = v_order.store_id
        for update;

        if not found then
          raise exception 'أحد المنتجات المحددة غير موجود في المتجر.';
        end if;

        if v_product.stock < v_delta then
          raise exception 'المخزون غير كافٍ للزيادة على المنتج "%" (المتوفر: %، الزيادة المطلوبة: %).',
            v_product.name, v_product.stock, v_delta;
        end if;

        perform set_config('dukany.stock_log_reason', 'order_edit_deduct', true);
        update public.products
        set stock = stock - v_delta
        where id = v_product.id;
      elsif v_delta < 0 then
        perform set_config('dukany.stock_log_reason', 'order_edit_restock', true);
        update public.products
        set stock = stock + abs(v_delta)
        where id = v_all_pid::uuid and store_id = v_order.store_id;
      end if;
    end loop;

    perform set_config('dukany.stock_log_reason', '', true);
  end if;

  foreach v_lkey in array v_new_line_order loop
    v_existing_new := v_new_line_map->v_lkey;
    v_total := v_total + coalesce((v_existing_new->>'line_total')::numeric, 0);
    v_verified_items := v_verified_items || jsonb_build_array(v_existing_new);
  end loop;

  update public.orders
  set items = v_verified_items, total = v_total
  where id = v_order.id;

  return jsonb_build_object(
    'order_id', v_order.id,
    'total', v_total,
    'items', v_verified_items,
    'status', v_order.status,
    'stock_deducted', v_order.stock_deducted
  );
end;
$$;

grant execute on function public.update_order_items(uuid, jsonb) to authenticated;

-- 10. Upgrade `create_order_return` to key returns by `line_key` and restock by `product_id`
create or replace function public.create_order_return(
  p_order_id uuid,
  p_items jsonb,
  p_restock boolean default true,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_order_code text;
  v_store_currency text;
  v_ordered_qty_map jsonb := '{}'::jsonb;
  v_ordered_item_map jsonb := '{}'::jsonb;
  v_prev_returned_map jsonb := '{}'::jsonb;
  v_restock_by_pid jsonb := '{}'::jsonb;
  v_ret_row record;
  v_item jsonb;
  v_pid text;
  v_lkey text;
  v_qty int;
  v_max_returnable int;
  v_orig_item jsonb;
  v_prod_code text;
  v_unit_price numeric(12,2);
  v_item_currency text;
  v_line_total numeric(12,2);
  v_return_total numeric(12,2) := 0;
  v_verified_items jsonb := '[]'::jsonb;
  v_created public.order_returns%rowtype;
  v_restock_pid text;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'يرجى تحديد صنف واحد على الأقل للإرجاع.';
  end if;

  select o.*, s.currency as store_currency
    into v_order
  from public.orders o
  join public.stores s on s.id = o.store_id
  where o.id = p_order_id
    and s.owner_id = auth.uid()
  for update of o;

  if not found then
    raise exception 'الطلب غير موجود أو لا تملك صلاحية تعديله.';
  end if;

  if v_order.status <> 'completed' then
    raise exception 'تسجيل المرتجع متاح للطلبات المكتملة فقط.';
  end if;

  v_store_currency := coalesce(v_order.store_currency, 'YER');
  v_order_code := '#' || upper(substr(replace(v_order.id::text, '-', ''), 1, 6));

  for v_item in select * from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) loop
    v_pid := coalesce(v_item->>'product_id', v_item->>'id');
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_pid is not null and v_qty > 0 then
      v_lkey := coalesce(nullif(trim(coalesce(v_item->>'line_key', '')), ''), v_pid);
      v_ordered_qty_map := jsonb_set(
        v_ordered_qty_map,
        array[v_lkey],
        to_jsonb(coalesce((v_ordered_qty_map->>v_lkey)::int, 0) + v_qty),
        true
      );
      v_ordered_item_map := jsonb_set(v_ordered_item_map, array[v_lkey], v_item, true);
    end if;
  end loop;

  for v_ret_row in select items from public.order_returns where order_id = v_order.id loop
    for v_item in select * from jsonb_array_elements(coalesce(v_ret_row.items, '[]'::jsonb)) loop
      v_pid := coalesce(v_item->>'product_id', v_item->>'id');
      v_qty := coalesce((v_item->>'quantity')::int, 0);
      if v_pid is not null and v_qty > 0 then
        v_lkey := coalesce(nullif(trim(coalesce(v_item->>'line_key', '')), ''), v_pid);
        v_prev_returned_map := jsonb_set(
          v_prev_returned_map,
          array[v_lkey],
          to_jsonb(coalesce((v_prev_returned_map->>v_lkey)::int, 0) + v_qty),
          true
        );
      end if;
    end loop;
  end loop;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := coalesce(v_item->>'product_id', v_item->>'id');
    v_lkey := coalesce(nullif(trim(coalesce(v_item->>'line_key', '')), ''), v_pid);
    v_qty := coalesce((v_item->>'quantity')::int, 0);

    if v_lkey is null or v_qty <= 0 then
      raise exception 'كمية الإرجاع غير صالحة.';
    end if;

    if not (v_ordered_qty_map ? v_lkey) then
      raise exception 'أحد الأصناف المحددة غير موجود في هذا الطلب.';
    end if;

    v_max_returnable := (v_ordered_qty_map->>v_lkey)::int - coalesce((v_prev_returned_map->>v_lkey)::int, 0);

    if v_qty > v_max_returnable then
      raise exception 'الكمية المطلوب إرجاعها تتجاوز الكمية المتبقية القابلة للإرجاع (%).', v_max_returnable;
    end if;

    v_prev_returned_map := jsonb_set(
      v_prev_returned_map,
      array[v_lkey],
      to_jsonb(coalesce((v_prev_returned_map->>v_lkey)::int, 0) + v_qty),
      true
    );

    v_orig_item := v_ordered_item_map->v_lkey;
    v_pid := coalesce(v_orig_item->>'product_id', v_orig_item->>'id', v_pid);
    v_prod_code := nullif(trim(coalesce(v_orig_item->>'product_code', '')), '');
    if v_prod_code is null and v_pid is not null then
      select product_code into v_prod_code
      from public.products
      where id = v_pid::uuid and store_id = v_order.store_id;
    end if;

    v_unit_price := coalesce((v_orig_item->>'price')::numeric, 0);
    v_item_currency := coalesce(
      v_orig_item->>'currency',
      case when v_store_currency = 'UNSPECIFIED' then 'YER' else v_store_currency end
    );
    v_line_total := round(v_unit_price * v_qty, 2);
    v_return_total := v_return_total + v_line_total;

    v_verified_items := v_verified_items || jsonb_build_array(
      jsonb_build_object(
        'line_key', v_lkey,
        'product_id', v_pid,
        'product_code', v_prod_code,
        'name', coalesce(v_orig_item->>'name', 'منتج'),
        'selected_options', coalesce(v_orig_item->'selected_options', '{}'::jsonb),
        'options_label', nullif(trim(coalesce(v_orig_item->>'options_label', '')), ''),
        'price', v_unit_price,
        'currency', v_item_currency,
        'quantity', v_qty,
        'line_total', v_line_total
      )
    );

    if coalesce(p_restock, true) and v_pid is not null then
      v_restock_by_pid := jsonb_set(
        v_restock_by_pid,
        array[v_pid],
        to_jsonb(coalesce((v_restock_by_pid->>v_pid)::int, 0) + v_qty),
        true
      );
    end if;
  end loop;

  if coalesce(p_restock, true) then
    perform set_config('dukany.bypass_product_guard', 'on', true);
    perform set_config('dukany.stock_log_reason', 'order_return_restock', true);
    perform set_config('dukany.stock_log_order_id', v_order.id::text, true);
    perform set_config('dukany.stock_log_order_code', v_order_code, true);
    perform set_config('dukany.stock_log_note', coalesce(trim(p_reason), ''), true);

    for v_restock_pid in select jsonb_object_keys(v_restock_by_pid) order by 1 loop
      update public.products
      set stock = stock + (v_restock_by_pid->>v_restock_pid)::int
      where id = v_restock_pid::uuid and store_id = v_order.store_id;
    end loop;

    perform set_config('dukany.stock_log_reason', '', true);
  end if;

  insert into public.order_returns (order_id, store_id, items, total, restocked, reason)
  values (
    v_order.id,
    v_order.store_id,
    v_verified_items,
    v_return_total,
    coalesce(p_restock, true),
    nullif(trim(coalesce(p_reason, '')), '')
  )
  returning * into v_created;

  return jsonb_build_object(
    'id', v_created.id,
    'order_id', v_created.order_id,
    'items', v_created.items,
    'total', v_created.total,
    'restocked', v_created.restocked,
    'reason', v_created.reason,
    'created_at', v_created.created_at
  );
end;
$$;

grant execute on function public.create_order_return(uuid, jsonb, boolean, text) to authenticated;
