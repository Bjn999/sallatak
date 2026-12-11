-- ============================================================================
-- Sallatak (سلتك) — Complete Fresh-Install Database Schema (v1.0)
-- Includes all tables, indexes, RLS policies, storage bucket & policies,
-- security triggers, seed data, and all Public/Merchant/Admin RPC functions
-- consolidated cleanly up to Update #018.
--
-- Usage for a brand-new Supabase project:
--   1. Copy & run this ENTIRE file ONCE in Supabase SQL Editor.
--   2. Register your admin user account in the app, then promote it once via:
--      UPDATE public.profiles SET role = 'admin' WHERE email = 'YOUR_EMAIL@example.com';
--
-- Note: For EXISTING databases that already ran an older schema, use the
-- incremental numbered files inside supabase/updates/ instead.
-- ============================================================================

-- ============================================================================
-- 1. EXTENSIONS & ENUM TYPES
-- ============================================================================
create extension if not exists "pgcrypto";

do $$
begin
  create type public.subscription_status as enum (
    'trial', 'pending_review', 'active', 'expired', 'rejected'
  );
exception
  when duplicate_object then null;
end $$;

do $$
begin
  create type public.deposit_status as enum (
    'pending', 'approved', 'rejected'
  );
exception
  when duplicate_object then null;
end $$;

-- ============================================================================
-- 2. UTILITY FUNCTIONS (REQUIRED BY TABLE DEFAULTS & TRIGGERS)
-- ============================================================================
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
  v_raw := translate(v_raw, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  v_raw := regexp_replace(v_raw, '[^0-9]', '', 'g');
  if left(v_raw, 2) = '00' then
    v_raw := substr(v_raw, 3);
  end if;

  v_dial := regexp_replace(coalesce(p_dial_code, ''), '[^0-9]', '', 'g');

  if v_dial <> '' then
    if left(v_raw, length(v_dial)) = v_dial and length(v_raw) >= length(v_dial) + 7 then
      return v_raw;
    end if;

    v_local := ltrim(v_raw, '0');
    if left(v_local, length(v_dial)) = v_dial and length(v_local) >= length(v_dial) + 7 then
      return v_local;
    end if;

    return v_dial || v_local;
  end if;

  return v_raw;
end;
$$;

-- ============================================================================
-- 3. CORE TABLES & INDEXES
-- ============================================================================

-- 3.1 Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text,
  email text,
  role text not null default 'store_owner' check (role in ('store_owner', 'admin')),
  created_at timestamptz not null default now()
);

-- 3.2 Countries
create table if not exists public.countries (
  code text primary key,
  name_ar text not null,
  name_en text not null,
  dial_code text not null,
  timezone text not null,
  default_currency text not null default 'YER' check (default_currency in ('YER', 'SAR', 'USD')),
  phone_min_length int not null default 8,
  phone_max_length int not null default 10,
  phone_pattern text,
  phone_example text,
  is_active boolean not null default true,
  sort_order int not null default 0
);

-- 3.3 Plans
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  monthly_price integer not null default 0,
  price_sar numeric(10,2) not null default 0,
  billing_period text not null default 'free',
  max_products int not null default 10,
  allows_extra_slots boolean not null default false,
  extra_slot_size int,
  extra_slot_price_sar numeric(10,2),
  features jsonb not null default '[]',
  is_active boolean not null default true,
  sort_order int not null default 0,
  constraint plans_extra_slots_consistency_check check (
    (allows_extra_slots = false and extra_slot_size is null and extra_slot_price_sar is null)
    or
    (allows_extra_slots = true and extra_slot_size > 0 and extra_slot_price_sar > 0)
  )
);

-- 3.4 Stores
create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  slug text unique not null default public.generate_store_slug(10),
  category text not null,
  whatsapp text not null,
  description text,
  logo_url text,
  cover_url text,
  theme_color text not null default 'emerald' check (theme_color in ('emerald', 'navy', 'burgundy', 'gold', 'violet', 'slate')),
  announcement_text text,
  announcement_enabled boolean not null default false,
  working_hours text,
  city text,
  address text,
  instagram_url text,
  tiktok_url text,
  facebook_url text,
  country_code text not null default 'YE' references public.countries(code),
  currency text not null default 'YER' check (currency in ('YER', 'SAR', 'USD', 'UNSPECIFIED')),
  status text not null default 'active' check (status in ('active', 'suspended', 'inactive')),
  status_reason text,
  suspended_at timestamptz,
  is_featured boolean not null default false,
  featured_until timestamptz,
  created_at timestamptz not null default now()
);

-- 3.5 Store Subscriptions (normalized billing history)
create table if not exists public.store_subscriptions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  plan_id uuid not null references public.plans(id),
  status public.subscription_status not null default 'active',
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  is_current boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists store_subscriptions_store_id_idx
  on public.store_subscriptions (store_id);

create unique index if not exists store_subscriptions_one_current_idx
  on public.store_subscriptions (store_id)
  where is_current = true;

-- 3.6 Deposit Requests (bank/wallet transfer receipts for upgrades & extra slots)
create table if not exists public.deposit_requests (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  subscription_id uuid references public.store_subscriptions(id) on delete set null,
  plan_id uuid references public.plans(id),
  request_type text not null default 'plan_upgrade' check (request_type in ('plan_upgrade', 'extra_slots', 'store_featured')),
  requested_extra_slots int not null default 0 check (requested_extra_slots >= 0),
  featured_period text check (featured_period is null or featured_period in ('monthly', 'yearly')),
  requested_featured_days int not null default 0 check (requested_featured_days >= 0),
  amount numeric(10,2) not null,
  currency text not null default 'SAR',
  sender_name text,
  sender_phone text,
  transfer_reference text,
  receipt_path text not null,
  status public.deposit_status not null default 'pending',
  note text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3.7 Store Product Addons (one-time permanent extra product slots, frozen on expiry & restored on renewal)
create table if not exists public.store_product_addons (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  subscription_id uuid references public.store_subscriptions(id) on delete cascade,
  deposit_request_id uuid references public.deposit_requests(id) on delete set null,
  slots_added int not null check (slots_added > 0),
  price_sar numeric(10,2) not null default 0 check (price_sar >= 0),
  status text not null default 'active' check (status in ('active', 'expired', 'revoked')),
  created_at timestamptz not null default now()
);

create index if not exists store_product_addons_store_id_idx
  on public.store_product_addons (store_id);

create index if not exists store_product_addons_subscription_id_idx
  on public.store_product_addons (subscription_id);

-- 3.8 Products
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  price numeric(12,2) not null check (price >= 0),
  currency text not null default 'YER' check (currency in ('YER', 'SAR', 'USD')),
  stock integer not null default 0 check (stock >= 0),
  description text,
  image_url text,
  images text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint products_max_images_check check (coalesce(array_length(images, 1), 0) <= 5)
);

create unique index if not exists products_store_name_unique_idx
  on public.products (store_id, lower(trim(name)));

-- 3.9 Customers
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  phone text not null,
  address text,
  created_at timestamptz not null default now(),
  unique (store_id, phone)
);

-- 3.10 Orders
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  total numeric(12,2) not null,
  status text not null default 'new' check (status in ('new', 'processing', 'completed', 'cancelled')),
  items jsonb not null default '[]',
  stock_deducted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_store_customer_created_idx
  on public.orders (store_id, customer_id, created_at desc);

-- 3.11 Order Returns
create table if not exists public.order_returns (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  items jsonb not null default '[]',
  total numeric(12,2) not null default 0 check (total >= 0),
  restocked boolean not null default true,
  reason text,
  created_at timestamptz not null default now()
);

create index if not exists order_returns_order_id_idx on public.order_returns (order_id);
create index if not exists order_returns_store_id_idx on public.order_returns (store_id);

-- 3.11b Inventory Logs (IN / OUT stock movements)
create table if not exists public.inventory_logs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  movement_type text not null check (movement_type in ('in', 'out')),
  reason text not null check (
    reason in (
      'initial_stock',
      'manual_restock',
      'manual_deduct',
      'product_deleted',
      'order_sale',
      'order_cancel_restock',
      'order_edit_deduct',
      'order_edit_restock',
      'order_return_restock'
    )
  ),
  quantity int not null check (quantity > 0),
  stock_before int not null,
  stock_after int not null,
  order_id uuid references public.orders(id) on delete set null,
  order_code text,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists inventory_logs_store_created_idx
  on public.inventory_logs (store_id, created_at desc);

create index if not exists inventory_logs_store_type_created_idx
  on public.inventory_logs (store_id, movement_type, created_at desc);

create index if not exists inventory_logs_product_id_idx
  on public.inventory_logs (product_id);

-- 3.12 Contact Messages
create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  subject text,
  message text not null,
  status text not null default 'new' check (status in ('new', 'read', 'replied', 'archived')),
  created_at timestamptz not null default now()
);

create index if not exists contact_messages_created_at_idx
  on public.contact_messages (created_at desc);

-- 3.13 Admin Audit Logs
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id uuid,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_logs_created_at_idx
  on public.admin_audit_logs (created_at desc);

-- 3.14 Payment Accounts (dynamic banks & wallets)
create table if not exists public.payment_accounts (
  id uuid primary key default gen_random_uuid(),
  bank_name text not null,
  account_type text not null default 'bank' check (account_type in ('bank', 'wallet')),
  account_holder text not null,
  account_number text not null,
  currency text not null default 'SAR' check (currency in ('SAR', 'YER', 'USD', 'ANY')),
  notes text,
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists payment_accounts_sort_idx
  on public.payment_accounts (is_active desc, sort_order asc, created_at asc);

-- 3.15 Platform Settings
create table if not exists public.platform_settings (
  key text primary key,
  value jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- 4. CORE HELPER FUNCTIONS
-- ============================================================================

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    case
      when auth.uid() is null then true
      else exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
    end;
$$;

create or replace function public.is_store_subscription_expired(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select
      ss.status = 'expired'
      or (
        coalesce(p.code, 'free') <> 'free'
        and ss.ends_at is not null
        and ss.ends_at <= now()
      )
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = p_store_id
      and ss.is_current = true
    limit 1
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
        when public.is_store_subscription_expired(ss.store_id) then 50
        when coalesce(p.allows_extra_slots, false) and ss.status = 'active' then
          coalesce(p.max_products, 50) + coalesce((
            select sum(a.slots_added)
            from public.store_product_addons a
            where a.store_id = ss.store_id
              and a.status = 'active'
          ), 0)
        else
          coalesce(p.max_products, 10)
      end
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = p_store_id
      and ss.is_current = true
    limit 1
  ), 10);
$$;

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

  select c.dial_code into v_matched_dial
  from public.countries c
  where left(v_digits, length(c.dial_code)) = c.dial_code
    and length(v_digits) >= length(c.dial_code) + 7
  order by length(c.dial_code) desc
  limit 1;

  if v_matched_dial is not null then
    return v_digits;
  end if;

  select coalesce(c.dial_code, '967') into v_store_dial
  from public.stores s
  left join public.countries c on c.code = s.country_code
  where s.id = p_store_id;

  return public.normalize_phone(v_digits, coalesce(v_store_dial, '967'));
end;
$$;

-- ============================================================================
-- 5. ROW LEVEL SECURITY (RLS) & POLICIES
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.countries enable row level security;
alter table public.plans enable row level security;
alter table public.stores enable row level security;
alter table public.store_subscriptions enable row level security;
alter table public.store_product_addons enable row level security;
alter table public.products enable row level security;
alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.order_returns enable row level security;
alter table public.inventory_logs enable row level security;
alter table public.deposit_requests enable row level security;
alter table public.contact_messages enable row level security;
alter table public.admin_audit_logs enable row level security;
alter table public.payment_accounts enable row level security;
alter table public.platform_settings enable row level security;

-- Profiles
drop policy if exists "profile owner" on public.profiles;
create policy "profile owner" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "admins view all profiles" on public.profiles;
create policy "admins view all profiles" on public.profiles
  for select using (public.is_admin());

-- Countries
drop policy if exists "countries readable" on public.countries;
create policy "countries readable" on public.countries
  for select using (true);

drop policy if exists "admins manage countries" on public.countries;
create policy "admins manage countries" on public.countries
  for all using (public.is_admin()) with check (public.is_admin());

-- Plans
drop policy if exists "plans readable" on public.plans;
create policy "plans readable" on public.plans
  for select using (true);

drop policy if exists "admins manage plans" on public.plans;
create policy "admins manage plans" on public.plans
  for all using (public.is_admin()) with check (public.is_admin());

-- Stores
drop policy if exists "public reads active stores" on public.stores;
create policy "public reads active stores" on public.stores
  for select using (true);

drop policy if exists "owners manage store" on public.stores;
create policy "owners manage store" on public.stores
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "admins update all stores" on public.stores;
create policy "admins update all stores" on public.stores
  for update using (public.is_admin()) with check (public.is_admin());

-- Store Subscriptions
drop policy if exists "owners view own store subscriptions" on public.store_subscriptions;
create policy "owners view own store subscriptions" on public.store_subscriptions
  for select using (
    exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())
  );

drop policy if exists "admins manage all store subscriptions" on public.store_subscriptions;
create policy "admins manage all store subscriptions" on public.store_subscriptions
  for all using (public.is_admin()) with check (public.is_admin());

-- Store Product Addons
drop policy if exists "owners view own product addons" on public.store_product_addons;
create policy "owners view own product addons" on public.store_product_addons
  for select using (
    exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())
  );

drop policy if exists "admins manage all product addons" on public.store_product_addons;
create policy "admins manage all product addons" on public.store_product_addons
  for all using (public.is_admin()) with check (public.is_admin());

-- Products
drop policy if exists "public reads products" on public.products;
create policy "public reads products" on public.products
  for select using (true);

drop policy if exists "owners manage products" on public.products;
create policy "owners manage products" on public.products
  for all
  using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));

-- Customers
drop policy if exists "owners manage customers" on public.customers;
create policy "owners manage customers" on public.customers
  for all
  using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));

-- Orders
drop policy if exists "owners manage orders" on public.orders;
create policy "owners manage orders" on public.orders
  for all
  using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));

-- Order Returns
drop policy if exists "owners manage order returns" on public.order_returns;
create policy "owners manage order returns" on public.order_returns
  for all
  using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));

-- Deposit Requests
drop policy if exists "owners manage deposits" on public.deposit_requests;
create policy "owners manage deposits" on public.deposit_requests
  for all
  using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));

drop policy if exists "admins manage all deposit requests" on public.deposit_requests;
create policy "admins manage all deposit requests" on public.deposit_requests
  for all using (public.is_admin()) with check (public.is_admin());

-- Contact Messages
drop policy if exists "admins manage contact messages" on public.contact_messages;
create policy "admins manage contact messages" on public.contact_messages
  for all using (public.is_admin()) with check (public.is_admin());

-- Admin Audit Logs
drop policy if exists "admins view audit logs" on public.admin_audit_logs;
create policy "admins view audit logs" on public.admin_audit_logs
  for select using (public.is_admin());

-- Payment Accounts
drop policy if exists "authenticated view active payment accounts" on public.payment_accounts;
create policy "authenticated view active payment accounts" on public.payment_accounts
  for select to authenticated
  using (is_active = true or public.is_admin());

drop policy if exists "admins manage payment accounts" on public.payment_accounts;
create policy "admins manage payment accounts" on public.payment_accounts
  for all using (public.is_admin()) with check (public.is_admin());

-- Platform Settings
drop policy if exists "public read platform settings" on public.platform_settings;
create policy "public read platform settings" on public.platform_settings
  for select using (true);

drop policy if exists "admins manage platform settings" on public.platform_settings;
create policy "admins manage platform settings" on public.platform_settings
  for all using (public.is_admin()) with check (public.is_admin());

-- Inventory Logs
drop policy if exists "owners view inventory logs" on public.inventory_logs;
create policy "owners view inventory logs" on public.inventory_logs
  for select to authenticated
  using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));

drop policy if exists "admins view all inventory logs" on public.inventory_logs;
create policy "admins view all inventory logs" on public.inventory_logs
  for select to authenticated
  using (public.is_admin());

-- ============================================================================
-- 6. TRIGGERS & SECURITY GUARDS
-- ============================================================================

-- 6.1 Auto-create profile with email on auth.users signup
create or replace function public.create_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles(id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    new.email
  )
  on conflict (id) do update set
    email = excluded.email;
  return new;
end;
$$;

drop trigger if exists auth_user_profile on auth.users;
create trigger auth_user_profile
after insert on auth.users
for each row execute procedure public.create_profile();

-- 6.2 Protect profiles.role from self-escalation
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

create or replace function public.is_store_featured_active(
  p_is_featured boolean,
  p_featured_until timestamptz
)
returns boolean
language sql
stable
as $$
  select coalesce(p_is_featured, false)
     and (p_featured_until is null or p_featured_until > now());
$$;

-- 6.3 Protect admin-managed columns on stores
create or replace function public.protect_store_admin_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := false;
begin
  if auth.uid() is not null then
    select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin')
      into v_is_admin;
  else
    v_is_admin := true;
  end if;

  if tg_op = 'INSERT' then
    if new.slug is null or trim(new.slug) = '' then
      new.slug := public.generate_store_slug(10);
    end if;
    if not v_is_admin then
      new.is_featured := false;
      new.featured_until := null;
      new.status := 'active';
      new.status_reason := null;
      new.suspended_at := null;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and not v_is_admin then
    if new.owner_id is distinct from old.owner_id
       or new.is_featured is distinct from old.is_featured
       or new.featured_until is distinct from old.featured_until
       or new.status is distinct from old.status
       or new.status_reason is distinct from old.status_reason
       or new.suspended_at is distinct from old.suspended_at then
      raise exception 'لا تملك صلاحية تعديل حالة المتجر أو تمييزه أو ملكيته مباشرة.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_store_admin_fields on public.stores;
create trigger trg_protect_store_admin_fields
before insert or update on public.stores
for each row execute procedure public.protect_store_admin_fields();

-- 6.4 Auto-create free subscription on new store INSERT
create or replace function public.create_default_store_subscription()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_free_plan_id uuid;
begin
  select id into v_free_plan_id from public.plans where code = 'free' limit 1;
  if v_free_plan_id is not null then
    insert into public.store_subscriptions (
      store_id, plan_id, status, starts_at, ends_at, is_current
    ) values (
      new.id, v_free_plan_id, 'active', now(), null, true
    )
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_create_default_store_subscription on public.stores;
create trigger trg_create_default_store_subscription
after insert on public.stores
for each row execute procedure public.create_default_store_subscription();

-- 6.5 Enforce subscription expiry lockout & product quota on products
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

-- 6.5b Auto-log all IN / OUT stock movements on products
create or replace function public.trg_fn_log_product_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cfg_reason text;
  v_cfg_order_id_text text;
  v_cfg_order_id uuid;
  v_cfg_order_code text;
  v_cfg_note text;
  v_diff int;
  v_reason text;
  v_is_order_event boolean := false;
begin
  if tg_op = 'INSERT' then
    if coalesce(new.stock, 0) > 0 then
      insert into public.inventory_logs (
        store_id, product_id, product_name, movement_type, reason,
        quantity, stock_before, stock_after
      ) values (
        new.store_id, new.id, new.name, 'in', 'initial_stock',
        new.stock, 0, new.stock
      );
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if coalesce(old.stock, 0) > 0
       and exists (select 1 from public.stores s where s.id = old.store_id) then
      insert into public.inventory_logs (
        store_id, product_id, product_name, movement_type, reason,
        quantity, stock_before, stock_after
      ) values (
        old.store_id, null, old.name, 'out', 'product_deleted',
        old.stock, old.stock, 0
      );
    end if;
    return old;
  end if;

  if new.stock is not distinct from old.stock then
    return new;
  end if;

  v_diff := coalesce(new.stock, 0) - coalesce(old.stock, 0);
  v_cfg_reason := nullif(trim(coalesce(current_setting('dukany.stock_log_reason', true), '')), '');
  v_cfg_order_id_text := nullif(trim(coalesce(current_setting('dukany.stock_log_order_id', true), '')), '');
  v_cfg_order_code := nullif(trim(coalesce(current_setting('dukany.stock_log_order_code', true), '')), '');
  v_cfg_note := nullif(trim(coalesce(current_setting('dukany.stock_log_note', true), '')), '');

  if v_cfg_order_id_text is not null then
    begin
      v_cfg_order_id := v_cfg_order_id_text::uuid;
    exception when others then
      v_cfg_order_id := null;
    end;
  end if;

  if v_diff > 0 then
    if v_cfg_reason in ('order_cancel_restock', 'order_edit_restock', 'order_return_restock') then
      v_reason := v_cfg_reason;
      v_is_order_event := true;
    else
      v_reason := 'manual_restock';
    end if;

    insert into public.inventory_logs (
      store_id, product_id, product_name, movement_type, reason,
      quantity, stock_before, stock_after,
      order_id, order_code, note
    ) values (
      new.store_id, new.id, new.name, 'in', v_reason,
      v_diff, coalesce(old.stock, 0), coalesce(new.stock, 0),
      case when v_is_order_event then v_cfg_order_id else null end,
      case when v_is_order_event then v_cfg_order_code else null end,
      case when v_is_order_event then v_cfg_note else null end
    );
  elsif v_diff < 0 then
    if v_cfg_reason in ('order_sale', 'order_edit_deduct') then
      v_reason := v_cfg_reason;
      v_is_order_event := true;
    else
      v_reason := 'manual_deduct';
    end if;

    insert into public.inventory_logs (
      store_id, product_id, product_name, movement_type, reason,
      quantity, stock_before, stock_after,
      order_id, order_code, note
    ) values (
      new.store_id, new.id, new.name, 'out', v_reason,
      abs(v_diff), coalesce(old.stock, 0), coalesce(new.stock, 0),
      case when v_is_order_event then v_cfg_order_id else null end,
      case when v_is_order_event then v_cfg_order_code else null end,
      case when v_is_order_event then v_cfg_note else null end
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_log_product_stock_movement on public.products;
create trigger trg_log_product_stock_movement
after insert or update of stock or delete on public.products
for each row execute procedure public.trg_fn_log_product_stock_movement();

-- 6.6 Always normalize customers.phone on INSERT/UPDATE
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

-- 6.7 Protect orders.status from direct unvalidated updates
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

-- 6.7b Auto-update orders.updated_at on UPDATE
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

-- 6.8 Validate deposit_requests amount & eligibility on INSERT
create or replace function public.validate_deposit_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store record;
  v_sub record;
  v_plan record;
  v_pro_plan record;
  v_pricing jsonb;
  v_monthly_price numeric(10,2);
  v_monthly_days int;
  v_yearly_price numeric(10,2);
  v_yearly_days int;
  v_min_age_days int;
  v_min_completed_orders int;
  v_min_available_products int;
  v_require_profile boolean;
  v_store_age_days int;
  v_completed_orders int;
  v_available_products int;
  v_missing text[] := array[]::text[];
begin
  select id, status, created_at, logo_url, description, city, address, working_hours, whatsapp
    into v_store
  from public.stores
  where id = new.store_id
  limit 1;

  if not found then
    raise exception 'المتجر غير موجود.';
  end if;

  select ss.id as sub_id, ss.plan_id, ss.status, p.code as plan_code,
         p.allows_extra_slots, p.extra_slot_size, p.extra_slot_price_sar
    into v_sub
  from public.store_subscriptions ss
  join public.plans p on p.id = ss.plan_id
  where ss.store_id = new.store_id
    and ss.is_current = true
  limit 1;

  select * into v_pro_plan from public.plans where code = 'pro_annual' limit 1;

  if new.request_type = 'plan_upgrade' then
    select * into v_plan from public.plans where id = new.plan_id;
    if not found or v_plan.price_sar <= 0 then
      raise exception 'لا يمكن رفع سند إيداع لباقة مجانية.';
    end if;
    new.amount := v_plan.price_sar;
    new.requested_extra_slots := 0;
    new.featured_period := null;
    new.requested_featured_days := 0;
    new.currency := 'SAR';
    new.subscription_id := v_sub.sub_id;
  elsif new.request_type = 'extra_slots' then
    if v_sub.sub_id is null
       or coalesce(v_sub.allows_extra_slots, false) = false
       or v_sub.status <> 'active'
       or public.is_store_subscription_expired(new.store_id) then
      raise exception 'زيادة عدد المنتجات متاحة فقط للمشتركين في الباقة الاحترافية السارية.';
    end if;
    if new.requested_extra_slots <= 0
       or (new.requested_extra_slots % coalesce(v_pro_plan.extra_slot_size, 10)) <> 0 then
      raise exception 'يجب أن تكون الزيادة من مضاعفات % منتجات.', coalesce(v_pro_plan.extra_slot_size, 10);
    end if;
    new.plan_id := v_sub.plan_id;
    new.subscription_id := v_sub.sub_id;
    new.featured_period := null;
    new.requested_featured_days := 0;
    new.amount := (new.requested_extra_slots / coalesce(v_pro_plan.extra_slot_size, 10))
                  * coalesce(v_pro_plan.extra_slot_price_sar, 5);
    new.currency := 'SAR';
  elsif new.request_type = 'store_featured' then
    if coalesce(v_store.status, 'active') <> 'active' then
      raise exception 'لا يمكن طلب توثيق متجر غير نشط أو موقوف.';
    end if;

    if v_sub.sub_id is null
       or coalesce(v_sub.plan_code, 'free') = 'free'
       or v_sub.status <> 'active'
       or public.is_store_subscription_expired(new.store_id) then
      raise exception 'ميزة توثيق وتمييز المتجر متاحة فقط لمشتركي الباقة الاحترافية السارية.';
    end if;

    if coalesce(new.featured_period, '') not in ('monthly', 'yearly') then
      raise exception 'يرجى اختيار مدة التوثيق (شهري أو سنوي).';
    end if;

    select value into v_pricing
    from public.platform_settings
    where key = 'featured_pricing'
    limit 1;

    v_monthly_price := coalesce((v_pricing->>'monthly_price_sar')::numeric, 15);
    v_monthly_days := greatest(coalesce((v_pricing->>'monthly_days')::int, 30), 1);
    v_yearly_price := coalesce((v_pricing->>'yearly_price_sar')::numeric, 50);
    v_yearly_days := greatest(coalesce((v_pricing->>'yearly_days')::int, 365), 1);

    v_min_age_days := greatest(coalesce((v_pricing->>'min_store_age_days')::int, 30), 0);
    v_min_completed_orders := greatest(coalesce((v_pricing->>'min_completed_orders')::int, 10), 0);
    v_min_available_products := greatest(coalesce((v_pricing->>'min_available_products')::int, 5), 0);
    v_require_profile := coalesce((v_pricing->>'require_complete_profile')::boolean, true);

    if v_min_age_days > 0 then
      v_store_age_days := greatest(floor(extract(epoch from (now() - v_store.created_at)) / 86400)::int, 0);
      if v_store_age_days < v_min_age_days then
        raise exception 'يجب أن يمر % يوماً على الأقل منذ إنشاء المتجر للتأهل للتوثيق (مر % يوماً حتى الآن).', v_min_age_days, v_store_age_days;
      end if;
    end if;

    if v_min_completed_orders > 0 then
      select count(*)::int into v_completed_orders
      from public.orders
      where store_id = new.store_id
        and status = 'completed';

      if v_completed_orders < v_min_completed_orders then
        raise exception 'يجب إكمال % طلبات على الأقل للتأهل للتوثيق (لديك % طلب مكتمل حالياً).', v_min_completed_orders, v_completed_orders;
      end if;
    end if;

    if v_min_available_products > 0 then
      select count(*)::int into v_available_products
      from public.products
      where store_id = new.store_id
        and coalesce(stock, 0) > 0;

      if v_available_products < v_min_available_products then
        raise exception 'يجب توفر % منتجات متاحة في المخزون على الأقل للتأهل للتوثيق (لديك % منتج متوفر حالياً).', v_min_available_products, v_available_products;
      end if;
    end if;

    if v_require_profile then
      if nullif(trim(coalesce(v_store.logo_url, '')), '') is null then
        v_missing := array_append(v_missing, 'شعار المتجر');
      end if;
      if length(trim(coalesce(v_store.description, ''))) < 10 then
        v_missing := array_append(v_missing, 'وصف واضح للمتجر');
      end if;
      if nullif(trim(coalesce(v_store.city, '')), '') is null then
        v_missing := array_append(v_missing, 'المدينة');
      end if;
      if nullif(trim(coalesce(v_store.address, '')), '') is null then
        v_missing := array_append(v_missing, 'العنوان التفصيلي');
      end if;
      if nullif(trim(coalesce(v_store.working_hours, '')), '') is null then
        v_missing := array_append(v_missing, 'ساعات العمل');
      end if;
      if nullif(trim(coalesce(v_store.whatsapp, '')), '') is null then
        v_missing := array_append(v_missing, 'رقم التواصل');
      end if;

      if array_length(v_missing, 1) > 0 then
        raise exception 'يرجى استكمال هوية وبيانات المتجر أولاً للتأهل للتوثيق: %.', array_to_string(v_missing, '، ');
      end if;
    end if;

    if new.featured_period = 'monthly' then
      if v_monthly_price <= 0 then
        raise exception 'باقة التوثيق الشهرية غير مفعلة حالياً.';
      end if;
      new.amount := v_monthly_price;
      new.requested_featured_days := v_monthly_days;
    else
      if v_yearly_price <= 0 then
        raise exception 'باقة التوثيق السنوية غير مفعلة حالياً.';
      end if;
      new.amount := v_yearly_price;
      new.requested_featured_days := v_yearly_days;
    end if;

    new.plan_id := v_sub.plan_id;
    new.subscription_id := v_sub.sub_id;
    new.requested_extra_slots := 0;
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

-- ============================================================================
-- 7. PUBLIC & MERCHANT RPC FUNCTIONS
-- ============================================================================

-- 7.1 Public Storefront Products (blocks non-active stores & caps expired stores at 50)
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
  images text[],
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
    with ranked as (
      select
        p.id,
        p.name,
        p.price,
        case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end as eff_currency,
        p.stock,
        p.description,
        coalesce(nullif(p.images[1], ''), p.image_url) as eff_image_url,
        case
          when coalesce(array_length(p.images, 1), 0) > 0 then p.images
          when nullif(trim(coalesce(p.image_url, '')), '') is not null then array[trim(p.image_url)]
          else '{}'::text[]
        end as eff_images,
        p.is_active,
        p.created_at,
        row_number() over (order by p.created_at asc, p.id asc) as rn
      from public.products p
      where p.store_id = v_store_id
    )
    select r.id, r.name, r.price, r.eff_currency, r.stock, r.description, r.eff_image_url, r.eff_images, r.created_at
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
      coalesce(nullif(p.images[1], ''), p.image_url) as eff_image_url,
      case
        when coalesce(array_length(p.images, 1), 0) > 0 then p.images
        when nullif(trim(coalesce(p.image_url, '')), '') is not null then array[trim(p.image_url)]
        else '{}'::text[]
      end as eff_images,
      p.created_at
    from public.products p
    where p.store_id = v_store_id and p.is_active = true
    order by p.created_at desc;
  end if;
end;
$$;

grant execute on function public.get_public_store_products(text) to anon, authenticated;

-- 7.2 Secure Order Placement (blocks non-active stores, validates country phone rules, supports UNSPECIFIED currency)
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

-- 7.2b Public Customer Order Tracking (by 6-char order code + customer phone)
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
  v_clean_code := coalesce(p_order_code, '');
  v_clean_code := translate(v_clean_code, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  v_clean_code := upper(regexp_replace(v_clean_code, '[#\s\-]+', '', 'g'));

  if v_clean_code !~ '^[0-9A-F]{6}$' then
    raise exception 'يرجى إدخال رقم طلب صحيح مكون من 6 أحرف أو أرقام (مثال: #ABC123).';
  end if;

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

  v_effective_dial := coalesce(
    nullif(regexp_replace(coalesce(p_dial_code, ''), '[^0-9]', '', 'g'), ''),
    v_store.dial_code
  );
  v_clean_phone := public.normalize_phone(p_customer_phone, v_effective_dial);

  if v_clean_phone !~ '^\d{8,15}$' then
    raise exception 'يرجى إدخال رقم هاتف صحيح.';
  end if;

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

-- 7.3 Order Status Transition (atomic stock deduction on processing & restoration on cancel)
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

  if v_order.status = 'new' and p_new_status = 'processing' then
    perform set_config('dukany.bypass_product_guard', 'on', true);
    perform set_config('dukany.order_transition', 'on', true);
    perform set_config('dukany.stock_log_reason', 'order_sale', true);
    perform set_config('dukany.stock_log_order_id', v_order.id::text, true);
    perform set_config('dukany.stock_log_order_code', '#' || upper(substr(replace(v_order.id::text, '-', ''), 1, 6)), true);
    perform set_config('dukany.stock_log_note', '', true);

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
      perform set_config('dukany.stock_log_order_code', '#' || upper(substr(replace(v_order.id::text, '-', ''), 1, 6)), true);
      perform set_config('dukany.stock_log_note', '', true);

      for v_item in select * from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) loop
        v_prod_id := coalesce((v_item->>'product_id')::uuid, (v_item->>'id')::uuid);
        v_qty := coalesce((v_item->>'quantity')::int, 0);

        if v_prod_id is not null and v_qty > 0 then
          update public.products
          set stock = stock + v_qty
          where id = v_prod_id and store_id = v_order.store_id;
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

-- 7.4 Edit Order Items (supports 'new' & 'processing' with atomic delta stock)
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
  v_store_currency text;
  v_old_map jsonb := '{}'::jsonb;
  v_old_price_map jsonb := '{}'::jsonb;
  v_old_curr_map jsonb := '{}'::jsonb;
  v_new_map jsonb := '{}'::jsonb;
  v_item jsonb;
  v_pid text;
  v_qty int;
  v_old_qty int;
  v_new_qty int;
  v_delta int;
  v_product record;
  v_unit_price numeric(12,2);
  v_item_currency text;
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

  for v_item in select * from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) loop
    v_pid := coalesce(v_item->>'product_id', v_item->>'id');
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_pid is not null and v_qty > 0 then
      v_old_map := jsonb_set(
        v_old_map,
        array[v_pid],
        to_jsonb(coalesce((v_old_map->>v_pid)::int, 0) + v_qty),
        true
      );
      if v_item ? 'price' then
        v_old_price_map := jsonb_set(v_old_price_map, array[v_pid], to_jsonb((v_item->>'price')::numeric), true);
      end if;
      if v_item ? 'currency' then
        v_old_curr_map := jsonb_set(v_old_curr_map, array[v_pid], to_jsonb(v_item->>'currency'), true);
      end if;
    end if;
  end loop;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := coalesce(v_item->>'product_id', v_item->>'id');
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_pid is null or v_qty <= 0 then
      raise exception 'بيانات الأصناف أو الكميات غير صالحة.';
    end if;
    v_new_map := jsonb_set(
      v_new_map,
      array[v_pid],
      to_jsonb(coalesce((v_new_map->>v_pid)::int, 0) + v_qty),
      true
    );
  end loop;

  if v_order.status = 'processing' and v_order.stock_deducted then
    perform set_config('dukany.bypass_product_guard', 'on', true);
    perform set_config('dukany.stock_log_order_id', v_order.id::text, true);
    perform set_config('dukany.stock_log_order_code', '#' || upper(substr(replace(v_order.id::text, '-', ''), 1, 6)), true);
    perform set_config('dukany.stock_log_note', '', true);

    for v_all_pid in
      select distinct k
      from (
        select jsonb_object_keys(v_old_map) as k
        union
        select jsonb_object_keys(v_new_map) as k
      ) keys
      order by k asc
    loop
      v_old_qty := coalesce((v_old_map->>v_all_pid)::int, 0);
      v_new_qty := coalesce((v_new_map->>v_all_pid)::int, 0);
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

  for v_all_pid in select jsonb_object_keys(v_new_map) loop
    v_new_qty := (v_new_map->>v_all_pid)::int;

    select id, name, price, currency
      into v_product
    from public.products
    where id = v_all_pid::uuid and store_id = v_order.store_id;

    if not found then
      raise exception 'أحد المنتجات المحددة لم يعد موجوداً في الكتالوج.';
    end if;

    if v_old_price_map ? v_all_pid then
      v_unit_price := (v_old_price_map->>v_all_pid)::numeric;
    else
      v_unit_price := v_product.price;
    end if;

    if v_old_curr_map ? v_all_pid then
      v_item_currency := v_old_curr_map->>v_all_pid;
    else
      v_item_currency := case
        when v_store_currency = 'UNSPECIFIED' then coalesce(v_product.currency, 'YER')
        else v_store_currency
      end;
    end if;

    v_line_total := v_unit_price * v_new_qty;
    v_total := v_total + v_line_total;

    v_verified_items := v_verified_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'name', v_product.name,
        'price', v_unit_price,
        'currency', v_item_currency,
        'quantity', v_new_qty,
        'line_total', v_line_total
      )
    );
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

-- 7.5 Post-Completion Order Return (partial/full with optional restock)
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
  v_store_currency text;
  v_ordered_qty_map jsonb := '{}'::jsonb;
  v_ordered_item_map jsonb := '{}'::jsonb;
  v_prev_returned_map jsonb := '{}'::jsonb;
  v_ret_row record;
  v_item jsonb;
  v_pid text;
  v_qty int;
  v_max_returnable int;
  v_orig_item jsonb;
  v_unit_price numeric(12,2);
  v_item_currency text;
  v_line_total numeric(12,2);
  v_return_total numeric(12,2) := 0;
  v_verified_items jsonb := '[]'::jsonb;
  v_created public.order_returns%rowtype;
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

  for v_item in select * from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) loop
    v_pid := coalesce(v_item->>'product_id', v_item->>'id');
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_pid is not null and v_qty > 0 then
      v_ordered_qty_map := jsonb_set(
        v_ordered_qty_map,
        array[v_pid],
        to_jsonb(coalesce((v_ordered_qty_map->>v_pid)::int, 0) + v_qty),
        true
      );
      v_ordered_item_map := jsonb_set(v_ordered_item_map, array[v_pid], v_item, true);
    end if;
  end loop;

  for v_ret_row in select items from public.order_returns where order_id = v_order.id loop
    for v_item in select * from jsonb_array_elements(coalesce(v_ret_row.items, '[]'::jsonb)) loop
      v_pid := coalesce(v_item->>'product_id', v_item->>'id');
      v_qty := coalesce((v_item->>'quantity')::int, 0);
      if v_pid is not null and v_qty > 0 then
        v_prev_returned_map := jsonb_set(
          v_prev_returned_map,
          array[v_pid],
          to_jsonb(coalesce((v_prev_returned_map->>v_pid)::int, 0) + v_qty),
          true
        );
      end if;
    end loop;
  end loop;

  if coalesce(p_restock, true) then
    perform set_config('dukany.bypass_product_guard', 'on', true);
    perform set_config('dukany.stock_log_reason', 'order_return_restock', true);
    perform set_config('dukany.stock_log_order_id', v_order.id::text, true);
    perform set_config('dukany.stock_log_order_code', '#' || upper(substr(replace(v_order.id::text, '-', ''), 1, 6)), true);
    perform set_config('dukany.stock_log_note', coalesce(trim(p_reason), ''), true);
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := coalesce(v_item->>'product_id', v_item->>'id');
    v_qty := coalesce((v_item->>'quantity')::int, 0);

    if v_pid is null or v_qty <= 0 then
      raise exception 'كمية الإرجاع غير صالحة.';
    end if;

    if not (v_ordered_qty_map ? v_pid) then
      raise exception 'أحد الأصناف المحددة غير موجود في هذا الطلب.';
    end if;

    v_max_returnable := (v_ordered_qty_map->>v_pid)::int - coalesce((v_prev_returned_map->>v_pid)::int, 0);

    if v_qty > v_max_returnable then
      raise exception 'الكمية المطلوب إرجاعها تتجاوز الكمية المتبقية القابلة للإرجاع (%).', v_max_returnable;
    end if;

    v_prev_returned_map := jsonb_set(
      v_prev_returned_map,
      array[v_pid],
      to_jsonb(coalesce((v_prev_returned_map->>v_pid)::int, 0) + v_qty),
      true
    );

    v_orig_item := v_ordered_item_map->v_pid;
    v_unit_price := coalesce((v_orig_item->>'price')::numeric, 0);
    v_item_currency := coalesce(
      v_orig_item->>'currency',
      case when v_store_currency = 'UNSPECIFIED' then 'YER' else v_store_currency end
    );
    v_line_total := v_unit_price * v_qty;
    v_return_total := v_return_total + v_line_total;

    v_verified_items := v_verified_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_pid,
        'name', coalesce(v_orig_item->>'name', 'منتج'),
        'price', v_unit_price,
        'currency', v_item_currency,
        'quantity', v_qty,
        'line_total', v_line_total
      )
    );

    if coalesce(p_restock, true) then
      update public.products
      set stock = stock + v_qty
      where id = v_pid::uuid and store_id = v_order.store_id;
    end if;
  end loop;

  if coalesce(p_restock, true) then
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

-- 7.6 Public Contact Us Form RPC
create or replace function public.submit_contact_message(
  p_name text,
  p_email text default null,
  p_phone text default null,
  p_subject text default null,
  p_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_email text;
  v_phone text;
  v_subject text;
  v_message text;
  v_id uuid;
begin
  v_name := trim(coalesce(p_name, ''));
  v_email := nullif(trim(coalesce(p_email, '')), '');
  v_phone := nullif(trim(coalesce(p_phone, '')), '');
  v_subject := nullif(trim(coalesce(p_subject, '')), '');
  v_message := trim(coalesce(p_message, ''));

  if length(v_name) < 2 or length(v_name) > 120 then
    raise exception 'يرجى إدخال اسم صحيح.';
  end if;

  if v_email is null and v_phone is null then
    raise exception 'يرجى إدخال رقم الهاتف أو البريد الإلكتروني لنتمكن من التواصل معك.';
  end if;

  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'صيغة البريد الإلكتروني غير صحيحة.';
  end if;

  if length(v_message) < 5 or length(v_message) > 2000 then
    raise exception 'يرجى كتابة رسالتك أو ملاحظتك بشكل واضح (بين 5 و 2000 حرف).';
  end if;

  insert into public.contact_messages (name, email, phone, subject, message, status)
  values (v_name, v_email, v_phone, v_subject, v_message, 'new')
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'status', 'new');
end;
$$;

grant execute on function public.submit_contact_message(text, text, text, text, text) to anon, authenticated;

-- 7.7 Public Verified/Featured Stores (for homepage slow horizontal marquee)
drop function if exists public.get_public_featured_stores();
create or replace function public.get_public_featured_stores()
returns table (
  id uuid,
  name text,
  slug text,
  category text,
  city text,
  description text,
  logo_url text,
  theme_color text,
  cover_image_url text,
  products_count int
)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.id,
    s.name,
    s.slug,
    s.category,
    s.city,
    s.description,
    s.logo_url,
    coalesce(s.theme_color, 'emerald') as theme_color,
    coalesce(
      nullif(trim(coalesce(s.cover_url, '')), ''),
      (
        select coalesce(nullif(p.images[1], ''), p.image_url)
        from public.products p
        where p.store_id = s.id
          and p.is_active = true
          and coalesce(nullif(p.images[1], ''), p.image_url) is not null
        order by p.created_at desc
        limit 1
      )
    ) as cover_image_url,
    (
      select count(*)::int
      from public.products p
      where p.store_id = s.id
        and p.is_active = true
        and p.stock > 0
    ) as products_count
  from public.stores s
  where s.status = 'active'
    and s.slug is not null
    and public.is_store_featured_active(s.is_featured, s.featured_until)
  order by s.featured_until desc nulls first, s.created_at desc
  limit 30;
$$;

grant execute on function public.get_public_featured_stores() to anon, authenticated;

-- ============================================================================
-- 8. ADMIN RPC FUNCTIONS
-- ============================================================================

-- 8.1 Approve deposit request (with addon carryover & audit log)
create or replace function public.approve_deposit_request(
  p_deposit_id uuid,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dep record;
  v_new_sub_id uuid;
  v_cur_sub_id uuid;
  v_addon_id uuid;
  v_cur_featured_until timestamptz;
  v_new_featured_until timestamptz;
  v_days int;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  select * into v_dep
  from public.deposit_requests
  where id = p_deposit_id
  for update;

  if not found then
    raise exception 'طلب الإيداع غير موجود.';
  end if;

  if v_dep.status <> 'pending' then
    raise exception 'تمت مراجعة هذا الطلب مسبقاً.';
  end if;

  if v_dep.request_type = 'plan_upgrade' then
    update public.store_subscriptions
    set is_current = false
    where store_id = v_dep.store_id and is_current = true;

    insert into public.store_subscriptions (
      store_id, plan_id, status, starts_at, ends_at, is_current
    ) values (
      v_dep.store_id,
      v_dep.plan_id,
      'active',
      now(),
      now() + interval '1 year',
      true
    )
    returning id into v_new_sub_id;

    update public.store_product_addons
    set status = 'active'
    where store_id = v_dep.store_id and status = 'expired';

    update public.deposit_requests
    set status = 'approved',
        subscription_id = v_new_sub_id,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note)
    where id = v_dep.id;

    insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'approve_plan_upgrade',
      'deposit_request',
      v_dep.id,
      jsonb_build_object('store_id', v_dep.store_id, 'subscription_id', v_new_sub_id, 'amount', v_dep.amount, 'note', p_note)
    );

    return jsonb_build_object('status', 'approved', 'subscription_id', v_new_sub_id);

  elsif v_dep.request_type = 'extra_slots' then
    select id into v_cur_sub_id
    from public.store_subscriptions
    where store_id = v_dep.store_id and is_current = true
    limit 1;

    if v_cur_sub_id is null then
      raise exception 'لا يوجد اشتراك فعّال لهذا المتجر.';
    end if;

    insert into public.store_product_addons (
      store_id, subscription_id, deposit_request_id, slots_added, price_sar, status
    ) values (
      v_dep.store_id,
      v_cur_sub_id,
      v_dep.id,
      v_dep.requested_extra_slots,
      v_dep.amount,
      'active'
    )
    returning id into v_addon_id;

    update public.deposit_requests
    set status = 'approved',
        subscription_id = v_cur_sub_id,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note)
    where id = v_dep.id;

    insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'approve_extra_slots',
      'deposit_request',
      v_dep.id,
      jsonb_build_object('store_id', v_dep.store_id, 'addon_id', v_addon_id, 'slots_added', v_dep.requested_extra_slots, 'amount', v_dep.amount, 'note', p_note)
    );

    return jsonb_build_object('status', 'approved', 'addon_id', v_addon_id);

  elsif v_dep.request_type = 'store_featured' then
    select featured_until into v_cur_featured_until
    from public.stores
    where id = v_dep.store_id
    for update;

    if not found then
      raise exception 'المتجر غير موجود.';
    end if;

    v_days := greatest(coalesce(v_dep.requested_featured_days, 30), 1);
    v_new_featured_until := greatest(coalesce(v_cur_featured_until, now()), now()) + make_interval(days => v_days);

    update public.stores
    set is_featured = true,
        featured_until = v_new_featured_until
    where id = v_dep.store_id;

    update public.deposit_requests
    set status = 'approved',
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note)
    where id = v_dep.id;

    insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'approve_store_featured',
      'deposit_request',
      v_dep.id,
      jsonb_build_object(
        'store_id', v_dep.store_id,
        'featured_period', v_dep.featured_period,
        'days', v_days,
        'featured_until', v_new_featured_until,
        'amount', v_dep.amount,
        'note', p_note
      )
    );

    return jsonb_build_object('status', 'approved', 'featured_until', v_new_featured_until);
  end if;

  raise exception 'نوع الطلب غير معروف.';
end;
$$;

grant execute on function public.approve_deposit_request(uuid, text) to authenticated;

-- 8.2 Reject deposit request
create or replace function public.reject_deposit_request(
  p_deposit_id uuid,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dep record;
  v_clean_note text;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  v_clean_note := trim(coalesce(p_note, ''));
  if length(v_clean_note) < 3 then
    raise exception 'يرجى كتابة سبب الرفض بوضوح ليظهر لصاحب المتجر.';
  end if;

  select * into v_dep
  from public.deposit_requests
  where id = p_deposit_id
  for update;

  if not found then
    raise exception 'طلب الإيداع غير موجود.';
  end if;

  if v_dep.status <> 'pending' then
    raise exception 'تمت مراجعة هذا الطلب مسبقاً.';
  end if;

  update public.deposit_requests
  set status = 'rejected',
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      note = v_clean_note
  where id = v_dep.id;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'reject_deposit_request',
    'deposit_request',
    v_dep.id,
    jsonb_build_object('store_id', v_dep.store_id, 'note', v_clean_note)
  );

  return jsonb_build_object('status', 'rejected', 'id', v_dep.id);
end;
$$;

grant execute on function public.reject_deposit_request(uuid, text) to authenticated;

-- 8.3 Suspend / Reactivate store
create or replace function public.admin_set_store_status(
  p_store_id uuid,
  p_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  if p_status not in ('active', 'suspended', 'inactive') then
    raise exception 'حالة المتجر غير صالحة.';
  end if;

  v_reason := nullif(trim(coalesce(p_reason, '')), '');
  if p_status = 'suspended' and v_reason is null then
    raise exception 'يرجى كتابة سبب إيقاف المتجر.';
  end if;

  update public.stores
  set
    status = p_status,
    status_reason = case when p_status = 'active' then null else v_reason end,
    suspended_at = case when p_status = 'suspended' then now() else null end
  where id = p_store_id;

  if not found then
    raise exception 'المتجر غير موجود.';
  end if;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'set_store_status',
    'store',
    p_store_id,
    jsonb_build_object('status', p_status, 'reason', v_reason)
  );

  return jsonb_build_object('store_id', p_store_id, 'status', p_status);
end;
$$;

grant execute on function public.admin_set_store_status(uuid, text, text) to authenticated;

-- 8.4 Toggle store featured flag (with optional expiry date)
drop function if exists public.admin_toggle_store_featured(uuid, boolean);
drop function if exists public.admin_toggle_store_featured(uuid, boolean, timestamptz);
create or replace function public.admin_toggle_store_featured(
  p_store_id uuid,
  p_featured boolean,
  p_featured_until timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_featured boolean := coalesce(p_featured, false);
  v_until timestamptz := case when coalesce(p_featured, false) then p_featured_until else null end;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  update public.stores
  set is_featured = v_featured,
      featured_until = v_until
  where id = p_store_id;

  if not found then
    raise exception 'المتجر غير موجود.';
  end if;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'toggle_store_featured',
    'store',
    p_store_id,
    jsonb_build_object('is_featured', v_featured, 'featured_until', v_until)
  );

  return jsonb_build_object('store_id', p_store_id, 'is_featured', v_featured, 'featured_until', v_until);
end;
$$;

grant execute on function public.admin_toggle_store_featured(uuid, boolean, timestamptz) to authenticated;

-- 8.5 Admin manual subscription management
create or replace function public.admin_manage_store_subscription(
  p_store_id uuid,
  p_plan_code text,
  p_status public.subscription_status,
  p_ends_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan record;
  v_new_sub_id uuid;
  v_ends timestamptz;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  select * into v_plan from public.plans where code = p_plan_code limit 1;
  if not found then
    raise exception 'الباقة المحددة غير موجودة.';
  end if;

  if not exists (select 1 from public.stores where id = p_store_id) then
    raise exception 'المتجر غير موجود.';
  end if;

  if p_plan_code = 'free' then
    v_ends := null;
  else
    v_ends := coalesce(p_ends_at, now() + interval '1 year');
  end if;

  update public.store_subscriptions
  set is_current = false
  where store_id = p_store_id and is_current = true;

  insert into public.store_subscriptions(
    store_id, plan_id, status, starts_at, ends_at, is_current
  ) values (
    p_store_id, v_plan.id, p_status, now(), v_ends, true
  )
  returning id into v_new_sub_id;

  if p_plan_code <> 'free' and p_status = 'active' then
    update public.store_product_addons
    set status = 'active'
    where store_id = p_store_id and status = 'expired';
  end if;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'manage_store_subscription',
    'store',
    p_store_id,
    jsonb_build_object('plan_code', p_plan_code, 'status', p_status, 'ends_at', v_ends, 'subscription_id', v_new_sub_id)
  );

  return jsonb_build_object('subscription_id', v_new_sub_id, 'plan_code', p_plan_code, 'status', p_status, 'ends_at', v_ends);
end;
$$;

grant execute on function public.admin_manage_store_subscription(uuid, text, public.subscription_status, timestamptz) to authenticated;

-- 8.6 Admin grant / revoke product addons
create or replace function public.admin_grant_product_addon(
  p_store_id uuid,
  p_slots_added int,
  p_price_sar numeric default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cur_sub_id uuid;
  v_addon_id uuid;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  if coalesce(p_slots_added, 0) <= 0 then
    raise exception 'يجب أن يكون عدد المنتجات الإضافية أكبر من صفر.';
  end if;

  select id into v_cur_sub_id
  from public.store_subscriptions
  where store_id = p_store_id and is_current = true
  limit 1;

  insert into public.store_product_addons(
    store_id, subscription_id, slots_added, price_sar, status
  ) values (
    p_store_id, v_cur_sub_id, p_slots_added, greatest(coalesce(p_price_sar, 0), 0), 'active'
  )
  returning id into v_addon_id;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'grant_product_addon',
    'store',
    p_store_id,
    jsonb_build_object('addon_id', v_addon_id, 'slots_added', p_slots_added, 'price_sar', p_price_sar)
  );

  return jsonb_build_object('addon_id', v_addon_id, 'slots_added', p_slots_added);
end;
$$;

grant execute on function public.admin_grant_product_addon(uuid, int, numeric) to authenticated;

create or replace function public.admin_revoke_product_addon(
  p_addon_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store_id uuid;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  update public.store_product_addons
  set status = 'revoked'
  where id = p_addon_id
  returning store_id into v_store_id;

  if v_store_id is null then
    raise exception 'الحزمة غير موجودة.';
  end if;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'revoke_product_addon',
    'store_product_addon',
    p_addon_id,
    jsonb_build_object('store_id', v_store_id)
  );

  return jsonb_build_object('addon_id', p_addon_id, 'status', 'revoked');
end;
$$;

grant execute on function public.admin_revoke_product_addon(uuid) to authenticated;

-- 8.7 Admin overview stats
create or replace function public.get_admin_dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_total_stores int;
  v_active_stores int;
  v_suspended_stores int;
  v_paid_stores int;
  v_expired_stores int;
  v_pending_deposits int;
  v_new_messages int;
  v_approved_revenue_sar numeric(12,2);
  v_total_products int;
  v_total_orders int;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  select count(*) into v_total_stores from public.stores;
  select count(*) into v_active_stores from public.stores where status = 'active';
  select count(*) into v_suspended_stores from public.stores where status = 'suspended';

  select count(*) into v_paid_stores
  from public.store_subscriptions ss
  join public.plans p on p.id = ss.plan_id
  where ss.is_current = true
    and p.code <> 'free'
    and ss.status = 'active'
    and (ss.ends_at is null or ss.ends_at > now());

  select count(*) into v_expired_stores
  from public.stores s
  where public.is_store_subscription_expired(s.id);

  select count(*) into v_pending_deposits from public.deposit_requests where status = 'pending';
  select count(*) into v_new_messages from public.contact_messages where status = 'new';
  select coalesce(sum(amount), 0) into v_approved_revenue_sar from public.deposit_requests where status = 'approved';
  select count(*) into v_total_products from public.products;
  select count(*) into v_total_orders from public.orders;

  return jsonb_build_object(
    'total_stores', v_total_stores,
    'active_stores', v_active_stores,
    'suspended_stores', v_suspended_stores,
    'paid_stores', v_paid_stores,
    'expired_stores', v_expired_stores,
    'pending_deposits', v_pending_deposits,
    'new_messages', v_new_messages,
    'approved_revenue_sar', v_approved_revenue_sar,
    'total_products', v_total_products,
    'total_orders', v_total_orders
  );
end;
$$;

grant execute on function public.get_admin_dashboard_stats() to authenticated;

-- 8.8 Admin stores list
drop function if exists public.get_admin_stores_list();
create or replace function public.get_admin_stores_list()
returns table (
  id uuid,
  name text,
  slug text,
  category text,
  whatsapp text,
  currency text,
  status text,
  status_reason text,
  is_featured boolean,
  featured_until timestamptz,
  is_featured_active boolean,
  created_at timestamptz,
  owner_id uuid,
  owner_name text,
  owner_email text,
  plan_code text,
  plan_name text,
  subscription_status text,
  subscription_ends_at timestamptz,
  is_expired boolean,
  effective_limit int,
  active_addon_slots int,
  products_count int,
  orders_count int,
  customers_count int
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  return query
  select
    s.id,
    s.name,
    s.slug,
    s.category,
    s.whatsapp,
    s.currency,
    s.status,
    s.status_reason,
    s.is_featured,
    s.featured_until,
    public.is_store_featured_active(s.is_featured, s.featured_until) as is_featured_active,
    s.created_at,
    s.owner_id,
    coalesce(pr.full_name, '') as owner_name,
    coalesce(pr.email, '') as owner_email,
    coalesce(pl.code, 'free') as plan_code,
    coalesce(pl.name, 'الباقة المجانية') as plan_name,
    coalesce(ss.status::text, 'active') as subscription_status,
    ss.ends_at as subscription_ends_at,
    public.is_store_subscription_expired(s.id) as is_expired,
    public.get_store_effective_product_limit(s.id) as effective_limit,
    coalesce((
      select sum(a.slots_added)::int
      from public.store_product_addons a
      where a.store_id = s.id and a.status = 'active'
    ), 0) as active_addon_slots,
    (select count(*)::int from public.products p where p.store_id = s.id) as products_count,
    (select count(*)::int from public.orders o where o.store_id = s.id) as orders_count,
    (select count(*)::int from public.customers c where c.store_id = s.id) as customers_count
  from public.stores s
  left join public.profiles pr on pr.id = s.owner_id
  left join public.store_subscriptions ss on ss.store_id = s.id and ss.is_current = true
  left join public.plans pl on pl.id = ss.plan_id
  order by s.created_at desc;
end;
$$;

grant execute on function public.get_admin_stores_list() to authenticated;

-- 8.9 Admin audit logger helper
create or replace function public.log_admin_action(
  p_action text,
  p_target_type text,
  p_target_id uuid default null,
  p_details jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  insert into public.admin_audit_logs (admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    trim(coalesce(p_action, 'unknown')),
    trim(coalesce(p_target_type, 'system')),
    p_target_id,
    coalesce(p_details, '{}'::jsonb)
  )
  returning id into v_id;

  return v_id;
end;
$$;

grant execute on function public.log_admin_action(text, text, uuid, jsonb) to authenticated;

-- 8.10 Admin subscriptions report
create or replace function public.get_admin_subscriptions_report()
returns table (
  subscription_id uuid,
  store_id uuid,
  store_name text,
  store_slug text,
  store_status text,
  store_whatsapp text,
  owner_name text,
  owner_email text,
  plan_code text,
  plan_name text,
  plan_price_sar numeric(10,2),
  subscription_status text,
  starts_at timestamptz,
  ends_at timestamptz,
  is_expired boolean,
  days_remaining int,
  active_addon_slots int,
  effective_limit int,
  products_count int
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  return query
  select
    ss.id as subscription_id,
    s.id as store_id,
    s.name as store_name,
    s.slug as store_slug,
    s.status as store_status,
    s.whatsapp as store_whatsapp,
    coalesce(pr.full_name, '') as owner_name,
    coalesce(pr.email, '') as owner_email,
    coalesce(pl.code, 'free') as plan_code,
    coalesce(pl.name, 'الباقة المجانية') as plan_name,
    coalesce(pl.price_sar, 0)::numeric(10,2) as plan_price_sar,
    coalesce(ss.status::text, 'active') as subscription_status,
    ss.starts_at,
    ss.ends_at,
    public.is_store_subscription_expired(s.id) as is_expired,
    case
      when ss.ends_at is null then null
      else ceil(extract(epoch from (ss.ends_at - now())) / 86400.0)::int
    end as days_remaining,
    coalesce((
      select sum(a.slots_added)::int
      from public.store_product_addons a
      where a.store_id = s.id and a.status = 'active'
    ), 0) as active_addon_slots,
    public.get_store_effective_product_limit(s.id) as effective_limit,
    (select count(*)::int from public.products p where p.store_id = s.id) as products_count
  from public.stores s
  left join public.profiles pr on pr.id = s.owner_id
  left join public.store_subscriptions ss on ss.store_id = s.id and ss.is_current = true
  left join public.plans pl on pl.id = ss.plan_id
  order by
    case
      when public.is_store_subscription_expired(s.id) then 0
      when ss.ends_at is not null and ss.ends_at <= now() + interval '14 days' then 1
      when coalesce(pl.code, 'free') <> 'free' then 2
      else 3
    end asc,
    ss.ends_at asc nulls last,
    s.created_at desc;
end;
$$;

grant execute on function public.get_admin_subscriptions_report() to authenticated;

-- 8.11 Admin audit logs viewer
create or replace function public.get_admin_audit_logs(p_limit int default 150)
returns table (
  id uuid,
  admin_id uuid,
  admin_name text,
  admin_email text,
  action text,
  target_type text,
  target_id uuid,
  details jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  return query
  select
    l.id,
    l.admin_id,
    coalesce(p.full_name, 'مدير النظام') as admin_name,
    coalesce(p.email, '') as admin_email,
    l.action,
    l.target_type,
    l.target_id,
    l.details,
    l.created_at
  from public.admin_audit_logs l
  left join public.profiles p on p.id = l.admin_id
  order by l.created_at desc
  limit greatest(1, least(coalesce(p_limit, 150), 500));
end;
$$;

grant execute on function public.get_admin_audit_logs(int) to authenticated;

-- ============================================================================
-- 9. STORAGE BUCKET & POLICIES (PRIVATE BANK RECEIPTS)
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'bank-receipts',
  'bank-receipts',
  false,
  1048576,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update set
  file_size_limit = 1048576,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

drop policy if exists "receipt owners upload to own folder" on storage.objects;
create policy "receipt owners upload to own folder"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'bank-receipts'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "receipt owners view own files" on storage.objects;
create policy "receipt owners view own files"
on storage.objects for select to authenticated
using (
  bucket_id = 'bank-receipts'
  and (
    (storage.foldername(name))[1] = (select auth.uid()::text)
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  )
);

drop policy if exists "receipt owners remove own files" on storage.objects;
create policy "receipt owners remove own files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'bank-receipts'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  1048576,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 1048576,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

drop policy if exists "public read product images" on storage.objects;
create policy "public read product images"
on storage.objects for select
using (bucket_id = 'product-images');

drop policy if exists "merchants upload own product images" on storage.objects;
create policy "merchants upload own product images"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'product-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "merchants update own product images" on storage.objects;
create policy "merchants update own product images"
on storage.objects for update to authenticated
using (
  bucket_id = 'product-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
)
with check (
  bucket_id = 'product-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "merchants delete own product images" on storage.objects;
create policy "merchants delete own product images"
on storage.objects for delete to authenticated
using (
  bucket_id = 'product-images'
  and (
    (storage.foldername(name))[1] = (select auth.uid()::text)
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  )
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'store-assets',
  'store-assets',
  true,
  1048576,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 1048576,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "public read store assets" on storage.objects;
create policy "public read store assets"
on storage.objects for select
using (bucket_id = 'store-assets');

drop policy if exists "merchants upload own store assets" on storage.objects;
create policy "merchants upload own store assets"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'store-assets'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "merchants update own store assets" on storage.objects;
create policy "merchants update own store assets"
on storage.objects for update to authenticated
using (
  bucket_id = 'store-assets'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
)
with check (
  bucket_id = 'store-assets'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "merchants delete own store assets" on storage.objects;
create policy "merchants delete own store assets"
on storage.objects for delete to authenticated
using (
  bucket_id = 'store-assets'
  and (
    (storage.foldername(name))[1] = (select auth.uid()::text)
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  )
);

-- ============================================================================
-- 10. INITIAL SEED DATA (COUNTRIES, PLANS, PAYMENT ACCOUNT, PLATFORM SETTINGS)
-- ============================================================================

-- 10.1 Countries with mobile validation rules
insert into public.countries (
  code, name_ar, name_en, dial_code, timezone, default_currency,
  phone_min_length, phone_max_length, phone_pattern, phone_example, is_active, sort_order
) values
  ('YE', 'اليمن',     'Yemen',                '967', 'Asia/Aden',    'YER', 9,  9,  '^7[01378][0-9]{7}$', '777123456',  true, 1),
  ('SA', 'السعودية',  'Saudi Arabia',         '966', 'Asia/Riyadh',  'SAR', 9,  9,  '^5[0-9]{8}$',        '501234567',  true, 2),
  ('AE', 'الإمارات',  'United Arab Emirates', '971', 'Asia/Dubai',   'USD', 9,  9,  '^5[0-9]{8}$',        '501234567',  true, 3),
  ('KW', 'الكويت',    'Kuwait',               '965', 'Asia/Kuwait',  'USD', 8,  8,  '^[4569][0-9]{7}$',   '50123456',   true, 4),
  ('QA', 'قطر',       'Qatar',                '974', 'Asia/Qatar',   'USD', 8,  8,  '^[3567][0-9]{7}$',   '50123456',   true, 5),
  ('OM', 'عُمان',     'Oman',                 '968', 'Asia/Muscat',  'USD', 8,  8,  '^[79][0-9]{7}$',     '91234567',   true, 6),
  ('BH', 'البحرين',   'Bahrain',              '973', 'Asia/Bahrain', 'USD', 8,  8,  '^[36][0-9]{7}$',     '36123456',   true, 7),
  ('EG', 'مصر',       'Egypt',                '20',  'Africa/Cairo', 'USD', 10, 10, '^1[0125][0-9]{8}$',  '1001234567', true, 8),
  ('JO', 'الأردن',    'Jordan',               '962', 'Asia/Amman',   'USD', 9,  9,  '^7[789][0-9]{7}$',   '791234567',  true, 9),
  ('IQ', 'العراق',    'Iraq',                 '964', 'Asia/Baghdad', 'USD', 10, 10, '^7[0-9]{9}$',        '7701234567', true, 10)
on conflict (code) do update set
  name_ar = excluded.name_ar,
  name_en = excluded.name_en,
  dial_code = excluded.dial_code,
  timezone = excluded.timezone,
  default_currency = excluded.default_currency,
  phone_min_length = excluded.phone_min_length,
  phone_max_length = excluded.phone_max_length,
  phone_pattern = excluded.phone_pattern,
  phone_example = excluded.phone_example,
  sort_order = excluded.sort_order;

-- 10.2 Canonical Plans (Free: 10 products | Pro Annual: 100 SAR/yr, 50 products + 5 SAR per +10 slots)
insert into public.plans (
  code, name, monthly_price, price_sar, billing_period, max_products,
  allows_extra_slots, extra_slot_size, extra_slot_price_sar, features, is_active, sort_order
) values
  (
    'free',
    'الباقة المجانية',
    0,
    0,
    'free',
    10,
    false,
    null,
    null,
    '["حتى 10 منتجات فقط","رابط متجر مباشر (/store)","استقبال الطلبات عبر واتساب","إدارة الطلبات والعملاء"]'::jsonb,
    true,
    1
  ),
  (
    'pro_annual',
    'الباقة الاحترافية (سنوية)',
    100,
    100,
    'yearly',
    50,
    true,
    10,
    5,
    '["حتى 50 منتجاً أساسياً","إمكانية زيادة 10 منتجات إضافية بـ 5 ر.س (شراء لمرة واحدة)","رابط متجر مباشر","إدارة كاملة للمخزون والطلبات والمرتجعات والعملاء"]'::jsonb,
    true,
    2
  )
on conflict (code) do update set
  name = excluded.name,
  monthly_price = excluded.monthly_price,
  price_sar = excluded.price_sar,
  billing_period = excluded.billing_period,
  max_products = excluded.max_products,
  allows_extra_slots = excluded.allows_extra_slots,
  extra_slot_size = excluded.extra_slot_size,
  extra_slot_price_sar = excluded.extra_slot_price_sar,
  features = excluded.features,
  is_active = excluded.is_active,
  sort_order = excluded.sort_order;

-- 10.3 Default Payment Account (editable from /admin/settings)
insert into public.payment_accounts (
  bank_name, account_type, account_holder, account_number, currency, notes, is_active, sort_order
)
select
  'بنك اليمن الدولي',
  'bank',
  'منصة سلتك',
  '123456789',
  'SAR',
  'الإيداع والتحويل بالريال السعودي فقط',
  true,
  1
where not exists (select 1 from public.payment_accounts);

-- 10.4 Default Platform Settings (editable from /admin/settings)
insert into public.platform_settings (key, value)
values
  (
    'general',
    jsonb_build_object(
      'support_whatsapp', '',
      'support_email', '',
      'deposit_instructions', 'يرجى التحويل إلى أحد الحسابات المعتمدة ثم رفع صورة واضحة لسند الإيداع ليتم التفعيل.'
    )
  ),
  (
    'featured_pricing',
    jsonb_build_object(
      'monthly_price_sar', 15,
      'monthly_days', 30,
      'yearly_price_sar', 50,
      'yearly_days', 365,
      'min_store_age_days', 30,
      'min_completed_orders', 10,
      'min_available_products', 5,
      'require_complete_profile', true
    )
  ),
  (
    'unified_transfer',
    jsonb_build_object(
      'enabled', true,
      'title', 'حوالة عبر الشبكة الموحدة (أي بنك أو صرافة)',
      'recipient_name', 'علي أحمد علي باجحنون',
      'city', 'المكلا',
      'phone', '733182782',
      'note', 'التحويل بالريال السعودي فقط'
    )
  )
on conflict (key) do nothing;

-- ============================================================================
-- 11. REALTIME PUBLICATION (Live Merchant Order Alerts)
-- ============================================================================

do $$
begin
  if exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;
end $$;
