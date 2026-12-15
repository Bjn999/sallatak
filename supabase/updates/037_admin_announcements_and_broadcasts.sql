-- ============================================================================
-- Sallatak (سلتك) Database Update #037:
-- Platform Merchant Announcements (Scheduled Dashboard Banners)
-- + Admin Custom Targeted Notifications & Campaigns History
-- ============================================================================

-- ============================================================================
-- 1. PLATFORM ANNOUNCEMENTS (Lightweight Scheduled Bars for Merchants)
-- ============================================================================
create table if not exists public.platform_announcements (
  id uuid primary key default gen_random_uuid(),
  title text,
  message text not null,
  style text not null default 'offer' check (style in ('offer', 'feature', 'info', 'warning')),
  cta_label text,
  cta_url text,
  target_type text not null default 'all' check (target_type in ('all', 'segment', 'stores')),
  target_plan_codes text[] not null default '{}'::text[],
  target_country_codes text[] not null default '{}'::text[],
  target_store_ids uuid[] not null default '{}'::uuid[],
  starts_at timestamptz,
  ends_at timestamptz,
  show_countdown boolean not null default false,
  is_active boolean not null default true,
  is_dismissible boolean not null default true,
  priority int not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_announcements_schedule_check check (
    starts_at is null or ends_at is null or ends_at > starts_at
  )
);

create index if not exists platform_announcements_active_priority_idx
  on public.platform_announcements (is_active desc, priority desc, created_at desc);

alter table public.platform_announcements enable row level security;

drop policy if exists "admins manage platform announcements" on public.platform_announcements;
create policy "admins manage platform announcements"
on public.platform_announcements
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- ============================================================================
-- 2. PER-MERCHANT PERMANENT DISMISSALS (Synced across Web & Android App)
-- ============================================================================
create table if not exists public.platform_announcement_dismissals (
  announcement_id uuid not null references public.platform_announcements(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  dismissed_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

create index if not exists platform_announcement_dismissals_user_idx
  on public.platform_announcement_dismissals (user_id, dismissed_at desc);

alter table public.platform_announcement_dismissals enable row level security;

drop policy if exists "users read own announcement dismissals" on public.platform_announcement_dismissals;
create policy "users read own announcement dismissals"
on public.platform_announcement_dismissals
for select
to authenticated
using (user_id = auth.uid() or public.is_admin());

drop policy if exists "users insert own announcement dismissals" on public.platform_announcement_dismissals;
create policy "users insert own announcement dismissals"
on public.platform_announcement_dismissals
for insert
to authenticated
with check (user_id = auth.uid());

drop policy if exists "admins delete announcement dismissals" on public.platform_announcement_dismissals;
create policy "admins delete announcement dismissals"
on public.platform_announcement_dismissals
for delete
to authenticated
using (public.is_admin());

-- ============================================================================
-- 3. ADMIN NOTIFICATION CAMPAIGNS HISTORY & EXTEND PUBLIC.NOTIFICATIONS
-- ============================================================================
create table if not exists public.admin_notification_campaigns (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles(id) on delete set null,
  category text not null default 'admin_announcement' check (
    category in ('admin_announcement', 'admin_offer', 'admin_alert')
  ),
  title text not null,
  body text not null,
  url text,
  target_type text not null default 'all' check (target_type in ('all', 'segment', 'stores')),
  target_summary text not null default '',
  target_filters jsonb not null default '{}'::jsonb,
  recipient_count int not null default 0,
  push_requested boolean not null default false,
  push_sent_count int not null default 0,
  push_failed_count int not null default 0,
  push_dispatched_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists admin_notification_campaigns_created_idx
  on public.admin_notification_campaigns (created_at desc);

alter table public.admin_notification_campaigns enable row level security;

drop policy if exists "admins manage notification campaigns" on public.admin_notification_campaigns;
create policy "admins manage notification campaigns"
on public.admin_notification_campaigns
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- Expand notifications.type check constraint to support custom admin notifications
do $$
declare
  v_conname text;
begin
  select c.conname into v_conname
  from pg_constraint c
  join pg_class t on t.oid = c.conrelid
  join pg_namespace n on n.oid = t.relnamespace
  where n.nspname = 'public'
    and t.relname = 'notifications'
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%type%'
  limit 1;

  if v_conname is not null then
    execute format('alter table public.notifications drop constraint %I', v_conname);
  end if;
end $$;

alter table public.notifications
  add constraint notifications_type_check check (
    type in (
      'new_order',
      'deposit_approved',
      'deposit_rejected',
      'new_deposit',
      'new_contact_message',
      'new_store',
      'store_featured_granted',
      'store_featured_revoked',
      'addon_granted',
      'addon_revoked',
      'subscription_updated',
      'admin_announcement',
      'admin_offer',
      'admin_alert'
    )
  );

alter table public.notifications
  add column if not exists campaign_id uuid references public.admin_notification_campaigns(id) on delete set null;

create index if not exists notifications_campaign_read_idx
  on public.notifications (campaign_id, is_read)
  where campaign_id is not null;

-- ============================================================================
-- 4. MERCHANT RPCs: GET ACTIVE ANNOUNCEMENT & PERMANENT DISMISSAL
-- ============================================================================
create or replace function public.get_merchant_active_announcement()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_store record;
  v_plan_code text := 'free';
  v_sub_status text := 'active';
  v_sub_ends_at timestamptz := null;
  v_is_trial_active boolean := false;
  v_is_expired boolean := false;
  v_is_paid_active boolean := false;
  v_is_free_effective boolean := true;
  v_ann record;
begin
  if v_uid is null then
    return null;
  end if;

  select s.id, s.country_code, s.status
    into v_store
  from public.stores s
  where s.owner_id = v_uid
  order by s.created_at asc
  limit 1;

  if not found then
    return null;
  end if;

  select
    coalesce(pl.code, 'free'),
    coalesce(ss.status::text, 'active'),
    ss.ends_at
  into v_plan_code, v_sub_status, v_sub_ends_at
  from public.store_subscriptions ss
  left join public.plans pl on pl.id = ss.plan_id
  where ss.store_id = v_store.id
    and ss.is_current = true
  limit 1;

  v_is_trial_active := (
    v_sub_status = 'trial'
    and v_sub_ends_at is not null
    and v_sub_ends_at > now()
  );
  v_is_expired := public.is_store_subscription_expired(v_store.id);
  v_is_paid_active := (
    v_plan_code <> 'free'
    and v_sub_status = 'active'
    and not v_is_expired
  );
  v_is_free_effective := (
    not v_is_trial_active
    and not v_is_paid_active
    and not v_is_expired
  );

  select
    a.id,
    a.title,
    a.message,
    a.style,
    a.cta_label,
    a.cta_url,
    a.starts_at,
    a.ends_at,
    a.show_countdown,
    a.is_dismissible,
    a.priority,
    a.created_at
  into v_ann
  from public.platform_announcements a
  where a.is_active = true
    and (a.starts_at is null or a.starts_at <= now())
    and (a.ends_at is null or a.ends_at > now())
    and not exists (
      select 1
      from public.platform_announcement_dismissals d
      where d.announcement_id = a.id
        and d.user_id = v_uid
    )
    and (
      a.target_type = 'all'
      or (
        a.target_type = 'stores'
        and v_store.id = any(a.target_store_ids)
      )
      or (
        a.target_type = 'segment'
        and (
          cardinality(a.target_country_codes) = 0
          or coalesce(v_store.country_code, 'YE') = any(a.target_country_codes)
        )
        and (
          cardinality(a.target_plan_codes) = 0
          or ('free' = any(a.target_plan_codes) and v_is_free_effective)
          or ('trial' = any(a.target_plan_codes) and v_is_trial_active)
          or ('paid' = any(a.target_plan_codes) and v_is_paid_active)
          or ('expired' = any(a.target_plan_codes) and v_is_expired)
          or (v_is_paid_active and v_plan_code = any(a.target_plan_codes))
        )
      )
    )
  order by a.priority desc, a.created_at desc
  limit 1;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'id', v_ann.id,
    'title', coalesce(v_ann.title, ''),
    'message', v_ann.message,
    'style', v_ann.style,
    'cta_label', coalesce(v_ann.cta_label, ''),
    'cta_url', coalesce(v_ann.cta_url, ''),
    'starts_at', v_ann.starts_at,
    'ends_at', v_ann.ends_at,
    'show_countdown', v_ann.show_countdown,
    'is_dismissible', v_ann.is_dismissible,
    'priority', v_ann.priority
  );
end;
$$;

grant execute on function public.get_merchant_active_announcement() to authenticated;

create or replace function public.dismiss_platform_announcement(
  p_announcement_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or p_announcement_id is null then
    return false;
  end if;

  insert into public.platform_announcement_dismissals (announcement_id, user_id)
  values (p_announcement_id, v_uid)
  on conflict (announcement_id, user_id) do nothing;

  return true;
end;
$$;

grant execute on function public.dismiss_platform_announcement(uuid) to authenticated;

-- ============================================================================
-- 5. ADMIN RPCs: MANAGE PLATFORM ANNOUNCEMENTS
-- ============================================================================
create or replace function public.admin_list_platform_announcements()
returns table (
  id uuid,
  title text,
  message text,
  style text,
  cta_label text,
  cta_url text,
  target_type text,
  target_plan_codes text[],
  target_country_codes text[],
  target_store_ids uuid[],
  starts_at timestamptz,
  ends_at timestamptz,
  show_countdown boolean,
  is_active boolean,
  is_dismissible boolean,
  priority int,
  dismissal_count int,
  created_by_name text,
  created_at timestamptz,
  updated_at timestamptz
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
    a.id,
    coalesce(a.title, '') as title,
    a.message,
    a.style,
    coalesce(a.cta_label, '') as cta_label,
    coalesce(a.cta_url, '') as cta_url,
    a.target_type,
    a.target_plan_codes,
    a.target_country_codes,
    a.target_store_ids,
    a.starts_at,
    a.ends_at,
    a.show_countdown,
    a.is_active,
    a.is_dismissible,
    a.priority,
    (
      select count(*)::int
      from public.platform_announcement_dismissals d
      where d.announcement_id = a.id
    ) as dismissal_count,
    coalesce(pr.full_name, pr.email, 'الإدارة') as created_by_name,
    a.created_at,
    a.updated_at
  from public.platform_announcements a
  left join public.profiles pr on pr.id = a.created_by
  order by a.is_active desc, a.priority desc, a.created_at desc;
end;
$$;

grant execute on function public.admin_list_platform_announcements() to authenticated;

create or replace function public.admin_save_platform_announcement(
  p_id uuid default null,
  p_title text default null,
  p_message text default null,
  p_style text default 'offer',
  p_cta_label text default null,
  p_cta_url text default null,
  p_target_type text default 'all',
  p_target_plan_codes text[] default '{}'::text[],
  p_target_country_codes text[] default '{}'::text[],
  p_target_store_ids uuid[] default '{}'::uuid[],
  p_starts_at timestamptz default null,
  p_ends_at timestamptz default null,
  p_show_countdown boolean default false,
  p_is_active boolean default true,
  p_is_dismissible boolean default true,
  p_priority int default 0
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_msg text := trim(coalesce(p_message, ''));
  v_title text := nullif(trim(coalesce(p_title, '')), '');
  v_cta_label text := nullif(trim(coalesce(p_cta_label, '')), '');
  v_cta_url text := nullif(trim(coalesce(p_cta_url, '')), '');
  v_style text := coalesce(nullif(trim(p_style), ''), 'offer');
  v_target_type text := coalesce(nullif(trim(p_target_type), ''), 'all');
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  if length(v_msg) < 2 then
    raise exception 'يرجى كتابة نص الإعلان أولاً.';
  end if;

  if length(v_msg) > 240 then
    raise exception 'نص شريط الإعلان يجب ألا يتجاوز 240 حرفاً.';
  end if;

  if v_style not in ('offer', 'feature', 'info', 'warning') then
    raise exception 'نمط الإعلان غير صالح.';
  end if;

  if v_target_type not in ('all', 'segment', 'stores') then
    raise exception 'نوع الاستهداف غير صالح.';
  end if;

  if v_target_type = 'stores' and coalesce(cardinality(p_target_store_ids), 0) = 0 then
    raise exception 'يرجى تحديد متجر واحد على الأقل عند اختيار متاجر محددة.';
  end if;

  if p_starts_at is not null and p_ends_at is not null and p_ends_at <= p_starts_at then
    raise exception 'تاريخ نهاية الإعلان يجب أن يكون بعد تاريخ البداية.';
  end if;

  if v_cta_label is not null and v_cta_url is null then
    raise exception 'يرجى إدخال رابط الزر عند كتابة عنوان لزر الإجراء.';
  end if;

  if p_id is null then
    insert into public.platform_announcements (
      title,
      message,
      style,
      cta_label,
      cta_url,
      target_type,
      target_plan_codes,
      target_country_codes,
      target_store_ids,
      starts_at,
      ends_at,
      show_countdown,
      is_active,
      is_dismissible,
      priority,
      created_by
    ) values (
      v_title,
      v_msg,
      v_style,
      v_cta_label,
      v_cta_url,
      v_target_type,
      coalesce(p_target_plan_codes, '{}'::text[]),
      coalesce(p_target_country_codes, '{}'::text[]),
      coalesce(p_target_store_ids, '{}'::uuid[]),
      p_starts_at,
      p_ends_at,
      coalesce(p_show_countdown, false) and p_ends_at is not null,
      coalesce(p_is_active, true),
      coalesce(p_is_dismissible, true),
      coalesce(p_priority, 0),
      auth.uid()
    )
    returning id into v_id;

    insert into public.admin_audit_logs (admin_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'create_platform_announcement',
      'platform_announcement',
      v_id,
      jsonb_build_object(
        'title', v_title,
        'style', v_style,
        'target_type', v_target_type,
        'is_active', coalesce(p_is_active, true)
      )
    );
  else
    update public.platform_announcements
    set
      title = v_title,
      message = v_msg,
      style = v_style,
      cta_label = v_cta_label,
      cta_url = v_cta_url,
      target_type = v_target_type,
      target_plan_codes = coalesce(p_target_plan_codes, '{}'::text[]),
      target_country_codes = coalesce(p_target_country_codes, '{}'::text[]),
      target_store_ids = coalesce(p_target_store_ids, '{}'::uuid[]),
      starts_at = p_starts_at,
      ends_at = p_ends_at,
      show_countdown = coalesce(p_show_countdown, false) and p_ends_at is not null,
      is_active = coalesce(p_is_active, true),
      is_dismissible = coalesce(p_is_dismissible, true),
      priority = coalesce(p_priority, 0),
      updated_at = now()
    where id = p_id
    returning id into v_id;

    if v_id is null then
      raise exception 'الإعلان المحدد غير موجود.';
    end if;

    insert into public.admin_audit_logs (admin_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'update_platform_announcement',
      'platform_announcement',
      v_id,
      jsonb_build_object(
        'title', v_title,
        'style', v_style,
        'target_type', v_target_type,
        'is_active', coalesce(p_is_active, true)
      )
    );
  end if;

  return v_id;
end;
$$;

grant execute on function public.admin_save_platform_announcement(
  uuid, text, text, text, text, text, text, text[], text[], uuid[], timestamptz, timestamptz, boolean, boolean, boolean, int
) to authenticated;

create or replace function public.admin_toggle_platform_announcement(
  p_id uuid,
  p_is_active boolean
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  update public.platform_announcements
  set is_active = coalesce(p_is_active, false),
      updated_at = now()
  where id = p_id;

  if not found then
    raise exception 'الإعلان غير موجود.';
  end if;

  insert into public.admin_audit_logs (admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'toggle_platform_announcement',
    'platform_announcement',
    p_id,
    jsonb_build_object('is_active', coalesce(p_is_active, false))
  );

  return true;
end;
$$;

grant execute on function public.admin_toggle_platform_announcement(uuid, boolean) to authenticated;

create or replace function public.admin_delete_platform_announcement(
  p_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  delete from public.platform_announcements
  where id = p_id;

  if not found then
    raise exception 'الإعلان غير موجود.';
  end if;

  insert into public.admin_audit_logs (admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'delete_platform_announcement',
    'platform_announcement',
    p_id,
    '{}'::jsonb
  );

  return true;
end;
$$;

grant execute on function public.admin_delete_platform_announcement(uuid) to authenticated;

create or replace function public.admin_reset_announcement_dismissals(
  p_id uuid
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted int := 0;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  delete from public.platform_announcement_dismissals
  where announcement_id = p_id;

  get diagnostics v_deleted = row_count;

  insert into public.admin_audit_logs (admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'reset_platform_announcement_dismissals',
    'platform_announcement',
    p_id,
    jsonb_build_object('cleared_count', v_deleted)
  );

  return v_deleted;
end;
$$;

grant execute on function public.admin_reset_announcement_dismissals(uuid) to authenticated;

-- ============================================================================
-- 6. ADMIN RPCs: BROADCAST TARGETS, SEND CUSTOM NOTIFICATION & CAMPAIGNS LIST
-- ============================================================================
create or replace function public.admin_get_broadcast_stores()
returns table (
  id uuid,
  name text,
  slug text,
  country_code text,
  status text,
  owner_id uuid,
  owner_name text,
  owner_email text,
  plan_code text,
  plan_name text,
  subscription_status text,
  subscription_ends_at timestamptz,
  is_expired boolean,
  is_trial_active boolean,
  is_featured_active boolean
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
    coalesce(s.country_code, 'YE') as country_code,
    s.status,
    s.owner_id,
    coalesce(pr.full_name, '') as owner_name,
    coalesce(pr.email, '') as owner_email,
    coalesce(pl.code, 'free') as plan_code,
    coalesce(pl.name, 'الباقة المجانية') as plan_name,
    coalesce(ss.status::text, 'active') as subscription_status,
    ss.ends_at as subscription_ends_at,
    public.is_store_subscription_expired(s.id) as is_expired,
    (
      coalesce(ss.status::text, 'active') = 'trial'
      and ss.ends_at is not null
      and ss.ends_at > now()
    ) as is_trial_active,
    public.is_store_featured_active(s.is_featured, s.featured_until) as is_featured_active
  from public.stores s
  left join public.profiles pr on pr.id = s.owner_id
  left join public.store_subscriptions ss on ss.store_id = s.id and ss.is_current = true
  left join public.plans pl on pl.id = ss.plan_id
  where s.owner_id is not null
  order by s.created_at desc;
end;
$$;

grant execute on function public.admin_get_broadcast_stores() to authenticated;

create or replace function public.admin_send_custom_notification(
  p_category text default 'admin_announcement',
  p_title text default null,
  p_body text default null,
  p_url text default null,
  p_target_type text default 'all',
  p_store_ids uuid[] default '{}'::uuid[],
  p_plan_filter text default 'all',
  p_status_filter text default 'active',
  p_featured_filter text default 'all',
  p_country_code text default 'all',
  p_push_requested boolean default true,
  p_target_summary text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_category text := coalesce(nullif(trim(p_category), ''), 'admin_announcement');
  v_title text := trim(coalesce(p_title, ''));
  v_body text := trim(coalesce(p_body, ''));
  v_url text := trim(coalesce(p_url, ''));
  v_target_type text := coalesce(nullif(trim(p_target_type), ''), 'all');
  v_plan_filter text := coalesce(nullif(trim(p_plan_filter), ''), 'all');
  v_status_filter text := coalesce(nullif(trim(p_status_filter), ''), 'active');
  v_featured_filter text := coalesce(nullif(trim(p_featured_filter), ''), 'all');
  v_country_code text := coalesce(nullif(trim(p_country_code), ''), 'all');
  v_recipient_ids uuid[];
  v_recipient_count int := 0;
  v_campaign_id uuid;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  if v_category not in ('admin_announcement', 'admin_offer', 'admin_alert') then
    raise exception 'تصنيف الإشعار غير صالح.';
  end if;

  if length(v_title) < 2 then
    raise exception 'يرجى كتابة عنوان واضح للإشعار.';
  end if;

  if length(v_title) > 120 then
    raise exception 'عنوان الإشعار يجب ألا يتجاوز 120 حرفاً.';
  end if;

  if length(v_body) < 2 then
    raise exception 'يرجى كتابة نص الإشعار.';
  end if;

  if length(v_body) > 1000 then
    raise exception 'نص الإشعار يجب ألا يتجاوز 1000 حرف.';
  end if;

  if v_target_type not in ('all', 'segment', 'stores') then
    raise exception 'نوع الاستهداف غير صالح.';
  end if;

  if v_target_type = 'stores' and coalesce(cardinality(p_store_ids), 0) = 0 then
    raise exception 'يرجى اختيار متجر واحد على الأقل لإرسال الإشعار.';
  end if;

  with store_snapshot as (
    select
      s.id as store_id,
      s.owner_id,
      s.status as store_status,
      coalesce(s.country_code, 'YE') as country_code,
      coalesce(pl.code, 'free') as plan_code,
      coalesce(ss.status::text, 'active') as sub_status,
      ss.ends_at as sub_ends_at,
      public.is_store_subscription_expired(s.id) as is_expired,
      (
        coalesce(ss.status::text, 'active') = 'trial'
        and ss.ends_at is not null
        and ss.ends_at > now()
      ) as is_trial_active,
      public.is_store_featured_active(s.is_featured, s.featured_until) as is_featured_active
    from public.stores s
    join public.profiles pr on pr.id = s.owner_id and coalesce(pr.role, 'merchant') <> 'admin'
    left join public.store_subscriptions ss on ss.store_id = s.id and ss.is_current = true
    left join public.plans pl on pl.id = ss.plan_id
    where s.owner_id is not null
  ),
  matched as (
    select distinct owner_id
    from store_snapshot st
    where
      case
        when v_target_type = 'stores' then
          st.store_id = any(p_store_ids)
        when v_target_type = 'all' then
          (v_status_filter = 'all' or st.store_status = v_status_filter)
        else
          (v_status_filter = 'all' or st.store_status = v_status_filter)
          and (v_country_code = 'all' or st.country_code = v_country_code)
          and (
            v_featured_filter = 'all'
            or (v_featured_filter = 'featured' and st.is_featured_active)
            or (v_featured_filter = 'not_featured' and not st.is_featured_active)
          )
          and (
            v_plan_filter = 'all'
            or (
              v_plan_filter = 'trial'
              and st.is_trial_active
            )
            or (
              v_plan_filter = 'expired'
              and st.is_expired
            )
            or (
              v_plan_filter = 'paid'
              and st.plan_code <> 'free'
              and st.sub_status = 'active'
              and not st.is_expired
            )
            or (
              v_plan_filter = 'free'
              and not st.is_trial_active
              and not st.is_expired
              and not (st.plan_code <> 'free' and st.sub_status = 'active')
            )
            or (
              v_plan_filter not in ('all', 'free', 'trial', 'paid', 'expired')
              and st.plan_code = v_plan_filter
              and st.sub_status = 'active'
              and not st.is_expired
            )
          )
      end
  )
  select array_agg(owner_id)
    into v_recipient_ids
  from matched;

  v_recipient_count := coalesce(cardinality(v_recipient_ids), 0);

  if v_recipient_count = 0 then
    raise exception 'لا توجد متاجر مطابقة لمعايير الاستهداف المحددة.';
  end if;

  insert into public.admin_notification_campaigns (
    admin_id,
    category,
    title,
    body,
    url,
    target_type,
    target_summary,
    target_filters,
    recipient_count,
    push_requested
  ) values (
    auth.uid(),
    v_category,
    v_title,
    v_body,
    nullif(v_url, ''),
    v_target_type,
    coalesce(nullif(trim(p_target_summary), ''), v_target_type),
    jsonb_build_object(
      'plan_filter', v_plan_filter,
      'status_filter', v_status_filter,
      'featured_filter', v_featured_filter,
      'country_code', v_country_code,
      'store_ids_count', coalesce(cardinality(p_store_ids), 0)
    ),
    v_recipient_count,
    coalesce(p_push_requested, false)
  )
  returning id into v_campaign_id;

  insert into public.notifications (
    user_id,
    type,
    title,
    body,
    url,
    campaign_id,
    metadata
  )
  select
    uid,
    v_category,
    v_title,
    v_body,
    v_url,
    v_campaign_id,
    jsonb_build_object(
      'campaign_id', v_campaign_id,
      'source', 'admin_broadcast',
      'has_url', (v_url <> '')
    )
  from unnest(v_recipient_ids) as uid;

  insert into public.admin_audit_logs (admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'send_custom_notification',
    'admin_notification_campaign',
    v_campaign_id,
    jsonb_build_object(
      'category', v_category,
      'title', v_title,
      'target_type', v_target_type,
      'target_summary', coalesce(nullif(trim(p_target_summary), ''), v_target_type),
      'recipient_count', v_recipient_count,
      'push_requested', coalesce(p_push_requested, false)
    )
  );

  return jsonb_build_object(
    'campaign_id', v_campaign_id,
    'recipient_count', v_recipient_count
  );
end;
$$;

grant execute on function public.admin_send_custom_notification(
  text, text, text, text, text, uuid[], text, text, text, text, boolean, text
) to authenticated;

create or replace function public.admin_list_notification_campaigns(
  p_limit int default 50
)
returns table (
  id uuid,
  category text,
  title text,
  body text,
  url text,
  target_type text,
  target_summary text,
  recipient_count int,
  read_count int,
  push_requested boolean,
  push_sent_count int,
  push_failed_count int,
  push_dispatched_at timestamptz,
  admin_name text,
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
    c.id,
    c.category,
    c.title,
    c.body,
    coalesce(c.url, '') as url,
    c.target_type,
    c.target_summary,
    c.recipient_count,
    (
      select count(*)::int
      from public.notifications n
      where n.campaign_id = c.id
        and n.is_read = true
    ) as read_count,
    c.push_requested,
    c.push_sent_count,
    c.push_failed_count,
    c.push_dispatched_at,
    coalesce(pr.full_name, pr.email, 'الإدارة') as admin_name,
    c.created_at
  from public.admin_notification_campaigns c
  left join public.profiles pr on pr.id = c.admin_id
  order by c.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;

grant execute on function public.admin_list_notification_campaigns(int) to authenticated;
