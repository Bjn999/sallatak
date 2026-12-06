-- ============================================================================
-- Dukany Database Update #006
-- - Add 4th store currency option: 'UNSPECIFIED' (per-product currency mode)
-- - Add currency column ('YER', 'SAR', 'USD') to public.products
-- - Update get_public_store_products and place_order to include item currency
--   and return multi-currency totals when a store uses 'UNSPECIFIED'
-- ============================================================================

-- 1. Allow 'UNSPECIFIED' in public.stores.currency
alter table public.stores drop constraint if exists stores_currency_check;
alter table public.stores
  add constraint stores_currency_check
  check (currency in ('YER', 'SAR', 'USD', 'UNSPECIFIED'));

-- 2. Add currency column to public.products
alter table public.products
  add column if not exists currency text not null default 'YER';

alter table public.products drop constraint if exists products_currency_check;
alter table public.products
  add constraint products_currency_check
  check (currency in ('YER', 'SAR', 'USD'));

-- Backfill existing products with their store's current currency (if specific)
update public.products p
set currency = s.currency
from public.stores s
where p.store_id = s.id
  and s.currency in ('YER', 'SAR', 'USD');

-- 3. Update get_public_store_products to include resolved currency
drop function if exists public.get_public_store_products(text);

create or replace function public.get_public_store_products(p_store_slug text)
returns table (
  id uuid,
  name text,
  price numeric(12,2),
  currency text,
  stock int,
  description text,
  image_url text,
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
  v_expired boolean;
begin
  select s.id, s.currency into v_store_id, v_store_currency
  from public.stores s
  where s.slug = p_store_slug;

  if v_store_id is null then
    return;
  end if;

  v_expired := public.is_store_subscription_expired(v_store_id);

  if v_expired then
    return query
    with ranked as (
      select
        p.id,
        p.name,
        p.price,
        case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end as eff_currency,
        p.stock,
        p.description,
        p.image_url,
        p.is_active,
        p.created_at,
        row_number() over (order by p.created_at asc, p.id asc) as rn
      from public.products p
      where p.store_id = v_store_id
    )
    select r.id, r.name, r.price, r.eff_currency, r.stock, r.description, r.image_url, r.created_at
    from ranked r
    where r.rn <= 50 and r.is_active = true
    order by r.created_at desc;
  else
    return query
    select
      p.id,
      p.name,
      p.price,
      case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end as eff_currency,
      p.stock,
      p.description,
      p.image_url,
      p.created_at
    from public.products p
    where p.store_id = v_store_id and p.is_active = true
    order by p.created_at desc;
  end if;
end;
$$;

grant execute on function public.get_public_store_products(text) to anon, authenticated;

-- 4. Update place_order to attach resolved item currency & compute totals_by_currency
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
  v_qty int;
  v_item_currency text;
  v_line_total numeric(12,2);
  v_total numeric(12,2) := 0;
  v_prev_curr_total numeric(12,2);
  v_totals_by_currency jsonb := '{}'::jsonb;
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

  select s.id, s.name, s.whatsapp, s.currency, coalesce(c.dial_code, '967') as dial_code
    into v_store
  from public.stores s
  left join public.countries c on c.code = s.country_code
  where s.slug = p_store_slug;

  if not found then
    raise exception 'المتجر غير موجود.';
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

    select p.id, p.name, p.price, p.currency, p.stock, p.is_active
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

    v_item_currency := case
      when v_store.currency = 'UNSPECIFIED' then coalesce(v_product.currency, 'YER')
      else v_store.currency
    end;

    v_line_total := v_product.price * v_qty;
    v_total := v_total + v_line_total;

    v_prev_curr_total := coalesce((v_totals_by_currency->>v_item_currency)::numeric, 0);
    v_totals_by_currency := jsonb_set(
      v_totals_by_currency,
      array[v_item_currency],
      to_jsonb(v_prev_curr_total + v_line_total),
      true
    );

    v_verified_items := v_verified_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'name', v_product.name,
        'price', v_product.price,
        'currency', v_item_currency,
        'quantity', v_qty,
        'line_total', v_line_total
      )
    );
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
