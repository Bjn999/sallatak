-- ============================================================================
-- Marketly Database Update #011 (Admin Panel — Phase 1)
-- - Add email column to public.profiles (backfilled from auth.users + trigger)
-- - Add status ('active' | 'suspended' | 'inactive'), status_reason, suspended_at to public.stores
-- - Create public.admin_audit_logs for tracking all sensitive admin actions
-- - Add Admin RLS policies for profiles, stores, deposit_requests, plans, countries
-- - Block suspended/inactive stores from get_public_store_products & place_order
-- - Add secure Admin RPCs:
--   * get_admin_dashboard_stats()
--   * get_admin_stores_list()
--   * approve_deposit_request(p_deposit_id, p_note) [updated with audit log]
--   * reject_deposit_request(p_deposit_id, p_note)
--   * admin_set_store_status(p_store_id, p_status, p_reason)
--   * admin_toggle_store_featured(p_store_id, p_featured)
--   * admin_manage_store_subscription(p_store_id, p_plan_code, p_status, p_ends_at)
--   * admin_grant_product_addon(p_store_id, p_slots_added, p_price_sar)
--   * admin_revoke_product_addon(p_addon_id)
-- ============================================================================

-- 1. Add email to public.profiles & sync from auth.users
alter table public.profiles add column if not exists email text;

update public.profiles p
set email = u.email
from auth.users u
where p.id = u.id and (p.email is null or p.email <> u.email);

create or replace function public.create_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles(id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    new.email
  )
  on conflict (id) do update set
    email = excluded.email;
  return new;
end;
$$;

-- 2. Add status lifecycle columns to public.stores (active / suspended / inactive)
alter table public.stores add column if not exists status text not null default 'active';
alter table public.stores add column if not exists status_reason text;
alter table public.stores add column if not exists suspended_at timestamptz;

alter table public.stores drop constraint if exists stores_status_check;
alter table public.stores
  add constraint stores_status_check
  check (status in ('active', 'suspended', 'inactive'));

-- Protect status / status_reason / suspended_at from non-admin edits
create or replace function public.protect_store_admin_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := false;
begin
  if auth.uid() is not null then
    select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin')
      into v_is_admin;
  else
    v_is_admin := true;
  end if;

  if tg_op = 'INSERT' then
    if new.slug is null or trim(new.slug) = '' then
      new.slug := public.generate_store_slug(10);
    end if;
    if not v_is_admin then
      new.is_featured := false;
      new.status := 'active';
      new.status_reason := null;
      new.suspended_at := null;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and not v_is_admin then
    if new.owner_id is distinct from old.owner_id
       or new.is_featured is distinct from old.is_featured
       or new.status is distinct from old.status
       or new.status_reason is distinct from old.status_reason
       or new.suspended_at is distinct from old.suspended_at then
      raise exception 'لا تملك صلاحية تعديل حالة المتجر أو تمييزه أو ملكيته مباشرة.';
    end if;
  end if;

  return new;
end;
$$;

-- 3. Create public.admin_audit_logs
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id uuid,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_logs_created_at_idx
  on public.admin_audit_logs (created_at desc);

alter table public.admin_audit_logs enable row level security;

drop policy if exists "admins view audit logs" on public.admin_audit_logs;
create policy "admins view audit logs"
on public.admin_audit_logs
for select
using (
  exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
);

-- Helper: check if current user is admin
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    case
      when auth.uid() is null then true
      else exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
    end;
$$;

-- 4. Add Admin RLS policies across core tables
drop policy if exists "admins view all profiles" on public.profiles;
create policy "admins view all profiles"
on public.profiles
for select
using (public.is_admin());

drop policy if exists "admins update all stores" on public.stores;
create policy "admins update all stores"
on public.stores
for update
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "admins manage all deposit requests" on public.deposit_requests;
create policy "admins manage all deposit requests"
on public.deposit_requests
for all
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "admins manage plans" on public.plans;
create policy "admins manage plans"
on public.plans
for all
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "admins manage countries" on public.countries;
create policy "admins manage countries"
on public.countries
for all
using (public.is_admin())
with check (public.is_admin());

-- 5. Enforce store.status = 'active' inside get_public_store_products & place_order
create or replace function public.get_public_store_products(p_store_slug text)
returns table (
  id uuid,
  name text,
  price numeric(12,2),
  currency text,
  stock int,
  description text,
  image_url text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_store_id uuid;
  v_store_currency text;
  v_store_status text;
  v_expired boolean;
begin
  select s.id, s.currency, s.status into v_store_id, v_store_currency, v_store_status
  from public.stores s
  where s.slug = p_store_slug;

  if v_store_id is null or coalesce(v_store_status, 'active') <> 'active' then
    return;
  end if;

  v_expired := public.is_store_subscription_expired(v_store_id);

  if v_expired then
    return query
    with ranked as (
      select
        p.id,
        p.name,
        p.price,
        case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end as eff_currency,
        p.stock,
        p.description,
        p.image_url,
        p.is_active,
        p.created_at,
        row_number() over (order by p.created_at asc, p.id asc) as rn
      from public.products p
      where p.store_id = v_store_id
    )
    select r.id, r.name, r.price, r.eff_currency, r.stock, r.description, r.image_url, r.created_at
    from ranked r
    where r.rn <= 50 and r.is_active = true
    order by r.created_at desc;
  else
    return query
    select
      p.id,
      p.name,
      p.price,
      case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end as eff_currency,
      p.stock,
      p.description,
      p.image_url,
      p.created_at
    from public.products p
    where p.store_id = v_store_id and p.is_active = true
    order by p.created_at desc;
  end if;
end;
$$;

create or replace function public.place_order(
  p_store_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_customer_address text,
  p_items jsonb,
  p_dial_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store record;
  v_country record;
  v_customer_id uuid;
  v_order_id uuid;
  v_clean_name text;
  v_clean_phone text;
  v_local_phone text;
  v_clean_address text;
  v_effective_dial text;
  v_item jsonb;
  v_product record;
  v_qty int;
  v_item_currency text;
  v_line_total numeric(12,2);
  v_total numeric(12,2) := 0;
  v_prev_curr_total numeric(12,2);
  v_totals_by_currency jsonb := '{}'::jsonb;
  v_verified_items jsonb := '[]'::jsonb;
  v_expired boolean;
  v_product_rank int;
begin
  v_clean_name := trim(coalesce(p_customer_name, ''));
  v_clean_address := nullif(trim(coalesce(p_customer_address, '')), '');

  if length(v_clean_name) < 2 then
    raise exception 'يرجى إدخال اسم صحيح.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'السلة فارغة.';
  end if;

  select s.id, s.name, s.whatsapp, s.currency, s.status, coalesce(c.dial_code, '967') as dial_code
    into v_store
  from public.stores s
  left join public.countries c on c.code = s.country_code
  where s.slug = p_store_slug;

  if not found then
    raise exception 'المتجر غير موجود.';
  end if;

  if coalesce(v_store.status, 'active') <> 'active' then
    raise exception 'هذا المتجر موقوف مؤقتاً ولا يستقبل طلبات حالياً.';
  end if;

  v_effective_dial := coalesce(
    nullif(regexp_replace(coalesce(p_dial_code, ''), '[^0-9]', '', 'g'), ''),
    v_store.dial_code
  );
  v_clean_phone := public.normalize_phone(p_customer_phone, v_effective_dial);

  if left(v_clean_phone, length(v_effective_dial)) = v_effective_dial then
    v_local_phone := substr(v_clean_phone, length(v_effective_dial) + 1);
  else
    v_local_phone := v_clean_phone;
  end if;

  select name_ar, phone_min_length, phone_max_length, phone_pattern, phone_example
    into v_country
  from public.countries
  where dial_code = v_effective_dial
  order by sort_order asc
  limit 1;

  if found then
    if length(v_local_phone) < v_country.phone_min_length
       or length(v_local_phone) > v_country.phone_max_length
       or (v_country.phone_pattern is not null and v_local_phone !~ v_country.phone_pattern) then
      raise exception 'رقم الهاتف غير صالح لدولة %. يجب أن يتكون من % أرقام مثل: %',
        v_country.name_ar,
        v_country.phone_max_length,
        coalesce(v_country.phone_example, '');
    end if;
  elsif v_clean_phone !~ '^\d{9,15}$' then
    raise exception 'يرجى إدخال رقم هاتف صحيح.';
  end if;

  v_expired := public.is_store_subscription_expired(v_store.id);

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_qty <= 0 then
      raise exception 'كمية المنتج غير صالحة.';
    end if;

    select p.id, p.name, p.price, p.currency, p.stock, p.is_active
      into v_product
    from public.products p
    where p.id = (v_item->>'product_id')::uuid
      and p.store_id = v_store.id;

    if not found or not v_product.is_active then
      raise exception 'أحد المنتجات المطلوبة غير متاح حالياً.';
    end if;

    if v_expired then
      select rn into v_product_rank from (
        select id, row_number() over (order by created_at asc, id asc) as rn
        from public.products
        where store_id = v_store.id
      ) ranked where id = v_product.id;

      if coalesce(v_product_rank, 999999) > 50 then
        raise exception 'المنتج "%" غير متاح حالياً.', v_product.name;
      end if;
    end if;

    if v_product.stock <= 0 then
      raise exception 'المنتج "%" منتهي الكمية.', v_product.name;
    end if;

    v_item_currency := case
      when v_store.currency = 'UNSPECIFIED' then coalesce(v_product.currency, 'YER')
      else v_store.currency
    end;

    v_line_total := v_product.price * v_qty;
    v_total := v_total + v_line_total;

    v_prev_curr_total := coalesce((v_totals_by_currency->>v_item_currency)::numeric, 0);
    v_totals_by_currency := jsonb_set(
      v_totals_by_currency,
      array[v_item_currency],
      to_jsonb(v_prev_curr_total + v_line_total),
      true
    );

    v_verified_items := v_verified_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'name', v_product.name,
        'price', v_product.price,
        'currency', v_item_currency,
        'quantity', v_qty,
        'line_total', v_line_total
      )
    );
  end loop;

  insert into public.customers (store_id, name, phone, address)
  values (v_store.id, v_clean_name, v_clean_phone, v_clean_address)
  on conflict (store_id, phone) do update set
    name = excluded.name,
    address = coalesce(excluded.address, public.customers.address)
  returning id into v_customer_id;

  insert into public.orders (store_id, customer_id, total, status, items, stock_deducted)
  values (v_store.id, v_customer_id, v_total, 'new', v_verified_items, false)
  returning id into v_order_id;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_code', '#' || upper(substr(replace(v_order_id::text, '-', ''), 1, 6)),
    'total', v_total,
    'currency', v_store.currency,
    'totals_by_currency', v_totals_by_currency,
    'store_name', v_store.name,
    'store_whatsapp', v_store.whatsapp,
    'customer_phone', v_clean_phone,
    'items', v_verified_items
  );
end;
$$;

-- 6. Admin RPCs

-- 6.1 Approve deposit request (updated with audit log)
create or replace function public.approve_deposit_request(
  p_deposit_id uuid,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dep record;
  v_new_sub_id uuid;
  v_cur_sub_id uuid;
  v_addon_id uuid;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  select * into v_dep
  from public.deposit_requests
  where id = p_deposit_id
  for update;

  if not found then
    raise exception 'طلب الإيداع غير موجود.';
  end if;

  if v_dep.status <> 'pending' then
    raise exception 'تمت مراجعة هذا الطلب مسبقاً.';
  end if;

  if v_dep.request_type = 'plan_upgrade' then
    update public.store_subscriptions
    set is_current = false
    where store_id = v_dep.store_id and is_current = true;

    insert into public.store_subscriptions (
      store_id, plan_id, status, starts_at, ends_at, is_current
    ) values (
      v_dep.store_id,
      v_dep.plan_id,
      'active',
      now(),
      now() + interval '1 year',
      true
    )
    returning id into v_new_sub_id;

    update public.store_product_addons
    set status = 'active'
    where store_id = v_dep.store_id and status = 'expired';

    update public.deposit_requests
    set status = 'approved',
        subscription_id = v_new_sub_id,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note)
    where id = v_dep.id;

    insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'approve_plan_upgrade',
      'deposit_request',
      v_dep.id,
      jsonb_build_object('store_id', v_dep.store_id, 'subscription_id', v_new_sub_id, 'amount', v_dep.amount, 'note', p_note)
    );

    return jsonb_build_object('status', 'approved', 'subscription_id', v_new_sub_id);

  elsif v_dep.request_type = 'extra_slots' then
    select id into v_cur_sub_id
    from public.store_subscriptions
    where store_id = v_dep.store_id and is_current = true
    limit 1;

    if v_cur_sub_id is null then
      raise exception 'لا يوجد اشتراك فعّال لهذا المتجر.';
    end if;

    insert into public.store_product_addons (
      store_id, subscription_id, deposit_request_id, slots_added, price_sar, status
    ) values (
      v_dep.store_id,
      v_cur_sub_id,
      v_dep.id,
      v_dep.requested_extra_slots,
      v_dep.amount,
      'active'
    )
    returning id into v_addon_id;

    update public.deposit_requests
    set status = 'approved',
        subscription_id = v_cur_sub_id,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note)
    where id = v_dep.id;

    insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'approve_extra_slots',
      'deposit_request',
      v_dep.id,
      jsonb_build_object('store_id', v_dep.store_id, 'addon_id', v_addon_id, 'slots_added', v_dep.requested_extra_slots, 'amount', v_dep.amount, 'note', p_note)
    );

    return jsonb_build_object('status', 'approved', 'addon_id', v_addon_id);
  end if;

  raise exception 'نوع الطلب غير معروف.';
end;
$$;

-- 6.2 Reject deposit request
create or replace function public.reject_deposit_request(
  p_deposit_id uuid,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dep record;
  v_clean_note text;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  v_clean_note := trim(coalesce(p_note, ''));
  if length(v_clean_note) < 3 then
    raise exception 'يرجى كتابة سبب الرفض بوضوح ليظهر لصاحب المتجر.';
  end if;

  select * into v_dep
  from public.deposit_requests
  where id = p_deposit_id
  for update;

  if not found then
    raise exception 'طلب الإيداع غير موجود.';
  end if;

  if v_dep.status <> 'pending' then
    raise exception 'تمت مراجعة هذا الطلب مسبقاً.';
  end if;

  update public.deposit_requests
  set status = 'rejected',
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      note = v_clean_note
  where id = v_dep.id;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'reject_deposit_request',
    'deposit_request',
    v_dep.id,
    jsonb_build_object('store_id', v_dep.store_id, 'note', v_clean_note)
  );

  return jsonb_build_object('status', 'rejected', 'id', v_dep.id);
end;
$$;

grant execute on function public.reject_deposit_request(uuid, text) to authenticated;

-- 6.3 Suspend / Reactivate store
create or replace function public.admin_set_store_status(
  p_store_id uuid,
  p_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  if p_status not in ('active', 'suspended', 'inactive') then
    raise exception 'حالة المتجر غير صالحة.';
  end if;

  v_reason := nullif(trim(coalesce(p_reason, '')), '');
  if p_status = 'suspended' and v_reason is null then
    raise exception 'يرجى كتابة سبب إيقاف المتجر.';
  end if;

  update public.stores
  set
    status = p_status,
    status_reason = case when p_status = 'active' then null else v_reason end,
    suspended_at = case when p_status = 'suspended' then now() else null end
  where id = p_store_id;

  if not found then
    raise exception 'المتجر غير موجود.';
  end if;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'set_store_status',
    'store',
    p_store_id,
    jsonb_build_object('status', p_status, 'reason', v_reason)
  );

  return jsonb_build_object('store_id', p_store_id, 'status', p_status);
end;
$$;

grant execute on function public.admin_set_store_status(uuid, text, text) to authenticated;

-- 6.4 Toggle store featured flag
create or replace function public.admin_toggle_store_featured(
  p_store_id uuid,
  p_featured boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  update public.stores
  set is_featured = coalesce(p_featured, false)
  where id = p_store_id;

  if not found then
    raise exception 'المتجر غير موجود.';
  end if;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'toggle_store_featured',
    'store',
    p_store_id,
    jsonb_build_object('is_featured', coalesce(p_featured, false))
  );

  return jsonb_build_object('store_id', p_store_id, 'is_featured', coalesce(p_featured, false));
end;
$$;

grant execute on function public.admin_toggle_store_featured(uuid, boolean) to authenticated;

-- 6.5 Admin manual subscription management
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
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  select * into v_plan from public.plans where code = p_plan_code limit 1;
  if not found then
    raise exception 'الباقة المحددة غير موجودة.';
  end if;

  if not exists (select 1 from public.stores where id = p_store_id) then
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

  if p_plan_code <> 'free' and p_status = 'active' then
    update public.store_product_addons
    set status = 'active'
    where store_id = p_store_id and status = 'expired';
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

-- 6.6 Admin grant / revoke product addon slots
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
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  if coalesce(p_slots_added, 0) <= 0 then
    raise exception 'يجب أن يكون عدد المنتجات الإضافية أكبر من صفر.';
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
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  update public.store_product_addons
  set status = 'revoked'
  where id = p_addon_id
  returning store_id into v_store_id;

  if v_store_id is null then
    raise exception 'الحزمة غير موجودة.';
  end if;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'revoke_product_addon',
    'store_product_addon',
    p_addon_id,
    jsonb_build_object('store_id', v_store_id)
  );

  return jsonb_build_object('addon_id', p_addon_id, 'status', 'revoked');
end;
$$;

grant execute on function public.admin_revoke_product_addon(uuid) to authenticated;

-- 6.7 Fast Admin Overview Stats RPC
create or replace function public.get_admin_dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_total_stores int;
  v_active_stores int;
  v_suspended_stores int;
  v_paid_stores int;
  v_expired_stores int;
  v_pending_deposits int;
  v_new_messages int;
  v_approved_revenue_sar numeric(12,2);
  v_total_products int;
  v_total_orders int;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  select count(*) into v_total_stores from public.stores;
  select count(*) into v_active_stores from public.stores where status = 'active';
  select count(*) into v_suspended_stores from public.stores where status = 'suspended';

  select count(*) into v_paid_stores
  from public.store_subscriptions ss
  join public.plans p on p.id = ss.plan_id
  where ss.is_current = true
    and p.code <> 'free'
    and ss.status = 'active'
    and (ss.ends_at is null or ss.ends_at > now());

  select count(*) into v_expired_stores
  from public.stores s
  where public.is_store_subscription_expired(s.id);

  select count(*) into v_pending_deposits from public.deposit_requests where status = 'pending';
  select count(*) into v_new_messages from public.contact_messages where status = 'new';
  select coalesce(sum(amount), 0) into v_approved_revenue_sar from public.deposit_requests where status = 'approved';
  select count(*) into v_total_products from public.products;
  select count(*) into v_total_orders from public.orders;

  return jsonb_build_object(
    'total_stores', v_total_stores,
    'active_stores', v_active_stores,
    'suspended_stores', v_suspended_stores,
    'paid_stores', v_paid_stores,
    'expired_stores', v_expired_stores,
    'pending_deposits', v_pending_deposits,
    'new_messages', v_new_messages,
    'approved_revenue_sar', v_approved_revenue_sar,
    'total_products', v_total_products,
    'total_orders', v_total_orders
  );
end;
$$;

grant execute on function public.get_admin_dashboard_stats() to authenticated;

-- 6.8 Complete Admin Stores List RPC
create or replace function public.get_admin_stores_list()
returns table (
  id uuid,
  name text,
  slug text,
  category text,
  whatsapp text,
  currency text,
  status text,
  status_reason text,
  is_featured boolean,
  created_at timestamptz,
  owner_id uuid,
  owner_name text,
  owner_email text,
  plan_code text,
  plan_name text,
  subscription_status text,
  subscription_ends_at timestamptz,
  is_expired boolean,
  effective_limit int,
  active_addon_slots int,
  products_count int,
  orders_count int,
  customers_count int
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
    s.category,
    s.whatsapp,
    s.currency,
    s.status,
    s.status_reason,
    s.is_featured,
    s.created_at,
    s.owner_id,
    coalesce(pr.full_name, '') as owner_name,
    coalesce(pr.email, '') as owner_email,
    coalesce(pl.code, 'free') as plan_code,
    coalesce(pl.name, 'الباقة المجانية') as plan_name,
    coalesce(ss.status::text, 'active') as subscription_status,
    ss.ends_at as subscription_ends_at,
    public.is_store_subscription_expired(s.id) as is_expired,
    public.get_store_effective_product_limit(s.id) as effective_limit,
    coalesce((
      select sum(a.slots_added)::int
      from public.store_product_addons a
      where a.store_id = s.id and a.status = 'active'
    ), 0) as active_addon_slots,
    (select count(*)::int from public.products p where p.store_id = s.id) as products_count,
    (select count(*)::int from public.orders o where o.store_id = s.id) as orders_count,
    (select count(*)::int from public.customers c where c.store_id = s.id) as customers_count
  from public.stores s
  left join public.profiles pr on pr.id = s.owner_id
  left join public.store_subscriptions ss on ss.store_id = s.id and ss.is_current = true
  left join public.plans pl on pl.id = ss.plan_id
  order by s.created_at desc;
end;
$$;

grant execute on function public.get_admin_stores_list() to authenticated;
