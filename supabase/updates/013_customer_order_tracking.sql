-- ============================================================================
-- Sallatak (سلتك) Database Update #013 (Customer Order Tracking)
-- - Add updated_at column & auto-update trigger on public.orders
-- - Add composite index on public.orders (store_id, customer_id, created_at desc)
-- - Add public.track_store_order(p_store_slug, p_order_code, p_customer_phone, p_dial_code)
--   SECURITY DEFINER RPC for customers to track order status securely without login
-- ============================================================================

-- 1. Track last status/items update timestamp on orders
alter table public.orders
  add column if not exists updated_at timestamptz;

update public.orders
set updated_at = created_at
where updated_at is null;

alter table public.orders
  alter column updated_at set default now(),
  alter column updated_at set not null;

create or replace function public.trg_fn_orders_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_orders_set_updated_at on public.orders;
create trigger trg_orders_set_updated_at
before update on public.orders
for each row execute procedure public.trg_fn_orders_set_updated_at();

-- 2. Index for fast customer order lookups per store
create index if not exists orders_store_customer_created_idx
  on public.orders (store_id, customer_id, created_at desc);

-- 3. Public RPC: Track Order by Order Code (#ABC123) + Customer Phone
create or replace function public.track_store_order(
  p_store_slug text,
  p_order_code text,
  p_customer_phone text,
  p_dial_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store record;
  v_clean_code text;
  v_effective_dial text;
  v_clean_phone text;
  v_order record;
  v_returns jsonb := '[]'::jsonb;
begin
  -- Clean & validate 6-character hex order code (accepts #ABC123, ABC123, Arabic numerals)
  v_clean_code := coalesce(p_order_code, '');
  v_clean_code := translate(v_clean_code, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  v_clean_code := upper(regexp_replace(v_clean_code, '[#\s\-]+', '', 'g'));

  if v_clean_code !~ '^[0-9A-F]{6}$' then
    raise exception 'يرجى إدخال رقم طلب صحيح مكون من 6 أحرف أو أرقام (مثال: #ABC123).';
  end if;

  -- Locate store by slug
  select
    s.id,
    s.name,
    s.whatsapp,
    s.currency,
    coalesce(c.dial_code, '967') as dial_code,
    coalesce(c.timezone, 'Asia/Aden') as timezone
    into v_store
  from public.stores s
  left join public.countries c on c.code = s.country_code
  where s.slug = trim(coalesce(p_store_slug, ''));

  if not found then
    raise exception 'المتجر غير موجود.';
  end if;

  -- Normalize phone with provided dial code or store default dial code
  v_effective_dial := coalesce(
    nullif(regexp_replace(coalesce(p_dial_code, ''), '[^0-9]', '', 'g'), ''),
    v_store.dial_code
  );
  v_clean_phone := public.normalize_phone(p_customer_phone, v_effective_dial);

  if v_clean_phone !~ '^\d{8,15}$' then
    raise exception 'يرجى إدخال رقم هاتف صحيح.';
  end if;

  -- Match order belonging to this store + customer phone + 6-char order code
  select
    o.id,
    o.total,
    o.status,
    o.items,
    o.created_at,
    o.updated_at,
    c.name as customer_name
    into v_order
  from public.customers c
  join public.orders o
    on o.customer_id = c.id
   and o.store_id = v_store.id
  where c.store_id = v_store.id
    and c.phone = v_clean_phone
    and upper(substr(replace(o.id::text, '-', ''), 1, 6)) = v_clean_code
  order by o.created_at desc
  limit 1;

  if not found then
    raise exception 'لم نجد طلباً مطابقاً. تأكد من رقم الطلب ورقم الهاتف المستخدم عند الطلب.';
  end if;

  -- Include any recorded returns for transparency
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'items', r.items,
        'total', r.total,
        'created_at', r.created_at
      )
      order by r.created_at desc
    ),
    '[]'::jsonb
  )
    into v_returns
  from public.order_returns r
  where r.order_id = v_order.id;

  return jsonb_build_object(
    'order_code', '#' || upper(substr(replace(v_order.id::text, '-', ''), 1, 6)),
    'status', v_order.status,
    'total', v_order.total,
    'currency', v_store.currency,
    'items', coalesce(v_order.items, '[]'::jsonb),
    'returns', v_returns,
    'customer_name', v_order.customer_name,
    'created_at', v_order.created_at,
    'updated_at', coalesce(v_order.updated_at, v_order.created_at),
    'store_name', v_store.name,
    'store_whatsapp', v_store.whatsapp,
    'store_timezone', v_store.timezone
  );
end;
$$;

grant execute on function public.track_store_order(text, text, text, text) to anon, authenticated;
