-- ============================================================================
-- Marketly Database Update #008
-- - Create public.contact_messages table for landing page "Contact Us" form
-- - Restrict table reads/updates to admins only via RLS
-- - Provide secure submit_contact_message RPC for public visitors
-- ============================================================================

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

alter table public.contact_messages enable row level security;

drop policy if exists "admins manage contact messages" on public.contact_messages;
create policy "admins manage contact messages"
on public.contact_messages
for all
using (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  )
)
with check (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  )
);

-- Secure RPC for visitors to submit contact messages / feedback without exposing open INSERT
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
