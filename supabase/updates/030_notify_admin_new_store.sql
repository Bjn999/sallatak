-- ============================================================================
-- Sallatak (سلتك) Database Update #030: Notify Admins on New Store Signup
-- 1. Allow 'new_store' in public.notifications.type check constraint
-- 2. Add push_notified_at column to public.stores for Web Push deduplication
-- 3. Auto-trigger AFTER INSERT ON public.stores to notify all admins in real time
-- ============================================================================

-- 1. Extend public.notifications.type check constraint to allow 'new_store'
do $$
declare
  v_con record;
begin
  for v_con in
    select conname
    from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%type%'
  loop
    execute format(
      'alter table public.notifications drop constraint if exists %I',
      v_con.conname
    );
  end loop;
end $$;

alter table public.notifications
  add constraint notifications_type_check
  check (
    type in (
      'new_order',
      'deposit_approved',
      'deposit_rejected',
      'new_deposit',
      'new_contact_message',
      'new_store'
    )
  );

-- 2. Add push deduplication timestamp column on public.stores
alter table public.stores
  add column if not exists push_notified_at timestamptz;

-- 3. Trigger: New Store Created -> Notify All Admins
create or replace function public.trg_fn_notify_new_store()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_name text;
  v_admin record;
  v_body text;
begin
  select nullif(trim(coalesce(p.full_name, '')), '')
    into v_owner_name
  from public.profiles p
  where p.id = new.owner_id
  limit 1;

  v_body := 'متجر "' || coalesce(nullif(trim(new.name), ''), 'متجر جديد') || '"';
  if nullif(trim(coalesce(new.category, '')), '') is not null then
    v_body := v_body || ' (' || trim(new.category) || ')';
  end if;
  if v_owner_name is not null then
    v_body := v_body || ' · بواسطة ' || v_owner_name;
  end if;

  for v_admin in
    select id from public.profiles where role = 'admin'
  loop
    insert into public.notifications (user_id, type, title, body, url, metadata)
    values (
      v_admin.id,
      'new_store',
      'متجر جديد انضم إلى سلتك',
      v_body,
      '/admin/stores',
      jsonb_build_object(
        'store_id', new.id,
        'store_slug', new.slug,
        'category', new.category
      )
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_notify_new_store on public.stores;
create trigger trg_notify_new_store
after insert on public.stores
for each row execute procedure public.trg_fn_notify_new_store();
