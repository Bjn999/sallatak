-- ============================================================================
-- Sallatak (سلتك) Database Update #017 (Paid Store Verification & Featured Marquee)
-- - Add featured_until timestamptz to public.stores (protected from non-admin edits)
-- - Seed configurable monthly/yearly featured pricing in public.platform_settings
-- - Extend public.deposit_requests for request_type = 'store_featured' (paid plan only)
-- - Update validate_deposit_request & approve_deposit_request for 'store_featured'
-- - Update admin_toggle_store_featured & get_admin_stores_list with featured_until
-- - Add public.get_public_featured_stores() RPC for homepage verified stores marquee
-- ============================================================================

-- 1. Add featured_until column on public.stores
alter table public.stores
  add column if not exists featured_until timestamptz;

-- Helper: check if store currently has active verified/featured status
create or replace function public.is_store_featured_active(
  p_is_featured boolean,
  p_featured_until timestamptz
)
returns boolean
language sql
stable
as $$
  select coalesce(p_is_featured, false)
     and (p_featured_until is null or p_featured_until > now());
$$;

-- 2. Protect featured_until in protect_store_admin_fields()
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
      new.featured_until := null;
      new.status := 'active';
      new.status_reason := null;
      new.suspended_at := null;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and not v_is_admin then
    if new.owner_id is distinct from old.owner_id
       or new.is_featured is distinct from old.is_featured
       or new.featured_until is distinct from old.featured_until
       or new.status is distinct from old.status
       or new.status_reason is distinct from old.status_reason
       or new.suspended_at is distinct from old.suspended_at then
      raise exception 'لا تملك صلاحية تعديل حالة المتجر أو تمييزه أو ملكيته مباشرة.';
    end if;
  end if;

  return new;
end;
$$;

-- 3. Seed configurable monthly & yearly featured pricing in platform_settings
insert into public.platform_settings (key, value)
values (
  'featured_pricing',
  jsonb_build_object(
    'monthly_price_sar', 15,
    'monthly_days', 30,
    'yearly_price_sar', 50,
    'yearly_days', 365
  )
)
on conflict (key) do nothing;

-- 4. Extend public.deposit_requests for 'store_featured'
alter table public.deposit_requests
  add column if not exists featured_period text,
  add column if not exists requested_featured_days int not null default 0;

do $$
declare
  v_conname text;
begin
  -- Replace any existing request_type check constraint cleanly
  for v_conname in
    select conname
    from pg_constraint
    where conrelid = 'public.deposit_requests'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%request_type%'
  loop
    execute format('alter table public.deposit_requests drop constraint %I', v_conname);
  end loop;

  alter table public.deposit_requests
    add constraint deposit_requests_request_type_check
    check (request_type in ('plan_upgrade', 'extra_slots', 'store_featured'));

  if not exists (
    select 1 from pg_constraint
    where conname = 'deposit_requests_featured_period_check'
      and conrelid = 'public.deposit_requests'::regclass
  ) then
    alter table public.deposit_requests
      add constraint deposit_requests_featured_period_check
      check (featured_period is null or featured_period in ('monthly', 'yearly'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'deposit_requests_requested_featured_days_check'
      and conrelid = 'public.deposit_requests'::regclass
  ) then
    alter table public.deposit_requests
      add constraint deposit_requests_requested_featured_days_check
      check (requested_featured_days >= 0);
  end if;
end $$;

-- 5. Update validate_deposit_request() trigger (paid plan only for 'store_featured')
create or replace function public.validate_deposit_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub record;
  v_plan record;
  v_pro_plan record;
  v_pricing jsonb;
  v_monthly_price numeric(10,2);
  v_monthly_days int;
  v_yearly_price numeric(10,2);
  v_yearly_days int;
begin
  if not exists (select 1 from public.stores where id = new.store_id) then
    raise exception 'المتجر غير موجود.';
  end if;

  select ss.id as sub_id, ss.plan_id, ss.status, p.code as plan_code,
         p.allows_extra_slots, p.extra_slot_size, p.extra_slot_price_sar
    into v_sub
  from public.store_subscriptions ss
  join public.plans p on p.id = ss.plan_id
  where ss.store_id = new.store_id
    and ss.is_current = true
  limit 1;

  select * into v_pro_plan from public.plans where code = 'pro_annual' limit 1;

  if new.request_type = 'plan_upgrade' then
    select * into v_plan from public.plans where id = new.plan_id;
    if not found or v_plan.price_sar <= 0 then
      raise exception 'لا يمكن رفع سند إيداع لباقة مجانية.';
    end if;
    new.amount := v_plan.price_sar;
    new.requested_extra_slots := 0;
    new.featured_period := null;
    new.requested_featured_days := 0;
    new.currency := 'SAR';
    new.subscription_id := v_sub.sub_id;

  elsif new.request_type = 'extra_slots' then
    if v_sub.sub_id is null
       or coalesce(v_sub.allows_extra_slots, false) = false
       or v_sub.status <> 'active'
       or public.is_store_subscription_expired(new.store_id) then
      raise exception 'زيادة عدد المنتجات متاحة فقط للمشتركين في الباقة المدفوعة السارية.';
    end if;
    if new.requested_extra_slots <= 0
       or (new.requested_extra_slots % coalesce(v_pro_plan.extra_slot_size, 10)) <> 0 then
      raise exception 'يجب أن تكون الزيادة من مضاعفات 10 منتجات.';
    end if;
    new.plan_id := v_sub.plan_id;
    new.subscription_id := v_sub.sub_id;
    new.featured_period := null;
    new.requested_featured_days := 0;
    new.amount := (new.requested_extra_slots / coalesce(v_pro_plan.extra_slot_size, 10))
                  * coalesce(v_pro_plan.extra_slot_price_sar, 5);
    new.currency := 'SAR';

  elsif new.request_type = 'store_featured' then
    if v_sub.sub_id is null
       or coalesce(v_sub.plan_code, 'free') = 'free'
       or v_sub.status <> 'active'
       or public.is_store_subscription_expired(new.store_id) then
      raise exception 'ميزة توثيق وتمييز المتجر متاحة فقط لمشتركي الباقة المدفوعة السارية.';
    end if;

    if coalesce(new.featured_period, '') not in ('monthly', 'yearly') then
      raise exception 'يرجى اختيار مدة التوثيق (شهري أو سنوي).';
    end if;

    select value into v_pricing
    from public.platform_settings
    where key = 'featured_pricing'
    limit 1;

    v_monthly_price := coalesce((v_pricing->>'monthly_price_sar')::numeric, 15);
    v_monthly_days := greatest(coalesce((v_pricing->>'monthly_days')::int, 30), 1);
    v_yearly_price := coalesce((v_pricing->>'yearly_price_sar')::numeric, 50);
    v_yearly_days := greatest(coalesce((v_pricing->>'yearly_days')::int, 365), 1);

    if new.featured_period = 'monthly' then
      if v_monthly_price <= 0 then
        raise exception 'باقة التوثيق الشهرية غير مفعلة حالياً.';
      end if;
      new.amount := v_monthly_price;
      new.requested_featured_days := v_monthly_days;
    else
      if v_yearly_price <= 0 then
        raise exception 'باقة التوثيق السنوية غير مفعلة حالياً.';
      end if;
      new.amount := v_yearly_price;
      new.requested_featured_days := v_yearly_days;
    end if;

    new.plan_id := v_sub.plan_id;
    new.subscription_id := v_sub.sub_id;
    new.requested_extra_slots := 0;
    new.currency := 'SAR';
  end if;

  new.status := 'pending';
  new.reviewed_by := null;
  new.reviewed_at := null;
  return new;
end;
$$;

-- 6. Update approve_deposit_request() to activate/extend store verification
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
  v_cur_featured_until timestamptz;
  v_new_featured_until timestamptz;
  v_days int;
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

  elsif v_dep.request_type = 'store_featured' then
    select featured_until into v_cur_featured_until
    from public.stores
    where id = v_dep.store_id
    for update;

    if not found then
      raise exception 'المتجر غير موجود.';
    end if;

    v_days := greatest(coalesce(v_dep.requested_featured_days, 30), 1);
    v_new_featured_until := greatest(coalesce(v_cur_featured_until, now()), now()) + make_interval(days => v_days);

    update public.stores
    set is_featured = true,
        featured_until = v_new_featured_until
    where id = v_dep.store_id;

    update public.deposit_requests
    set status = 'approved',
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note)
    where id = v_dep.id;

    insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'approve_store_featured',
      'deposit_request',
      v_dep.id,
      jsonb_build_object(
        'store_id', v_dep.store_id,
        'featured_period', v_dep.featured_period,
        'days', v_days,
        'featured_until', v_new_featured_until,
        'amount', v_dep.amount,
        'note', p_note
      )
    );

    return jsonb_build_object('status', 'approved', 'featured_until', v_new_featured_until);
  end if;

  raise exception 'نوع الطلب غير معروف.';
end;
$$;

grant execute on function public.approve_deposit_request(uuid, text) to authenticated;

-- 7. Update admin_toggle_store_featured() to support optional featured_until date
drop function if exists public.admin_toggle_store_featured(uuid, boolean);
drop function if exists public.admin_toggle_store_featured(uuid, boolean, timestamptz);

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
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  update public.stores
  set is_featured = v_featured,
      featured_until = v_until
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
    jsonb_build_object('is_featured', v_featured, 'featured_until', v_until)
  );

  return jsonb_build_object('store_id', p_store_id, 'is_featured', v_featured, 'featured_until', v_until);
end;
$$;

grant execute on function public.admin_toggle_store_featured(uuid, boolean, timestamptz) to authenticated;

-- 8. Update get_admin_stores_list() to return featured_until & is_featured_active
drop function if exists public.get_admin_stores_list();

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
  featured_until timestamptz,
  is_featured_active boolean,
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
    s.featured_until,
    public.is_store_featured_active(s.is_featured, s.featured_until) as is_featured_active,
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

-- 9. Public RPC: Get active verified/featured stores for homepage marquee
drop function if exists public.get_public_featured_stores();

create or replace function public.get_public_featured_stores()
returns table (
  id uuid,
  name text,
  slug text,
  category text,
  city text,
  description text,
  cover_image_url text,
  products_count int
)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.id,
    s.name,
    s.slug,
    s.category,
    s.city,
    s.description,
    (
      select coalesce(nullif(p.images[1], ''), p.image_url)
      from public.products p
      where p.store_id = s.id
        and p.is_active = true
        and coalesce(nullif(p.images[1], ''), p.image_url) is not null
      order by p.created_at desc
      limit 1
    ) as cover_image_url,
    (
      select count(*)::int
      from public.products p
      where p.store_id = s.id
        and p.is_active = true
        and p.stock > 0
    ) as products_count
  from public.stores s
  where s.status = 'active'
    and s.slug is not null
    and public.is_store_featured_active(s.is_featured, s.featured_until)
  order by s.featured_until desc nulls first, s.created_at desc
  limit 30;
$$;

grant execute on function public.get_public_featured_stores() to anon, authenticated;
