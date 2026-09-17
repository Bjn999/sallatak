-- Run this once in Supabase SQL Editor. Never expose a secret/service-role key to the browser.
create extension if not exists "pgcrypto";
create type public.subscription_status as enum ('trial', 'pending_review', 'active', 'expired', 'rejected');
create type public.deposit_status as enum ('pending', 'approved', 'rejected');
create table public.profiles (id uuid primary key references auth.users on delete cascade, full_name text, role text not null default 'store_owner' check (role in ('store_owner','admin')), created_at timestamptz not null default now());
create table public.plans (id uuid primary key default gen_random_uuid(), name text not null, monthly_price integer not null, features jsonb not null default '[]', is_active boolean not null default true, sort_order int not null default 0);
create table public.stores (id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.profiles(id) on delete cascade, name text not null, slug text unique not null, category text not null, whatsapp text not null, description text, is_featured boolean not null default false, subscription_status public.subscription_status not null default 'trial', plan_id uuid references public.plans, created_at timestamptz not null default now());
create table public.products (id uuid primary key default gen_random_uuid(), store_id uuid not null references public.stores(id) on delete cascade, name text not null, price integer not null check(price >= 0), stock integer not null default 0, description text, image_url text, is_active boolean not null default true, created_at timestamptz not null default now());
create table public.customers (id uuid primary key default gen_random_uuid(), store_id uuid references public.stores(id) on delete cascade, name text not null, phone text unique not null, address text, created_at timestamptz not null default now());
create table public.orders (id uuid primary key default gen_random_uuid(), store_id uuid not null references public.stores(id) on delete cascade, customer_id uuid references public.customers(id) on delete set null, total integer not null, status text not null default 'new', items jsonb not null default '[]', created_at timestamptz not null default now());
create table public.deposit_requests (id uuid primary key default gen_random_uuid(), store_id uuid not null references public.stores(id) on delete cascade, plan_id uuid not null references public.plans, amount integer not null, receipt_path text not null, status public.deposit_status not null default 'pending', reviewed_by uuid references public.profiles, reviewed_at timestamptz, note text, created_at timestamptz not null default now());
alter table public.profiles enable row level security; alter table public.stores enable row level security; alter table public.products enable row level security; alter table public.customers enable row level security; alter table public.orders enable row level security; alter table public.plans enable row level security; alter table public.deposit_requests enable row level security;
-- 
create policy "public reads active stores" on public.stores for select using (true); 
create policy "public reads products" on public.products for select using (true); 
create policy "plans readable" on public.plans for select using (true); 
create policy "owners manage store" on public.stores for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "owners manage products" on public.products for all using (exists(select 1 from public.stores s where s.id=store_id and s.owner_id=auth.uid())) with check (exists(select 1 from public.stores s where s.id=store_id and s.owner_id=auth.uid()));
create policy "owners manage orders" on public.orders for all using (exists(select 1 from public.stores s where s.id=store_id and s.owner_id=auth.uid())) with check (exists(select 1 from public.stores s where s.id=store_id and s.owner_id=auth.uid()));
create policy "owners manage deposits" on public.deposit_requests for all using (exists(select 1 from public.stores s where s.id=store_id and s.owner_id=auth.uid())) with check (exists(select 1 from public.stores s where s.id=store_id and s.owner_id=auth.uid()));
create policy "profile owner" on public.profiles for all using (auth.uid()=id) with check (auth.uid()=id);
create or replace function public.create_profile() returns trigger language plpgsql security definer set search_path = public as $$ begin insert into public.profiles(id, full_name) values(new.id, coalesce(new.raw_user_meta_data->>'full_name','')); return new; end; $$;
create trigger auth_user_profile after insert on auth.users for each row execute procedure public.create_profile();

insert into public.plans(name,monthly_price,features,sort_order) values ('الأساسية',0,'["حتى 20 منتجاً","رابط متجر","طلبات عبر واتساب"]',1),('النمو',49,'["منتجات غير محدودة","تقارير المبيعات","دعم أسرع"]',2),('الأعمال',99,'["كل مزايا النمو","أكثر من مستخدم لاحقاً","أولوية الدعم"]',3);

-- Create this as a PRIVATE bucket in Storage before applying the policies below.
insert into storage.buckets (id, name, public)
values ('bank-receipts', 'bank-receipts', false)
on conflict (id) do nothing;

-- Each uploaded receipt uses the path: {authenticated-user-id}/{timestamp}-{filename}.
-- Users can create and view only files inside their own folder. Administrators can view all receipts.
create policy "receipt owners upload to own folder"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'bank-receipts'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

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
using (
  bucket_id = 'bank-receipts'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

-- السماح لأي زائر (عميل) بإضافة بياناته في جدول العملاء
CREATE POLICY "Anyone can insert customers" 
ON public.customers FOR INSERT 
WITH CHECK (true);

-- السماح للزوار (العملاء) بإنشاء طلبات جديدة في جدول orders
CREATE POLICY "Anyone can insert orders" 
ON public.orders FOR INSERT 
WITH CHECK (true);

-- السماح للتاجر فقط بمشاهدة وإدارة عملائه
CREATE POLICY "Owners can view their customers" 
ON public.customers FOR SELECT 
USING (
  EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.owner_id = auth.uid())
);

