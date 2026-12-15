-- ============================================================================
-- Sallatak (سلتك) Database Update #034: Per-Store 24-Hour Repeat Order Control
-- - Adds `allow_repeat_orders_24h` boolean column on `public.stores`
--   (default `true` so existing behavior allows repeat orders unless the
--   merchant chooses to restrict customers to 1 active order per rolling 24h).
-- - Adds `client_device_id` on `public.orders` so repeat orders from the same
--   phone/browser are blocked within 24 hours even if the customer types a
--   different phone number or name.
-- - Updates `public.place_order` to enforce rolling 24-hour check (independent
--   of any country timezone) on BOTH normalized phone AND `client_device_id`
--   when `allow_repeat_orders_24h = false`, excluding cancelled orders, and
--   returning the existing order code so the storefront directs the customer
--   to contact the store via WhatsApp to add items.
-- ============================================================================

alter table public.stores
  add column if not exists allow_repeat_orders_24h boolean not null default true;

alter table public.orders
  add column if not exists client_device_id text;

create index if not exists orders_store_customer_created_idx
  on public.orders (store_id, customer_id, created_at desc);

create index if not exists orders_store_device_created_idx
  on public.orders (store_id, client_device_id, created_at desc)
  where client_device_id is not null;

-- إزالة التوقيع القديم ذي 6 معاملات لمنع التداخل عند الاستدعاء عبر PostgREST
drop function if exists public.place_order(text, text, text, text, jsonb, text);

create or replace function public.place_order(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_customer_address text,
  p_items jsonb,
  p_dial_code text default null,
  p_device_id text default null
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
  v_recent_order_id uuid;
  v_recent_order_code text;
  v_clean_name text;
  v_clean_phone text;
  v_local_phone text;
  v_clean_address text;
  v_clean_device_id text;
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
  v_paid_expired boolean;
  v_is_pro boolean;
  v_limit int;
  v_product_rank int;
begin
  v_clean_name := trim(coalesce(p_customer_name, ''));
  v_clean_address := nullif(trim(coalesce(p_customer_address, '')), '');
  v_clean_device_id := nullif(left(regexp_replace(coalesce(p_device_id, ''), '[^a-zA-Z0-9_-]', '', 'g'), 80), '');

  if length(v_clean_name) < 2 then
    raise exception 'يرجى إدخال اسم صحيح.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'السلة فارغة.';
  end if;

  select s.id,
         s.name,
         s.whatsapp,
         s.currency,
         s.status,
         coalesce(s.allow_repeat_orders_24h, true) as allow_repeat_orders_24h,
         coalesce(c.dial_code, '967') as dial_code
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

  -- قيد منع تكرار الطلب خلال 24 ساعة متواصلة (برقم الهاتف أو بصمة الجهاز/المتصفح)
  if not v_store.allow_repeat_orders_24h then
    select o.id
      into v_recent_order_id
    from public.orders o
    left join public.customers c on c.id = o.customer_id
    where o.store_id = v_store.id
      and o.status <> 'cancelled'
      and o.created_at >= now() - interval '24 hours'
      and (
        c.phone = v_clean_phone
        or (v_clean_device_id is not null and o.client_device_id = v_clean_device_id)
      )
    order by o.created_at desc
    limit 1;

    if v_recent_order_id is not null then
      v_recent_order_code := '#' || upper(substr(replace(v_recent_order_id::text, '-', ''), 1, 6));
      raise exception 'لديك طلب قائم بالفعل خلال آخر 24 ساعة برقم % لدى هذا المتجر. إذا أردت إضافة منتجات أخرى أو تعديل طلبك، تواصل مع المتجر مباشرة عبر واتساب.',
        v_recent_order_code;
    end if;
  end if;

  v_paid_expired := public.is_store_subscription_expired(v_store.id);
  v_is_pro := public.is_store_pro_active(v_store.id);
  v_limit := public.get_store_effective_product_limit(v_store.id);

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

    if v_paid_expired then
      select rn into v_product_rank from (
        select id, row_number() over (order by created_at asc, id asc) as rn
        from public.products
        where store_id = v_store.id
      ) ranked where id = v_product.id;

      if coalesce(v_product_rank, 999999) > v_limit then
        raise exception 'المنتج "%" غير متاح حالياً.', v_product.name;
      end if;
    elsif not v_is_pro then
      select rn into v_product_rank from (
        select id, row_number() over (order by created_at asc, id asc) as rn
        from public.products
        where store_id = v_store.id
          and is_active = true
      ) ranked where id = v_product.id;

      if coalesce(v_product_rank, 999999) > v_limit then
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

  insert into public.orders (store_id, customer_id, total, status, items, stock_deducted, client_device_id)
  values (v_store.id, v_customer_id, v_total, 'new', v_verified_items, false, v_clean_device_id)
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

grant execute on function public.place_order(text, text, text, text, jsonb, text, text) to anon, authenticated;
