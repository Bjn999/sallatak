-- ============================================================================
-- Sallatak (سلتك) Database Update #027: Unified Notifications Center + PWA Push
-- 1. `public.notifications` table (In-App Bell Notification Center for Merchants
--    & Admins) with RLS and Supabase Realtime enabled out of the box.
-- 2. Automatic DB triggers creating real-time notifications for:
--    - Merchant: New order (`new_order`) -> /dashboard/orders
--    - Merchant: Deposit approved/rejected (`deposit_approved`, `deposit_rejected`)
--      -> /dashboard/settings?tab=subscription
--    - Admin: New deposit request (`new_deposit`) -> /admin/deposits
--    - Admin: New contact message (`new_contact_message`) -> /admin/messages
-- 3. `public.push_subscriptions` + deduplication columns for optional background
--    PWA Web Push notifications (when device/browser is closed).
-- ============================================================================

-- ============================================================================
-- 1. UNIFIED IN-APP NOTIFICATIONS TABLE
-- ============================================================================
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (
    type in (
      'new_order',
      'deposit_approved',
      'deposit_rejected',
      'new_deposit',
      'new_contact_message'
    )
  ),
  title text not null,
  body text not null,
  url text not null default '/dashboard',
  is_read boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

create index if not exists notifications_user_unread_idx
  on public.notifications (user_id, is_read, created_at desc);

alter table public.notifications enable row level security;

drop policy if exists "users read own notifications" on public.notifications;
create policy "users read own notifications"
on public.notifications
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "users update own notifications" on public.notifications;
create policy "users update own notifications"
on public.notifications
for update
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "users delete own notifications" on public.notifications;
create policy "users delete own notifications"
on public.notifications
for delete
to authenticated
using (user_id = auth.uid());

-- Enable Supabase Realtime for `public.notifications`
do $$
begin
  if exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- ============================================================================
-- 2. AUTOMATIC NOTIFICATION TRIGGERS (MERCHANT & ADMIN)
-- ============================================================================

-- 2.1 New Order -> Notify Store Owner
create or replace function public.trg_fn_notify_new_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store record;
  v_customer_name text;
  v_order_code text;
  v_curr_symbol text;
  v_total_text text;
begin
  select s.owner_id, s.currency
    into v_store
  from public.stores s
  where s.id = new.store_id;

  if not found or v_store.owner_id is null then
    return new;
  end if;

  select c.name
    into v_customer_name
  from public.customers c
  where c.id = new.customer_id;

  v_order_code := '#' || upper(substr(replace(new.id::text, '-', ''), 1, 6));
  v_curr_symbol := case coalesce(v_store.currency, 'YER')
    when 'SAR' then 'ر.س'
    when 'USD' then '$'
    when 'UNSPECIFIED' then ''
    else 'ر.ي'
  end;

  if v_curr_symbol = '' then
    v_total_text := rtrim(to_char(coalesce(new.total, 0), 'FM999,999,999,990.99'), '.');
  else
    v_total_text := rtrim(to_char(coalesce(new.total, 0), 'FM999,999,999,990.99'), '.') || ' ' || v_curr_symbol;
  end if;

  insert into public.notifications (user_id, type, title, body, url, metadata)
  values (
    v_store.owner_id,
    'new_order',
    'طلب جديد ' || v_order_code,
    'من ' || coalesce(nullif(trim(v_customer_name), ''), 'عميل جديد') || ' · الإجمالي: ' || v_total_text,
    '/dashboard/orders',
    jsonb_build_object('order_id', new.id, 'order_code', v_order_code)
  );

  return new;
end;
$$;

drop trigger if exists trg_notify_new_order on public.orders;
create trigger trg_notify_new_order
after insert on public.orders
for each row execute procedure public.trg_fn_notify_new_order();

-- 2.2 New Deposit Request -> Notify All Admins
create or replace function public.trg_fn_notify_new_deposit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store_name text;
  v_type_label text;
  v_admin record;
begin
  select s.name into v_store_name
  from public.stores s
  where s.id = new.store_id;

  v_type_label := case new.request_type
    when 'store_featured' then
      case when new.featured_period = 'yearly' then 'توثيق متجر (سنوي)' else 'توثيق متجر (شهري)' end
    when 'extra_slots' then
      'زيادة +' || coalesce(new.requested_extra_slots, 10)::text || ' منتج'
    else
      'ترقية للباقة الاحترافية'
  end;

  for v_admin in
    select id from public.profiles where role = 'admin'
  loop
    insert into public.notifications (user_id, type, title, body, url, metadata)
    values (
      v_admin.id,
      'new_deposit',
      'سند إيداع جديد للمراجعة',
      'متجر "' || coalesce(v_store_name, 'متجر') || '" · ' || v_type_label || ' (' || rtrim(to_char(coalesce(new.amount, 0), 'FM999,999,999,990.99'), '.') || ' ر.س)',
      '/admin/deposits',
      jsonb_build_object('deposit_id', new.id, 'store_id', new.store_id)
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_notify_new_deposit on public.deposit_requests;
create trigger trg_notify_new_deposit
after insert on public.deposit_requests
for each row execute procedure public.trg_fn_notify_new_deposit();

-- 2.3 Deposit Approved / Rejected -> Notify Store Owner
create or replace function public.trg_fn_notify_deposit_reviewed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid;
  v_title text;
  v_body text;
  v_type text;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  if new.status not in ('approved', 'rejected') then
    return new;
  end if;

  select s.owner_id into v_owner_id
  from public.stores s
  where s.id = new.store_id;

  if v_owner_id is null then
    return new;
  end if;

  if new.status = 'approved' then
    v_type := 'deposit_approved';
    v_title := 'تمت الموافقة على طلبك!';
    v_body := case new.request_type
      when 'store_featured' then 'تم توثيق متجرك وظهوره في المتاجر الموثّقة بنجاح.'
      when 'extra_slots' then 'تمت إضافة +' || coalesce(new.requested_extra_slots, 10)::text || ' منتج إلى حصة متجرك.'
      else 'تم تفعيل الباقة الاحترافية لمتجرك وفتح جميع المزايا.'
    end;
  else
    v_type := 'deposit_rejected';
    v_title := 'تم رفض سند الإيداع';
    v_body := case
      when nullif(trim(coalesce(new.note, '')), '') is not null then 'السبب: ' || trim(new.note)
      else 'راجع تفاصيل الرفض من إعدادات الاشتراك.'
    end;
  end if;

  insert into public.notifications (user_id, type, title, body, url, metadata)
  values (
    v_owner_id,
    v_type,
    v_title,
    v_body,
    '/dashboard/settings?tab=subscription',
    jsonb_build_object('deposit_id', new.id, 'status', new.status)
  );

  return new;
end;
$$;

drop trigger if exists trg_notify_deposit_reviewed on public.deposit_requests;
create trigger trg_notify_deposit_reviewed
after update of status on public.deposit_requests
for each row execute procedure public.trg_fn_notify_deposit_reviewed();

-- 2.4 New Contact Message -> Notify All Admins
create or replace function public.trg_fn_notify_new_contact_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin record;
begin
  for v_admin in
    select id from public.profiles where role = 'admin'
  loop
    insert into public.notifications (user_id, type, title, body, url, metadata)
    values (
      v_admin.id,
      'new_contact_message',
      'رسالة تواصل جديدة',
      'من ' || coalesce(nullif(trim(new.name), ''), 'زائر') ||
        case when nullif(trim(coalesce(new.subject, '')), '') is not null then ' · ' || trim(new.subject) else '' end,
      '/admin/messages',
      jsonb_build_object('message_id', new.id)
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_notify_new_contact_message on public.contact_messages;
create trigger trg_notify_new_contact_message
after insert on public.contact_messages
for each row execute procedure public.trg_fn_notify_new_contact_message();

-- ============================================================================
-- 3. OPTIONAL BACKGROUND PWA WEB PUSH SUBSCRIPTIONS
-- ============================================================================
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'store_owner' check (role in ('store_owner', 'admin')),
  store_id uuid references public.stores(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id);

create index if not exists push_subscriptions_store_id_idx
  on public.push_subscriptions (store_id);

create index if not exists push_subscriptions_role_idx
  on public.push_subscriptions (role);

alter table public.push_subscriptions enable row level security;

drop policy if exists "users manage own push subscriptions" on public.push_subscriptions;
create policy "users manage own push subscriptions"
on public.push_subscriptions
for all
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

-- Deduplication columns for server push dispatch
alter table public.orders
  add column if not exists push_notified_at timestamptz;

alter table public.deposit_requests
  add column if not exists push_notified_at timestamptz,
  add column if not exists review_push_notified_at timestamptz;

alter table public.contact_messages
  add column if not exists push_notified_at timestamptz;
