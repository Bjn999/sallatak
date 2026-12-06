-- ============================================================================
-- Marketly Database Update #009
-- - Separate store subscriptions into dedicated public.store_subscriptions table
-- - Separate extra product slot addons into dedicated public.store_product_addons table
-- - Migrate existing store billing data seamlessly with zero data loss
-- - Remove legacy billing columns from public.stores (plan_id, subscription_status,
--   extra_product_slots, subscription_expires_at)
-- - Auto-create free subscription on store INSERT via trigger
-- - Update all subscription helper functions, triggers, and add approve_deposit_request RPC
-- ============================================================================

-- 1. Create public.store_subscriptions
create table if not exists public.store_subscriptions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  plan_id uuid not null references public.plans(id),
  status public.subscription_status not null default 'active',
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  is_current boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists store_subscriptions_store_id_idx
  on public.store_subscriptions (store_id);

create unique index if not exists store_subscriptions_one_current_idx
  on public.store_subscriptions (store_id)
  where is_current = true;

alter table public.store_subscriptions enable row level security;

drop policy if exists "owners view own store subscriptions" on public.store_subscriptions;
create policy "owners view own store subscriptions"
on public.store_subscriptions
for select
using (
  exists (
    select 1 from public.stores s
    where s.id = store_id and s.owner_id = auth.uid()
  )
);

drop policy if exists "admins manage all store subscriptions" on public.store_subscriptions;
create policy "admins manage all store subscriptions"
on public.store_subscriptions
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

-- 2. Create public.store_product_addons
create table if not exists public.store_product_addons (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  subscription_id uuid not null references public.store_subscriptions(id) on delete cascade,
  deposit_request_id uuid references public.deposit_requests(id) on delete set null,
  slots_added int not null check (slots_added > 0),
  price_sar numeric(10,2) not null default 0 check (price_sar >= 0),
  status text not null default 'active' check (status in ('active', 'expired', 'revoked')),
  created_at timestamptz not null default now()
);

create index if not exists store_product_addons_store_id_idx
  on public.store_product_addons (store_id);

create index if not exists store_product_addons_subscription_id_idx
  on public.store_product_addons (subscription_id);

alter table public.store_product_addons enable row level security;

drop policy if exists "owners view own product addons" on public.store_product_addons;
create policy "owners view own product addons"
on public.store_product_addons
for select
using (
  exists (
    select 1 from public.stores s
    where s.id = store_id and s.owner_id = auth.uid()
  )
);

drop policy if exists "admins manage all product addons" on public.store_product_addons;
create policy "admins manage all product addons"
on public.store_product_addons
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

-- 3. Link deposit_requests to store_subscriptions (optional FK for extra_slots & renewals)
alter table public.deposit_requests
  add column if not exists subscription_id uuid references public.store_subscriptions(id) on delete set null;

-- 4. Migrate existing billing data from public.stores -> store_subscriptions & store_product_addons
do $$
declare
  v_free_plan_id uuid;
  v_has_legacy_cols boolean;
  rec record;
  v_sub_id uuid;
begin
  select id into v_free_plan_id from public.plans where code = 'free' limit 1;

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'stores'
      and column_name = 'plan_id'
  ) into v_has_legacy_cols;

  if v_has_legacy_cols then
    for rec in
      select
        s.id as store_id,
        coalesce(s.plan_id, v_free_plan_id) as plan_id,
        coalesce(s.subscription_status, 'active'::public.subscription_status) as status,
        s.created_at as starts_at,
        s.subscription_expires_at as ends_at,
        coalesce(s.extra_product_slots, 0) as extra_slots
      from public.stores s
      where not exists (
        select 1 from public.store_subscriptions ss
        where ss.store_id = s.id and ss.is_current = true
      )
    loop
      insert into public.store_subscriptions (
        store_id, plan_id, status, starts_at, ends_at, is_current
      ) values (
        rec.store_id, rec.plan_id, rec.status, rec.starts_at, rec.ends_at, true
      )
      returning id into v_sub_id;

      if rec.extra_slots > 0 then
        insert into public.store_product_addons (
          store_id, subscription_id, slots_added, price_sar, status
        ) values (
          rec.store_id,
          v_sub_id,
          rec.extra_slots,
          (rec.extra_slots / 10.0) * 5,
          case when rec.status = 'expired' then 'expired' else 'active' end
        );
      end if;
    end loop;
  else
    -- Ensure every store has a current subscription row
    insert into public.store_subscriptions (store_id, plan_id, status, starts_at, is_current)
    select s.id, v_free_plan_id, 'active', s.created_at, true
    from public.stores s
    where not exists (
      select 1 from public.store_subscriptions ss
      where ss.store_id = s.id and ss.is_current = true
    );
  end if;
end $$;

-- 5. Update helper functions to read exclusively from store_subscriptions & store_product_addons
create or replace function public.is_store_subscription_expired(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select
      ss.status = 'expired'
      or (
        coalesce(p.code, 'free') <> 'free'
        and ss.ends_at is not null
        and ss.ends_at <= now()
      )
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = p_store_id
      and ss.is_current = true
    limit 1
  ), false);
$$;

create or replace function public.get_store_effective_product_limit(p_store_id uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select
      case
        when public.is_store_subscription_expired(ss.store_id) then 50
        when coalesce(p.allows_extra_slots, false) and ss.status = 'active' then
          coalesce(p.max_products, 50) + coalesce((
            select sum(a.slots_added)
            from public.store_product_addons a
            where a.subscription_id = ss.id
              and a.status = 'active'
          ), 0)
        else
          coalesce(p.max_products, 10)
      end
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = p_store_id
      and ss.is_current = true
    limit 1
  ), 10);
$$;

-- 6. Simplify protect_store_admin_fields() & auto-create free subscription on new store INSERT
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
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and not v_is_admin then
    if new.owner_id is distinct from old.owner_id
       or new.is_featured is distinct from old.is_featured then
      raise exception 'لا تملك صلاحية تعديل ملكية المتجر أو تمييزه مباشرة.';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.create_default_store_subscription()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_free_plan_id uuid;
begin
  select id into v_free_plan_id from public.plans where code = 'free' limit 1;
  if v_free_plan_id is not null then
    insert into public.store_subscriptions (
      store_id, plan_id, status, starts_at, ends_at, is_current
    ) values (
      new.id, v_free_plan_id, 'active', now(), null, true
    )
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_create_default_store_subscription on public.stores;
create trigger trg_create_default_store_subscription
after insert on public.stores
for each row execute procedure public.create_default_store_subscription();

-- 7. Update validate_deposit_request() to read current subscription from store_subscriptions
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
    new.currency := 'SAR';
    new.subscription_id := v_sub.sub_id;
  elsif new.request_type = 'extra_slots' then
    if not found or v_sub.sub_id is null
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
    new.amount := (new.requested_extra_slots / coalesce(v_pro_plan.extra_slot_size, 10))
                  * coalesce(v_pro_plan.extra_slot_price_sar, 5);
    new.currency := 'SAR';
  end if;

  new.status := 'pending';
  new.reviewed_by := null;
  new.reviewed_at := null;
  return new;
end;
$$;

-- 8. Admin Helper RPC: atomically approve a deposit request (creates subscription or product addon)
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
  v_is_admin boolean := false;
  v_dep record;
  v_new_sub_id uuid;
  v_cur_sub_id uuid;
  v_addon_id uuid;
begin
  if auth.uid() is not null then
    select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin')
      into v_is_admin;
  else
    v_is_admin := true;
  end if;

  if not v_is_admin then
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
    -- Archive previous current subscription
    update public.store_subscriptions
    set is_current = false
    where store_id = v_dep.store_id and is_current = true;

    -- Create fresh 1-year paid subscription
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

    update public.deposit_requests
    set status = 'approved',
        subscription_id = v_new_sub_id,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        note = coalesce(nullif(trim(coalesce(p_note, '')), ''), note)
    where id = v_dep.id;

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

    return jsonb_build_object('status', 'approved', 'addon_id', v_addon_id);
  end if;

  raise exception 'نوع الطلب غير معروف.';
end;
$$;

grant execute on function public.approve_deposit_request(uuid, text) to authenticated;

-- 9. Drop legacy billing columns from public.stores (stores is now pure store identity!)
alter table public.stores drop constraint if exists stores_extra_slots_check;
alter table public.stores drop column if exists plan_id;
alter table public.stores drop column if exists subscription_status;
alter table public.stores drop column if exists extra_product_slots;
alter table public.stores drop column if exists subscription_expires_at;
