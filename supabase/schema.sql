-- ============================================================================
-- Dukany Full Reference Schema (Up to Update #001)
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
  extra_slot_size int not null default 10,
  extra_slot_price_sar numeric(10,2) not null default 5,
  features jsonb not null default '[]',
  is_active boolean not null default true,
  sort_order int not null default 0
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
  currency text not null default 'YER' check (currency in ('YER', 'SAR', 'USD')),
  is_featured boolean not null default false,
  subscription_status public.subscription_status not null default 'active',
  plan_id uuid references public.plans(id),
  extra_product_slots int not null default 0 check (extra_product_slots >= 0),
  subscription_expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  price numeric(12,2) not null check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  description text,
  image_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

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

create table public.deposit_requests (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  plan_id uuid references public.plans(id),
  request_type text not null default 'plan_upgrade' check (request_type in ('plan_upgrade', 'extra_slots')),
  requested_extra_slots int not null default 0 check (requested_extra_slots >= 0),
  amount numeric(10,2) not null,
  currency text not null default 'SAR',
  receipt_path text not null,
  status public.deposit_status not null default 'pending',
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  note text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.countries enable row level security;
alter table public.plans enable row level security;
alter table public.stores enable row level security;
alter table public.products enable row level security;
alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.deposit_requests enable row level security;

-- Public read policies
create policy "countries readable" on public.countries for select using (true);
create policy "plans readable" on public.plans for select using (true);
create policy "public reads active stores" on public.stores for select using (true);
create policy "public reads products" on public.products for select using (true);

-- Owner management policies
create policy "profile owner" on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "owners manage store" on public.stores for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "owners manage products" on public.products for all using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())) with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));
create policy "owners manage customers" on public.customers for all using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())) with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));
create policy "owners manage orders" on public.orders for all using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())) with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));
create policy "owners manage deposits" on public.deposit_requests for all using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())) with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));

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

-- Note: After creating tables on a fresh install, also run supabase/updates/001_refactor_countries_plans_and_security.sql
-- to install all seed data (countries, plans), security triggers, and RPC functions (get_public_store_products, place_order, transition_order_status).
