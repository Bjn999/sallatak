-- ============================================================================
-- Sallatak (سلتك) Full Reference Schema
-- For fresh installations run this file once in Supabase SQL Editor.
-- For existing databases, run incremental files inside supabase/updates/ in order.
-- ============================================================================

create extension if not exists "pgcrypto";

create type public.subscription_status as enum ('trial', 'pending_review', 'active', 'expired', 'rejected');
create type public.deposit_status as enum ('pending', 'approved', 'rejected');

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

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text,
  email text,
  role text not null default 'store_owner' check (role in ('store_owner', 'admin')),
  created_at timestamptz not null default now()
);

create table public.countries (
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

create table public.plans (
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
  check (
    (allows_extra_slots = false and extra_slot_size is null and extra_slot_price_sar is null)
    or
    (allows_extra_slots = true and extra_slot_size > 0 and extra_slot_price_sar > 0)
  )
);

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  slug text unique not null default public.generate_store_slug(10),
  category text not null,
  whatsapp text not null,
  description text,
  country_code text not null default 'YE' references public.countries(code),
  currency text not null default 'YER' check (currency in ('YER', 'SAR', 'USD', 'UNSPECIFIED')),
  status text not null default 'active' check (status in ('active', 'suspended', 'inactive')),
  status_reason text,
  suspended_at timestamptz,
  is_featured boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.store_subscriptions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  plan_id uuid not null references public.plans(id),
  status public.subscription_status not null default 'active',
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  is_current boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index store_subscriptions_one_current_idx
  on public.store_subscriptions (store_id)
  where is_current = true;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  price numeric(12,2) not null check (price >= 0),
  currency text not null default 'YER' check (currency in ('YER', 'SAR', 'USD')),
  stock integer not null default 0 check (stock >= 0),
  description text,
  image_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index products_store_name_unique_idx
  on public.products (store_id, lower(trim(name)));

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  phone text not null,
  address text,
  created_at timestamptz not null default now(),
  unique (store_id, phone)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  total numeric(12,2) not null,
  status text not null default 'new' check (status in ('new', 'processing', 'completed', 'cancelled')),
  items jsonb not null default '[]',
  stock_deducted boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.order_returns (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  items jsonb not null default '[]',
  total numeric(12,2) not null default 0 check (total >= 0),
  restocked boolean not null default true,
  reason text,
  created_at timestamptz not null default now()
);

create table public.deposit_requests (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  subscription_id uuid references public.store_subscriptions(id) on delete set null,
  plan_id uuid references public.plans(id),
  request_type text not null default 'plan_upgrade' check (request_type in ('plan_upgrade', 'extra_slots')),
  requested_extra_slots int not null default 0 check (requested_extra_slots >= 0),
  amount numeric(10,2) not null,
  currency text not null default 'SAR',
  sender_name text,
  sender_phone text,
  receipt_path text not null,
  status public.deposit_status not null default 'pending',
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  note text,
  created_at timestamptz not null default now()
);

create table public.store_product_addons (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  subscription_id uuid references public.store_subscriptions(id) on delete set null,
  deposit_request_id uuid references public.deposit_requests(id) on delete set null,
  slots_added int not null check (slots_added > 0),
  price_sar numeric(10,2) not null default 0 check (price_sar >= 0),
  status text not null default 'active' check (status in ('active', 'expired', 'revoked')),
  created_at timestamptz not null default now()
);

create table public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  subject text,
  message text not null,
  status text not null default 'new' check (status in ('new', 'read', 'replied', 'archived')),
  created_at timestamptz not null default now()
);

create table public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id uuid,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table public.payment_accounts (
  id uuid primary key default gen_random_uuid(),
  bank_name text not null,
  account_type text not null default 'bank' check (account_type in ('bank', 'wallet')),
  account_holder text not null,
  account_number text not null,
  currency text not null default 'SAR' check (currency in ('SAR', 'YER', 'USD')),
  notes text,
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.platform_settings (
  key text primary key,
  value jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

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
alter table public.deposit_requests enable row level security;
alter table public.contact_messages enable row level security;
alter table public.admin_audit_logs enable row level security;
alter table public.payment_accounts enable row level security;
alter table public.platform_settings enable row level security;

-- Public read policies
create policy "countries readable" on public.countries for select using (true);
create policy "plans readable" on public.plans for select using (true);
create policy "public reads active stores" on public.stores for select using (true);
create policy "public reads products" on public.products for select using (true);

-- Owner management policies
create policy "profile owner" on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "owners manage store" on public.stores for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "owners view own store subscriptions" on public.store_subscriptions for select using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));
create policy "admins manage all store subscriptions" on public.store_subscriptions for all using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')) with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));
create policy "owners view own product addons" on public.store_product_addons for select using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));
create policy "admins manage all product addons" on public.store_product_addons for all using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')) with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));
create policy "owners manage products" on public.products for all using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())) with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));
create policy "owners manage customers" on public.customers for all using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())) with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));
create policy "owners manage orders" on public.orders for all using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())) with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));
create policy "owners manage order returns" on public.order_returns for all using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())) with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));
create policy "owners manage deposits" on public.deposit_requests for all using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())) with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));
create policy "admins manage contact messages" on public.contact_messages for all using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')) with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

-- Auth user profile auto-creation
create or replace function public.create_profile()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''));
  return new;
end;
$$;

create trigger auth_user_profile
after insert on auth.users
for each row execute procedure public.create_profile();

-- Storage bucket & policies for bank receipts
insert into storage.buckets (id, name, public)
values ('bank-receipts', 'bank-receipts', false)
on conflict (id) do nothing;

create policy "receipt owners upload to own folder"
on storage.objects for insert to authenticated
with check (bucket_id = 'bank-receipts' and (storage.foldername(name))[1] = (select auth.uid()::text));

create policy "receipt owners view own files"
on storage.objects for select to authenticated
using (
  bucket_id = 'bank-receipts'
  and (
    (storage.foldername(name))[1] = (select auth.uid()::text)
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  )
);

create policy "receipt owners remove own files"
on storage.objects for delete to authenticated
using (bucket_id = 'bank-receipts' and (storage.foldername(name))[1] = (select auth.uid()::text));

-- Note: After creating tables on a fresh install, run all numbered SQL files inside supabase/updates/ in order
-- (001_..., 002_..., etc.) to install seed data, indexes, security triggers, and RPC functions.
