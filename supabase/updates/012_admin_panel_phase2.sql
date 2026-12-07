-- ============================================================================
-- Sallatak (سلتك) Database Update #012 (Admin Panel — Phase 2)
-- - Create public.payment_accounts for dynamic bank & mobile-wallet deposit accounts
-- - Create public.platform_settings for general platform settings
-- - Add public.log_admin_action() helper RPC for auditing admin changes
-- - Add public.get_admin_subscriptions_report() RPC for subscription tracking & renewal reminders
-- - Add public.get_admin_audit_logs(p_limit) RPC for audit log viewer
-- ============================================================================

-- 1. Dynamic payment accounts (banks & wallets)
create table if not exists public.payment_accounts (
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

create index if not exists payment_accounts_sort_idx
  on public.payment_accounts (is_active desc, sort_order asc, created_at asc);

alter table public.payment_accounts enable row level security;

drop policy if exists "authenticated view active payment accounts" on public.payment_accounts;
create policy "authenticated view active payment accounts"
on public.payment_accounts
for select
to authenticated
using (is_active = true or public.is_admin());

drop policy if exists "admins manage payment accounts" on public.payment_accounts;
create policy "admins manage payment accounts"
on public.payment_accounts
for all
using (public.is_admin())
with check (public.is_admin());

-- Seed one default payment account if table is empty
insert into public.payment_accounts (
  bank_name, account_type, account_holder, account_number, currency, notes, is_active, sort_order
)
select
  'بنك اليمن الدولي',
  'bank',
  'منصة سلتك',
  '123456789',
  'SAR',
  'يمكن الإيداع بالريال السعودي أو ما يعادله بالعملة المحلية',
  true,
  1
where not exists (select 1 from public.payment_accounts);

-- 2. Platform general settings (key/value jsonb)
create table if not exists public.platform_settings (
  key text primary key,
  value jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

alter table public.platform_settings enable row level security;

drop policy if exists "public read platform settings" on public.platform_settings;
create policy "public read platform settings"
on public.platform_settings
for select
using (true);

drop policy if exists "admins manage platform settings" on public.platform_settings;
create policy "admins manage platform settings"
on public.platform_settings
for all
using (public.is_admin())
with check (public.is_admin());

insert into public.platform_settings (key, value)
values (
  'general',
  jsonb_build_object(
    'support_whatsapp', '',
    'support_email', '',
    'deposit_instructions', 'يرجى التحويل إلى أحد الحسابات المعتمدة ثم رفع صورة واضحة لسند الإيداع ليتم التفعيل.'
  )
)
on conflict (key) do nothing;

-- 3. Admin audit logger helper RPC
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

-- 4. Admin Subscriptions Report RPC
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

-- 5. Admin Audit Logs Viewer RPC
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
