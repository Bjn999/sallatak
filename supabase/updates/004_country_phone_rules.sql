-- ============================================================================
-- Dukany Database Update #004
-- - Add per-country mobile phone validation metadata to public.countries:
--   phone_min_length, phone_max_length, phone_pattern, phone_example
-- - Enforce country phone length & prefix pattern inside place_order RPC
-- ============================================================================

alter table public.countries
  add column if not exists phone_min_length int not null default 8,
  add column if not exists phone_max_length int not null default 10,
  add column if not exists phone_pattern text,
  add column if not exists phone_example text;

-- Update each country with accurate local mobile rules (without leading 0 or dial code)
update public.countries set phone_min_length = 9,  phone_max_length = 9,  phone_pattern = '^7[01378][0-9]{7}$', phone_example = '777123456'  where code = 'YE';
update public.countries set phone_min_length = 9,  phone_max_length = 9,  phone_pattern = '^5[0-9]{8}$',        phone_example = '501234567'  where code = 'SA';
update public.countries set phone_min_length = 9,  phone_max_length = 9,  phone_pattern = '^5[0-9]{8}$',        phone_example = '501234567'  where code = 'AE';
update public.countries set phone_min_length = 8,  phone_max_length = 8,  phone_pattern = '^[4569][0-9]{7}$',   phone_example = '50123456'   where code = 'KW';
update public.countries set phone_min_length = 8,  phone_max_length = 8,  phone_pattern = '^[3567][0-9]{7}$',   phone_example = '50123456'   where code = 'QA';
update public.countries set phone_min_length = 8,  phone_max_length = 8,  phone_pattern = '^[79][0-9]{7}$',     phone_example = '91234567'   where code = 'OM';
update public.countries set phone_min_length = 8,  phone_max_length = 8,  phone_pattern = '^[36][0-9]{7}$',     phone_example = '36123456'   where code = 'BH';
update public.countries set phone_min_length = 10, phone_max_length = 10, phone_pattern = '^1[0125][0-9]{8}$',  phone_example = '1001234567' where code = 'EG';
update public.countries set phone_min_length = 9,  phone_max_length = 9,  phone_pattern = '^7[789][0-9]{7}$',   phone_example = '791234567'  where code = 'JO';
update public.countries set phone_min_length = 10, phone_max_length = 10, phone_pattern = '^7[0-9]{9}$',        phone_example = '7701234567' where code = 'IQ';

-- Update place_order RPC to validate phone against the selected country's rules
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
  v_line_total numeric(12,2);
  v_total numeric(12,2) := 0;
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

  -- Extract local part without dial code for country-specific validation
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

    select p.id, p.name, p.price, p.stock, p.is_active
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

    if v_product.stock < v_qty then
      raise exception 'الكمية المتوفرة من "%" هي % فقط.', v_product.name, v_product.stock;
    end if;

    v_line_total := v_product.price * v_qty;
    v_total := v_total + v_line_total;

    v_verified_items := v_verified_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'name', v_product.name,
        'price', v_product.price,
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
    'store_name', v_store.name,
    'store_whatsapp', v_store.whatsapp,
    'customer_phone', v_clean_phone,
    'items', v_verified_items
  );
end;
$$;

grant execute on function public.place_order(text, text, text, text, jsonb, text) to anon, authenticated;
