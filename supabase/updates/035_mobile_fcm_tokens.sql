-- ============================================================================
-- Sallatak (سلتك) Database Update #035: Mobile FCM Background Push Tokens
-- - Stores Android/iOS Firebase Cloud Messaging (FCM) device tokens per user.
-- - Provides SECURITY DEFINER RPCs `upsert_mobile_push_token` and
--   `delete_mobile_push_token` so switching between Merchant/Admin accounts on
--   the same device cleanly transfers token ownership without RLS conflicts.
-- ============================================================================

create table if not exists public.mobile_push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'store_owner' check (role in ('store_owner', 'admin')),
  store_id uuid references public.stores(id) on delete cascade,
  fcm_token text not null unique,
  platform text not null default 'android',
  device_label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mobile_push_tokens_user_id_idx
  on public.mobile_push_tokens (user_id);

create index if not exists mobile_push_tokens_role_idx
  on public.mobile_push_tokens (role);

create index if not exists mobile_push_tokens_store_id_idx
  on public.mobile_push_tokens (store_id);

alter table public.mobile_push_tokens enable row level security;

drop policy if exists "users manage own mobile push tokens" on public.mobile_push_tokens;
create policy "users manage own mobile push tokens"
on public.mobile_push_tokens
for all
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create or replace function public.upsert_mobile_push_token(
  p_fcm_token text,
  p_platform text default 'android',
  p_device_label text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_token text;
  v_role text;
  v_store_id uuid;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'يجب تسجيل الدخول أولاً.';
  end if;

  v_token := trim(coalesce(p_fcm_token, ''));
  if length(v_token) < 20 then
    raise exception 'رمز الإشعارات غير صالح.';
  end if;

  select coalesce(role, 'store_owner')
    into v_role
  from public.profiles
  where id = v_uid;

  if v_role is null then
    v_role := 'store_owner';
  end if;

  if v_role <> 'admin' then
    select id
      into v_store_id
    from public.stores
    where owner_id = v_uid
    limit 1;
  end if;

  insert into public.mobile_push_tokens (
    user_id,
    role,
    store_id,
    fcm_token,
    platform,
    device_label,
    updated_at
  )
  values (
    v_uid,
    v_role,
    v_store_id,
    v_token,
    coalesce(nullif(trim(p_platform), ''), 'android'),
    nullif(trim(coalesce(p_device_label, '')), ''),
    now()
  )
  on conflict (fcm_token) do update set
    user_id = excluded.user_id,
    role = excluded.role,
    store_id = excluded.store_id,
    platform = excluded.platform,
    device_label = coalesce(excluded.device_label, public.mobile_push_tokens.device_label),
    updated_at = now();
end;
$$;

grant execute on function public.upsert_mobile_push_token(text, text, text) to authenticated;

create or replace function public.delete_mobile_push_token(
  p_fcm_token text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_token text;
begin
  v_uid := auth.uid();
  v_token := trim(coalesce(p_fcm_token, ''));
  if v_uid is null or v_token = '' then
    return;
  end if;

  delete from public.mobile_push_tokens
  where fcm_token = v_token
    and user_id = v_uid;
end;
$$;

grant execute on function public.delete_mobile_push_token(text) to authenticated;
