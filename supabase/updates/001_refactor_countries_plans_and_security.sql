-- ============================================================================
-- Dukany Database Update #001
-- - Countries table (Yemen default) & store currencies (YER, SAR, USD)
-- - Hybrid 10-char random slug for /store/[slug]
-- - New 2-tier SAR subscription model (Free: 10 products | Pro Annual: 30 SAR / 50 products + 5 SAR per 10 extra slots)
-- - Subscription expiry enforcement (lock edits/adds/deletes & hide products beyond first 50)
-- - Order state machine RPC (deduct stock on 'processing', restore on 'cancelled', final states)
-- - Security hardening (protect profiles.role, stores admin fields, secure place_order RPC)
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. Countries Table (Yemen Default)
-- ----------------------------------------------------------------------------
create table if not exists public.countries (
  code text primary key,
  name_ar text not null,
  name_en text not null,
  dial_code text not null,
  timezone text not null,
  default_currency text not null default 'YER' check (default_currency in ('YER', 'SAR', 'USD')),
  is_active boolean not null default true,
  sort_order int not null default 0
);

alter table public.countries enable row level security;

drop policy if exists "countries readable" on public.countries;
create policy "countries readable" on public.countries for select using (true);

insert into public.countries (code, name_ar, name_en, dial_code, timezone, default_currency, sort_order) values
  ('YE', 'اليمن', 'Yemen', '967', 'Asia/Aden', 'YER', 1),
  ('SA', 'السعودية', 'Saudi Arabia', '966', 'Asia/Riyadh', 'SAR', 2),
  ('AE', 'الإمارات', 'United Arab Emirates', '971', 'Asia/Dubai', 'USD', 3),
  ('KW', 'الكويت', 'Kuwait', '965', 'Asia/Kuwait', 'USD', 4),
  ('QA', 'قطر', 'Qatar', '974', 'Asia/Qatar', 'USD', 5),
  ('OM', 'عُمان', 'Oman', '968', 'Asia/Muscat', 'USD', 6),
  ('BH', 'البحرين', 'Bahrain', '973', 'Asia/Bahrain', 'USD', 7),
  ('EG', 'مصر', 'Egypt', '20', 'Africa/Cairo', 'USD', 8),
  ('JO', 'الأردن', 'Jordan', '962', 'Asia/Amman', 'USD', 9),
  ('IQ', 'العراق', 'Iraq', '964', 'Asia/Baghdad', 'USD', 10)
on conflict (code) do update set
  name_ar = excluded.name_ar,
  name_en = excluded.name_en,
  dial_code = excluded.dial_code,
  timezone = excluded.timezone,
  default_currency = excluded.default_currency,
  sort_order = excluded.sort_order;

-- ----------------------------------------------------------------------------
-- 2. Random 10-Char Store Slug Generator
-- ----------------------------------------------------------------------------
create or replace function public.generate_store_slug(p_length int default 10)
returns text
language plpgsql
as $$
declare
  chars constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  result text := '';
  i int;
  byte_val int;
begin
  for i in 1..p_length loop
    byte_val := get_byte(gen_random_bytes(1), 0);
    result := result || substr(chars, (byte_val % length(chars)) + 1, 1);
  end loop;
  return result;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Plans Table Redesign (Free 10 products | Pro Annual 30 SAR / 50 products + 5 SAR / 10 slots)
-- ----------------------------------------------------------------------------
alter table public.plans add column if not exists code text;
alter table public.plans add column if not exists billing_period text not null default 'free';
alter table public.plans add column if not exists price_sar numeric(10,2) not null default 0;
alter table public.plans add column if not exists max_products int not null default 10;
alter table public.plans add column if not exists allows_extra_slots boolean not null default false;
alter table public.plans add column if not exists extra_slot_size int not null default 10;
alter table public.plans add column if not exists extra_slot_price_sar numeric(10,2) not null default 5;

-- Ensure code uniqueness index exists
create unique index if not exists plans_code_unique_idx on public.plans(code) where code is not null;

-- Upsert the 2 new canonical plans
insert into public.plans (
  code, name, monthly_price, price_sar, billing_period, max_products,
  allows_extra_slots, extra_slot_size, extra_slot_price_sar, features, is_active, sort_order
) values (
  'free',
  'الباقة المجانية',
  0,
  0,
  'free',
  10,
  false,
  10,
  5,
  '["حتى 10 منتجات فقط","رابط متجر مباشر (/store)","استقبال الطلبات عبر واتساب","إدارة الطلبات والعملاء"]'::jsonb,
  true,
  1
)
on conflict (code) where code is not null do update set
  name = excluded.name,
  monthly_price = excluded.monthly_price,
  price_sar = excluded.price_sar,
  billing_period = excluded.billing_period,
  max_products = excluded.max_products,
  allows_extra_slots = excluded.allows_extra_slots,
  extra_slot_size = excluded.extra_slot_size,
  extra_slot_price_sar = excluded.extra_slot_price_sar,
  features = excluded.features,
  is_active = true,
  sort_order = 1;

insert into public.plans (
  code, name, monthly_price, price_sar, billing_period, max_products,
  allows_extra_slots, extra_slot_size, extra_slot_price_sar, features, is_active, sort_order
) values (
  'pro_annual',
  'الباقة المدفوعة (سنوية)',
  30,
  30,
  'yearly',
  50,
  true,
  10,
  5,
  '["حتى 50 منتجاً أساسياً","إمكانية زيادة 10 منتجات إضافية بـ 5 ر.س","رابط متجر مباشر (/store)","إدارة كاملة للمخزون والطلبات والعملاء"]'::jsonb,
  true,
  2
)
on conflict (code) where code is not null do update set
  name = excluded.name,
  monthly_price = excluded.monthly_price,
  price_sar = excluded.price_sar,
  billing_period = excluded.billing_period,
  max_products = excluded.max_products,
  allows_extra_slots = excluded.allows_extra_slots,
  extra_slot_size = excluded.extra_slot_size,
  extra_slot_price_sar = excluded.extra_slot_price_sar,
  features = excluded.features,
  is_active = true,
  sort_order = 2;

-- Migrate existing stores referencing legacy plans to the new plans
do $$
declare
  v_free_id uuid;
  v_pro_id uuid;
begin
  select id into v_free_id from public.plans where code = 'free' limit 1;
  select id into v_pro_id from public.plans where code = 'pro_annual' limit 1;

  update public.stores s
  set plan_id = case
    when p.monthly_price > 0 then v_pro_id
    else v_free_id
  end
  from public.plans p
  where s.plan_id = p.id and (p.code is null or p.code not in ('free', 'pro_annual'));

  update public.stores
  set plan_id = v_free_id
  where plan_id is null;

  -- Deactivate legacy plans (keep rows if referenced by old deposit_requests)
  update public.plans
  set is_active = false
  where code is null or code not in ('free', 'pro_annual');
end $$;

-- ----------------------------------------------------------------------------
-- 4. Stores Table Updates (Country, Currency, Extra Slots, Expiry, Slug Backfill)
-- ----------------------------------------------------------------------------
alter table public.stores add column if not exists country_code text not null default 'YE' references public.countries(code);
alter table public.stores add column if not exists currency text not null default 'YER';
alter table public.stores add column if not exists extra_product_slots int not null default 0;
alter table public.stores add column if not exists subscription_expires_at timestamptz;

alter table public.stores drop constraint if exists stores_currency_check;
alter table public.stores add constraint stores_currency_check check (currency in ('YER', 'SAR', 'USD'));

alter table public.stores drop constraint if exists stores_extra_slots_check;
alter table public.stores add constraint stores_extra_slots_check check (extra_product_slots >= 0);

-- Backfill any null or empty slugs with random 10-char codes
do $$
declare
  r record;
  candidate text;
begin
  for r in select id from public.stores where slug is null or trim(slug) = '' loop
    loop
      candidate := public.generate_store_slug(10);
      exit when not exists (select 1 from public.stores where slug = candidate);
    end loop;
    update public.stores set slug = candidate where id = r.id;
  end loop;
end $$;

alter table public.stores alter column slug set default public.generate_store_slug(10);
alter table public.stores alter column slug set not null;

-- Drop legacy subdomain flag if it was added manually
alter table public.stores drop column if exists custom_domain_enabled;

-- ----------------------------------------------------------------------------
-- 5. Products, Customers, Orders, Deposit Requests Schema Updates
-- ----------------------------------------------------------------------------
-- Support decimal prices & totals (e.g. USD cents)
alter table public.products alter column price type numeric(12,2) using price::numeric(12,2);
alter table public.orders alter column total type numeric(12,2) using total::numeric(12,2);

-- Track whether stock was deducted for an order (prevents double deduction/restoration)
alter table public.orders add column if not exists stock_deducted boolean not null default false;

-- Normalize any Arabic statuses in existing orders to canonical English statuses
update public.orders set status = 'new' where status = 'جديد';
update public.orders set status = 'processing' where status = 'قيد التجهيز';
update public.orders set status = 'completed' where status = 'مكتمل';
update public.orders set status = 'cancelled' where status = 'ملغي';

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check check (status in ('new', 'processing', 'completed', 'cancelled'));

-- Fix customers phone uniqueness to be per-store (store_id, phone) instead of global
alter table public.customers drop constraint if exists customers_phone_key;
drop index if exists public.customers_store_phone_unique_idx;
create unique index customers_store_phone_unique_idx on public.customers(store_id, phone);

-- Update deposit_requests to support both plan upgrades and extra product slots
alter table public.deposit_requests alter column plan_id drop not null;
alter table public.deposit_requests alter column amount type numeric(10,2) using amount::numeric(10,2);
alter table public.deposit_requests add column if not exists request_type text not null default 'plan_upgrade';
alter table public.deposit_requests add column if not exists requested_extra_slots int not null default 0;
alter table public.deposit_requests add column if not exists currency text not null default 'SAR';

alter table public.deposit_requests drop constraint if exists deposit_requests_type_check;
alter table public.deposit_requests add constraint deposit_requests_type_check check (request_type in ('plan_upgrade', 'extra_slots'));

alter table public.deposit_requests drop constraint if exists deposit_requests_slots_check;
alter table public.deposit_requests add constraint deposit_requests_slots_check check (requested_extra_slots >= 0);

-- ----------------------------------------------------------------------------
-- 6. Helper Functions for Subscription State & Limits
-- ----------------------------------------------------------------------------
create or replace function public.is_store_subscription_expired(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select
      s.subscription_status = 'expired'
      or (
        coalesce(p.code, 'free') <> 'free'
        and s.subscription_expires_at is not null
        and s.subscription_expires_at <= now()
      )
    from public.stores s
    left join public.plans p on p.id = s.plan_id
    where s.id = p_store_id
  ), false);
$$;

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
        when public.is_store_subscription_expired(s.id) then 50
        when coalesce(p.allows_extra_slots, false) and s.subscription_status = 'active' then
          coalesce(p.max_products, 50) + coalesce(s.extra_product_slots, 0)
        else
          coalesce(p.max_products, 10)
      end
    from public.stores s
    left join public.plans p on p.id = s.plan_id
    where s.id = p_store_id
  ), 10);
$$;

-- ----------------------------------------------------------------------------
-- 7. Security Hardening Triggers (RLS Column Protection & Business Rules)
-- ----------------------------------------------------------------------------

-- 7.1 Prevent users from escalating their own profiles.role to 'admin'
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and new.role is distinct from old.role then
    raise exception 'لا تملك صلاحية تعديل دور الحساب.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_role on public.profiles;
create trigger trg_protect_profile_role
before update on public.profiles
for each row execute procedure public.protect_profile_role();

-- 7.2 Protect admin-managed columns on stores (plan, subscription status, featured, extra slots, expiry)
create or replace function public.protect_store_admin_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_free_plan_id uuid;
  v_is_admin boolean := false;
begin
  if current_setting('dukany.bypass_product_guard', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if auth.uid() is not null then
    select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin')
      into v_is_admin;
  else
    -- Service role / SQL Editor has full administrative privileges
    v_is_admin := true;
  end if;

  if tg_op = 'INSERT' then
    if new.slug is null or trim(new.slug) = '' then
      new.slug := public.generate_store_slug(10);
    end if;

    if not v_is_admin then
      select id into v_free_plan_id from public.plans where code = 'free' limit 1;
      new.plan_id := v_free_plan_id;
      new.subscription_status := 'active';
      new.is_featured := false;
      new.extra_product_slots := 0;
      new.subscription_expires_at := null;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and not v_is_admin then
    if new.owner_id is distinct from old.owner_id
       or new.subscription_status is distinct from old.subscription_status
       or new.plan_id is distinct from old.plan_id
       or new.is_featured is distinct from old.is_featured
       or new.extra_product_slots is distinct from old.extra_product_slots
       or new.subscription_expires_at is distinct from old.subscription_expires_at then
      raise exception 'لا تملك صلاحية تعديل بيانات الاشتراك أو صلاحيات المتجر مباشرة.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_store_admin_fields on public.stores;
create trigger trg_protect_store_admin_fields
before insert or update on public.stores
for each row execute procedure public.protect_store_admin_fields();

-- 7.3 Enforce subscription expiry lockout & product count limit on products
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
begin
  if current_setting('dukany.bypass_product_guard', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if auth.uid() is not null then
    select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin')
      into v_is_admin;
  else
    v_is_admin := true;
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

drop trigger if exists trg_guard_product_mutations on public.products;
create trigger trg_guard_product_mutations
before insert or update or delete on public.products
for each row execute procedure public.guard_product_mutations();

-- 7.4 Validate deposit_requests amount & eligibility on INSERT
create or replace function public.validate_deposit_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store record;
  v_plan record;
  v_pro_plan record;
begin
  select s.*, p.code as current_plan_code, p.allows_extra_slots, p.extra_slot_size, p.extra_slot_price_sar
    into v_store
  from public.stores s
  left join public.plans p on p.id = s.plan_id
  where s.id = new.store_id;

  if not found then
    raise exception 'المتجر غير موجود.';
  end if;

  select * into v_pro_plan from public.plans where code = 'pro_annual' limit 1;

  if new.request_type = 'plan_upgrade' then
    select * into v_plan from public.plans where id = new.plan_id;
    if not found or v_plan.price_sar <= 0 then
      raise exception 'لا يمكن رفع سند إيداع لباقة مجانية.';
    end if;
    new.amount := v_plan.price_sar;
    new.requested_extra_slots := 0;
    new.currency := 'SAR';
  elsif new.request_type = 'extra_slots' then
    if coalesce(v_store.allows_extra_slots, false) = false
       or v_store.subscription_status <> 'active'
       or public.is_store_subscription_expired(v_store.id) then
      raise exception 'زيادة عدد المنتجات متاحة فقط للمشتركين في الباقة المدفوعة السارية.';
    end if;
    if new.requested_extra_slots <= 0 or (new.requested_extra_slots % coalesce(v_pro_plan.extra_slot_size, 10)) <> 0 then
      raise exception 'يجب أن تكون الزيادة من مضاعفات 10 منتجات.';
    end if;
    new.plan_id := v_store.plan_id;
    new.amount := (new.requested_extra_slots / coalesce(v_pro_plan.extra_slot_size, 10)) * coalesce(v_pro_plan.extra_slot_price_sar, 5);
    new.currency := 'SAR';
  end if;

  new.status := 'pending';
  new.reviewed_by := null;
  new.reviewed_at := null;
  return new;
end;
$$;

drop trigger if exists trg_validate_deposit_request on public.deposit_requests;
create trigger trg_validate_deposit_request
before insert on public.deposit_requests
for each row execute procedure public.validate_deposit_request();

-- ----------------------------------------------------------------------------
-- 8. Tighten RLS Policies (Remove Unsafe Public Inserts, Allow Owner Customer Mgmt)
-- ----------------------------------------------------------------------------
drop policy if exists "Anyone can insert customers" on public.customers;
drop policy if exists "Anyone can insert orders" on public.orders;
drop policy if exists "Owners can view their customers" on public.customers;
drop policy if exists "owners manage customers" on public.customers;

create policy "owners manage customers"
on public.customers
for all
using (
  exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())
)
with check (
  exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())
);

-- ----------------------------------------------------------------------------
-- 9. Public Storefront Products RPC (Hides products beyond first 50 when expired)
-- ----------------------------------------------------------------------------
create or replace function public.get_public_store_products(p_store_slug text)
returns table (
  id uuid,
  name text,
  price numeric(12,2),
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
  v_expired boolean;
begin
  select s.id into v_store_id
  from public.stores s
  where s.slug = p_store_slug;

  if v_store_id is null then
    return;
  end if;

  v_expired := public.is_store_subscription_expired(v_store_id);

  if v_expired then
    -- Only expose the first 50 products (by creation order) when subscription is expired
    return query
    with ranked as (
      select
        p.id, p.name, p.price, p.stock, p.description, p.image_url, p.is_active, p.created_at,
        row_number() over (order by p.created_at asc, p.id asc) as rn
      from public.products p
      where p.store_id = v_store_id
    )
    select r.id, r.name, r.price, r.stock, r.description, r.image_url, r.created_at
    from ranked r
    where r.rn <= 50 and r.is_active = true
    order by r.created_at desc;
  else
    return query
    select p.id, p.name, p.price, p.stock, p.description, p.image_url, p.created_at
    from public.products p
    where p.store_id = v_store_id and p.is_active = true
    order by p.created_at desc;
  end if;
end;
$$;

grant execute on function public.get_public_store_products(text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 10. Secure Order Placement RPC (Server-Calculated Total, Out-of-Stock Check, No Immediate Deduction)
-- ----------------------------------------------------------------------------
create or replace function public.place_order(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_customer_address text,
  p_items jsonb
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
  v_clean_phone := regexp_replace(trim(coalesce(p_customer_phone, '')), '\s+', '', 'g');
  v_clean_address := nullif(trim(coalesce(p_customer_address, '')), '');

  if length(v_clean_name) < 2 then
    raise exception 'يرجى إدخال اسم صحيح.';
  end if;

  if v_clean_phone !~ '^\+?\d{7,15}$' then
    raise exception 'يرجى إدخال رقم هاتف صحيح.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'السلة فارغة.';
  end if;

  select s.id, s.name, s.whatsapp, s.currency
    into v_store
  from public.stores s
  where s.slug = p_store_slug;

  if not found then
    raise exception 'المتجر غير موجود.';
  end if;

  v_expired := public.is_store_subscription_expired(v_store.id);

  -- Validate every item against DB prices and available stock (deduction happens when merchant moves order to 'processing')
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

  -- Upsert customer scoped to (store_id, phone)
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
    'items', v_verified_items
  );
end;
$$;

grant execute on function public.place_order(text, text, text, text, jsonb) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 11. Order Status Transition RPC (Atomic Stock Deduction on Processing & Restoration on Cancel)
-- ----------------------------------------------------------------------------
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
  v_item jsonb;
  v_prod_id uuid;
  v_qty int;
  v_product record;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً.';
  end if;

  if p_new_status not in ('processing', 'completed', 'cancelled') then
    raise exception 'حالة الطلب غير صالحة.';
  end if;

  -- Lock order row and verify ownership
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

  -- Prevent modifying final states
  if v_order.status = 'cancelled' then
    raise exception 'لا يمكن تغيير حالة طلب ملغي.';
  end if;

  if v_order.status = 'completed' then
    raise exception 'الطلب مكتمل ومغلق بالفعل.';
  end if;

  -- Allowed transitions:
  -- new -> processing (deducts stock)
  -- new -> cancelled (no stock change)
  -- processing -> completed (closes order)
  -- processing -> cancelled (restores stock)
  if v_order.status = 'new' and p_new_status = 'completed' then
    raise exception 'يجب تجهيز الطلب أولاً قبل إكماله.';
  end if;

  if v_order.status = 'processing' and p_new_status = 'processing' then
    return jsonb_build_object('order_id', v_order.id, 'status', v_order.status, 'stock_deducted', v_order.stock_deducted);
  end if;

  -- Case A: new -> processing => Deduct stock atomically
  if v_order.status = 'new' and p_new_status = 'processing' then
    perform set_config('dukany.bypass_product_guard', 'on', true);
    perform set_config('dukany.order_transition', 'on', true);

    for v_item in select * from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) loop
      v_prod_id := coalesce((v_item->>'product_id')::uuid, (v_item->>'id')::uuid);
      v_qty := coalesce((v_item->>'quantity')::int, 0);

      if v_prod_id is not null and v_qty > 0 then
        select id, name, stock
          into v_product
        from public.products
        where id = v_prod_id and store_id = v_order.store_id
        for update;

        if not found then
          raise exception 'أحد منتجات هذا الطلب لم يعد موجوداً في الكتالوج.';
        end if;

        if v_product.stock < v_qty then
          raise exception 'المخزون غير كافٍ للمنتج "%" (المتوفر: %، المطلوب: %).', v_product.name, v_product.stock, v_qty;
        end if;

        update public.products
        set stock = stock - v_qty
        where id = v_product.id;
      end if;
    end loop;

    update public.orders
    set status = 'processing', stock_deducted = true
    where id = v_order.id;

    return jsonb_build_object('order_id', v_order.id, 'status', 'processing', 'stock_deducted', true);
  end if;

  -- Case B: processing -> completed
  if v_order.status = 'processing' and p_new_status = 'completed' then
    perform set_config('dukany.order_transition', 'on', true);

    update public.orders
    set status = 'completed'
    where id = v_order.id;

    return jsonb_build_object('order_id', v_order.id, 'status', 'completed', 'stock_deducted', v_order.stock_deducted);
  end if;

  -- Case C: new|processing -> cancelled => Restore stock ONLY if stock was previously deducted
  if p_new_status = 'cancelled' then
    perform set_config('dukany.bypass_product_guard', 'on', true);
    perform set_config('dukany.order_transition', 'on', true);

    if v_order.stock_deducted then
      for v_item in select * from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) loop
        v_prod_id := coalesce((v_item->>'product_id')::uuid, (v_item->>'id')::uuid);
        v_qty := coalesce((v_item->>'quantity')::int, 0);

        if v_prod_id is not null and v_qty > 0 then
          update public.products
          set stock = stock + v_qty
          where id = v_prod_id and store_id = v_order.store_id;
        end if;
      end loop;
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

-- Guard against bypassing transition_order_status via direct table UPDATE on orders.status
create or replace function public.protect_order_status_updates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and current_setting('dukany.order_transition', true) is distinct from 'on' then
    if new.status is distinct from old.status or new.stock_deducted is distinct from old.stock_deducted then
      raise exception 'يرجى تحديث حالة الطلب عبر أزرار إدارة الطلبات فقط.';
    end if;
  end if;
  if old.status = 'cancelled' and new.status is distinct from old.status then
    raise exception 'لا يمكن تغيير حالة طلب ملغي.';
  end if;
  if old.status = 'completed' and new.status is distinct from old.status then
    raise exception 'لا يمكن تعديل طلب مكتمل.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_order_status on public.orders;
create trigger trg_protect_order_status
before update on public.orders
for each row execute procedure public.protect_order_status_updates();
