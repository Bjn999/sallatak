-- ============================================================================
-- Dukany Database Update #003
-- - Normalize phone numbers internationally using country dial codes
-- - Merge any pre-existing duplicate customers per store without losing orders
-- - Trigger to normalize customer phones on every INSERT/UPDATE
-- - Update place_order RPC to accept p_dial_code and normalize customer phone
-- ============================================================================

-- 1. Helper: convert Arabic-Indic / Persian numerals to ASCII and normalize with dial code
create or replace function public.normalize_phone(
  p_phone text,
  p_dial_code text default null
)
returns text
language plpgsql
immutable
as $$
declare
  v_raw text;
  v_dial text;
  v_local text;
begin
  v_raw := coalesce(p_phone, '');
  -- Convert Arabic-Indic (٠-٩) and Persian (۰-۹) digits to ASCII
  v_raw := translate(v_raw, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  -- Keep digits only
  v_raw := regexp_replace(v_raw, '[^0-9]', '', 'g');
  -- Strip international 00 prefix
  if left(v_raw, 2) = '00' then
    v_raw := substr(v_raw, 3);
  end if;

  v_dial := regexp_replace(coalesce(p_dial_code, ''), '[^0-9]', '', 'g');

  if v_dial <> '' then
    -- Already starts with this dial code and has a reasonable local part (>= 7 digits)
    if left(v_raw, length(v_dial)) = v_dial and length(v_raw) >= length(v_dial) + 7 then
      return v_raw;
    end if;

    v_local := ltrim(v_raw, '0');
    -- Handle case like 00967... or 0967...
    if left(v_local, length(v_dial)) = v_dial and length(v_local) >= length(v_dial) + 7 then
      return v_local;
    end if;

    return v_dial || v_local;
  end if;

  return v_raw;
end;
$$;

-- 2. Helper: normalize a customer phone using either a matching known country dial code or store default dial code
create or replace function public.normalize_customer_phone_for_store(
  p_store_id uuid,
  p_phone text
)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_digits text;
  v_store_dial text;
  v_matched_dial text;
begin
  v_digits := public.normalize_phone(p_phone, null);

  if v_digits = '' then
    return v_digits;
  end if;

  -- Check if already starts with any known country dial code (longest match first) + at least 7 local digits
  select c.dial_code into v_matched_dial
  from public.countries c
  where left(v_digits, length(c.dial_code)) = c.dial_code
    and length(v_digits) >= length(c.dial_code) + 7
  order by length(c.dial_code) desc
  limit 1;

  if v_matched_dial is not null then
    return v_digits;
  end if;

  -- Otherwise fall back to the store's country dial code (default 967)
  select coalesce(c.dial_code, '967') into v_store_dial
  from public.stores s
  left join public.countries c on c.code = s.country_code
  where s.id = p_store_id;

  return public.normalize_phone(v_digits, coalesce(v_store_dial, '967'));
end;
$$;

-- 3. Safely merge any existing duplicate customers (same store_id + normalized phone)
do $$
declare
  grp record;
  dup record;
  v_best_address text;
begin
  -- Find groups of customers in the same store that normalize to the same phone
  for grp in
    with normalized as (
      select
        id,
        store_id,
        address,
        created_at,
        public.normalize_customer_phone_for_store(store_id, phone) as norm_phone
      from public.customers
    )
    select
      store_id,
      norm_phone,
      (array_agg(id order by created_at asc, id asc))[1] as keep_id,
      count(*) as cnt
    from normalized
    where norm_phone <> ''
    group by store_id, norm_phone
    having count(*) > 1
  loop
    -- Preserve any non-empty address from duplicates if canonical row has none
    select address into v_best_address
    from public.customers
    where store_id = grp.store_id
      and public.normalize_customer_phone_for_store(store_id, phone) = grp.norm_phone
      and nullif(trim(address), '') is not null
    order by created_at desc
    limit 1;

    -- Repoint orders from duplicate customer records to keep_id and remove duplicates
    for dup in
      select id
      from public.customers
      where store_id = grp.store_id
        and public.normalize_customer_phone_for_store(store_id, phone) = grp.norm_phone
        and id <> grp.keep_id
    loop
      update public.orders
      set customer_id = grp.keep_id
      where customer_id = dup.id;

      delete from public.customers
      where id = dup.id;
    end loop;

    update public.customers
    set
      phone = grp.norm_phone,
      address = coalesce(nullif(trim(address), ''), v_best_address)
    where id = grp.keep_id;
  end loop;

  -- Normalize all remaining customer phone records
  update public.customers
  set phone = public.normalize_customer_phone_for_store(store_id, phone)
  where phone is distinct from public.normalize_customer_phone_for_store(store_id, phone);
end $$;

-- 4. Trigger: always normalize customers.phone on INSERT or UPDATE
create or replace function public.trg_fn_normalize_customer_phone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.phone := public.normalize_customer_phone_for_store(new.store_id, new.phone);
  return new;
end;
$$;

drop trigger if exists trg_normalize_customer_phone on public.customers;
create trigger trg_normalize_customer_phone
before insert or update of phone on public.customers
for each row execute procedure public.trg_fn_normalize_customer_phone();

-- 5. Update place_order RPC to accept optional p_dial_code and normalize phone cleanly
drop function if exists public.place_order(text, text, text, text, jsonb);
drop function if exists public.place_order(text, text, text, text, jsonb, text);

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
  v_customer_id uuid;
  v_order_id uuid;
  v_clean_name text;
  v_clean_phone text;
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

  v_effective_dial := coalesce(nullif(regexp_replace(coalesce(p_dial_code, ''), '[^0-9]', '', 'g'), ''), v_store.dial_code);
  v_clean_phone := public.normalize_phone(p_customer_phone, v_effective_dial);

  if v_clean_phone !~ '^\d{9,15}$' then
    raise exception 'يرجى إدخال رقم هاتف صحيح.';
  end if;

  v_expired := public.is_store_subscription_expired(v_store.id);

  -- Validate every item against DB prices and available stock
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

  -- Upsert customer scoped to (store_id, normalized_phone) -> zero duplicates!
  insert into public.customers (store_id, name, phone, address)
  values (v_store.id, v_clean_name, v_clean_phone, v_clean_address)
  on conflict (store_id, phone) do update set
    name = excluded.name,
    address = coalesce(excluded.address, public.customers.address)
  returning id into v_customer_id;

  -- Create order with status = 'new' and stock_deducted = false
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
