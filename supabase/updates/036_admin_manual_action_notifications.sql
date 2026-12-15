-- ============================================================================
-- Sallatak (سلتك) Database Update #036: Notifications for Admin Manual Grants
-- - Expands `public.notifications.type` to support:
--   `store_featured_granted`, `store_featured_revoked`,
--   `addon_granted`, `addon_revoked`, `subscription_updated`
-- - Inserts real-time notifications for the store owner inside:
--   1. `admin_toggle_store_featured`
--   2. `admin_grant_product_addon`
--   3. `admin_revoke_product_addon`
--   4. `admin_manage_store_subscription`
-- ============================================================================

-- 1. Expand notifications.type check constraint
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
      'subscription_updated'
    )
  );

-- 2. Update admin_toggle_store_featured to notify store owner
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
  v_owner_id uuid;
  v_until_label text;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  update public.stores
  set is_featured = v_featured,
      featured_until = v_until
  where id = p_store_id
  returning owner_id into v_owner_id;

  if not found then
    raise exception 'المتجر غير موجود.';
  end if;

  if v_owner_id is not null then
    if v_featured then
      v_until_label := case
        when v_until is not null then ' حتى ' || to_char(v_until at time zone 'UTC', 'YYYY/MM/DD')
        else ''
      end;
      insert into public.notifications (user_id, type, title, body, url, metadata)
      values (
        v_owner_id,
        'store_featured_granted',
        'تم توثيق متجرك بنجاح!',
        'منحتك إدارة سلتك شارة التوثيق والتمييز لمتجرك' || v_until_label || '.',
        '/dashboard/settings?tab=subscription',
        jsonb_build_object('store_id', p_store_id, 'featured_until', v_until)
      );
    else
      insert into public.notifications (user_id, type, title, body, url, metadata)
      values (
        v_owner_id,
        'store_featured_revoked',
        'تحديث بخصوص توثيق المتجر',
        'تم إلغاء شارة التوثيق والتمييز عن متجرك من قِبل الإدارة.',
        '/dashboard/settings?tab=subscription',
        jsonb_build_object('store_id', p_store_id)
      );
    end if;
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

-- 3. Update admin_grant_product_addon to notify store owner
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
  v_owner_id uuid;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  if coalesce(p_slots_added, 0) <= 0 then
    raise exception 'يجب أن يكون عدد المنتجات الإضافية أكبر من صفر.';
  end if;

  select owner_id into v_owner_id
  from public.stores
  where id = p_store_id;

  if not found then
    raise exception 'المتجر غير موجود.';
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

  if v_owner_id is not null then
    insert into public.notifications (user_id, type, title, body, url, metadata)
    values (
      v_owner_id,
      'addon_granted',
      'تمت إضافة حزمة منتجات لمتجرك!',
      'منحتك إدارة سلتك حزمة إضافية (+' || p_slots_added::text || ' منتج) إلى حصة متجرك.',
      '/dashboard/settings?tab=subscription',
      jsonb_build_object('store_id', p_store_id, 'addon_id', v_addon_id, 'slots_added', p_slots_added)
    );
  end if;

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

-- 4. Update admin_revoke_product_addon to notify store owner and return store_id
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
  v_slots int;
  v_owner_id uuid;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  update public.store_product_addons
  set status = 'revoked'
  where id = p_addon_id
  returning store_id, slots_added into v_store_id, v_slots;

  if v_store_id is null then
    raise exception 'الحزمة غير موجودة.';
  end if;

  select owner_id into v_owner_id
  from public.stores
  where id = v_store_id;

  if v_owner_id is not null then
    insert into public.notifications (user_id, type, title, body, url, metadata)
    values (
      v_owner_id,
      'addon_revoked',
      'تحديث بخصوص الحزم الإضافية',
      'تم إلغاء حزمة (+' || coalesce(v_slots, 0)::text || ' منتج) من متجرك بواسطة الإدارة.',
      '/dashboard/settings?tab=subscription',
      jsonb_build_object('store_id', v_store_id, 'addon_id', p_addon_id, 'slots_added', v_slots)
    );
  end if;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'revoke_product_addon',
    'store_product_addon',
    p_addon_id,
    jsonb_build_object('store_id', v_store_id)
  );

  return jsonb_build_object('addon_id', p_addon_id, 'store_id', v_store_id, 'status', 'revoked');
end;
$$;

grant execute on function public.admin_revoke_product_addon(uuid) to authenticated;

-- 5. Update admin_manage_store_subscription to notify store owner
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
  v_owner_id uuid;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  select * into v_plan from public.plans where code = p_plan_code limit 1;
  if not found then
    raise exception 'الباقة المحددة غير موجودة.';
  end if;

  select owner_id into v_owner_id from public.stores where id = p_store_id;
  if not found then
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

  if coalesce(v_plan.allows_extra_slots, false) and p_status = 'active' then
    update public.store_product_addons
    set status = 'active'
    where store_id = p_store_id and status = 'expired';
  end if;

  if v_owner_id is not null then
    insert into public.notifications (user_id, type, title, body, url, metadata)
    values (
      v_owner_id,
      'subscription_updated',
      'تم تحديث اشتراك متجرك',
      'حدّثت إدارة سلتك باقة متجرك إلى «' || coalesce(v_plan.name, p_plan_code) || '»' ||
        case when p_status = 'expired' then ' (منتهي).' else ' بنجاح.' end,
      '/dashboard/settings?tab=subscription',
      jsonb_build_object('store_id', p_store_id, 'plan_code', p_plan_code, 'status', p_status, 'ends_at', v_ends)
    );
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

-- ============================================================================
-- 6. Default `allow_repeat_orders_24h` to FALSE (block repeat orders in 24h)
--    Applies to all existing stores and all future stores by default;
--    each merchant can still opt-in to allow repeat orders from store settings.
-- ============================================================================
alter table public.stores
  add column if not exists allow_repeat_orders_24h boolean not null default false;

alter table public.stores
  alter column allow_repeat_orders_24h set default false;

update public.stores
set allow_repeat_orders_24h = false
where allow_repeat_orders_24h is distinct from false;

