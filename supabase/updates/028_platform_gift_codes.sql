-- ============================================================================
-- Sallatak (سلتك) Database Update #028
-- Platform Gift Codes & Vouchers (Admin -> Stores | B2B)
--
-- Features:
--   1. Four reward types:
--      - plan_activation  : Instant activation / cumulative stacking extension of a paid plan (e.g. 30 / 90 / 365 days)
--      - extra_slots      : Instant permanent extra product slots (+10 / +20 / ...)
--      - store_featured   : Instant activation / cumulative stacking extension of store verification
--      - deposit_discount : Percentage (%) or fixed (SAR) discount applied to deposit_requests
--   2. Cumulative stacking (Extension) for both gift-code activations AND paid plan_upgrade deposits
--   3. Safe reservation lifecycle for deposit_discount:
--      - reserved on deposit INSERT -> applied on approve_deposit_request -> released on reject_deposit_request
--   4. Single unified preview_platform_gift_code RPC powering conflict-free UX in Settings & UnifiedDepositModal
--   5. Full Admin RPCs (single/batch generation, revocation, listing with redemptions) + admin_audit_logs
-- ============================================================================

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. UTILITY FUNCTIONS
-- ============================================================================

create or replace function public.normalize_gift_code(p_code text)
returns text
language plpgsql
immutable
as $$
declare
  v_clean text;
begin
  v_clean := coalesce(p_code, '');
  v_clean := translate(v_clean, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  v_clean := upper(regexp_replace(v_clean, '\s+', '', 'g'));
  return v_clean;
end;
$$;

create or replace function public.generate_platform_gift_code(p_prefix text default 'GIFT')
returns text
language plpgsql
set search_path = public, extensions
as $$
declare
  chars constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_prefix text;
  v_bytes bytea;
  v_part1 text := '';
  v_part2 text := '';
  i int;
  byte_val int;
begin
  v_prefix := upper(regexp_replace(coalesce(p_prefix, 'GIFT'), '[^A-Za-z0-9]', '', 'g'));
  if v_prefix = '' then
    v_prefix := 'GIFT';
  end if;
  v_prefix := left(v_prefix, 6);

  v_bytes := gen_random_bytes(8);

  for i in 0..3 loop
    byte_val := get_byte(v_bytes, i);
    v_part1 := v_part1 || substr(chars, (byte_val % length(chars)) + 1, 1);
  end loop;

  for i in 4..7 loop
    byte_val := get_byte(v_bytes, i);
    v_part2 := v_part2 || substr(chars, (byte_val % length(chars)) + 1, 1);
  end loop;

  return v_prefix || '-' || v_part1 || '-' || v_part2;
end;
$$;

-- Shared verification eligibility checker (reused by deposits, preview, and gift redemption)
create or replace function public.check_store_featured_eligibility(p_store_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_store record;
  v_sub record;
  v_pricing jsonb;
  v_min_age_days int;
  v_min_completed_orders int;
  v_min_available_products int;
  v_require_profile boolean;
  v_store_age_days int;
  v_completed_orders int;
  v_available_products int;
  v_missing text[] := array[]::text[];
begin
  select id, status, created_at, logo_url, description, city, address, working_hours, whatsapp
    into v_store
  from public.stores
  where id = p_store_id
  limit 1;

  if not found then
    return 'المتجر غير موجود.';
  end if;

  if coalesce(v_store.status, 'active') <> 'active' then
    return 'لا يمكن توثيق متجر غير نشط أو موقوف.';
  end if;

  select ss.id as sub_id, ss.status, p.code as plan_code
    into v_sub
  from public.store_subscriptions ss
  join public.plans p on p.id = ss.plan_id
  where ss.store_id = p_store_id
    and ss.is_current = true
  limit 1;

  if v_sub.sub_id is null
     or coalesce(v_sub.plan_code, 'free') = 'free'
     or v_sub.status <> 'active'
     or public.is_store_subscription_expired(p_store_id) then
    return 'ميزة توثيق وتمييز المتجر متاحة فقط لمشتركي الباقة الاحترافية السارية.';
  end if;

  select value into v_pricing
  from public.platform_settings
  where key = 'featured_pricing'
  limit 1;

  v_min_age_days := greatest(coalesce((v_pricing->>'min_store_age_days')::int, 30), 0);
  v_min_completed_orders := greatest(coalesce((v_pricing->>'min_completed_orders')::int, 10), 0);
  v_min_available_products := greatest(coalesce((v_pricing->>'min_available_products')::int, 5), 0);
  v_require_profile := coalesce((v_pricing->>'require_complete_profile')::boolean, true);

  if v_min_age_days > 0 then
    v_store_age_days := greatest(floor(extract(epoch from (now() - v_store.created_at)) / 86400)::int, 0);
    if v_store_age_days < v_min_age_days then
      return format('يجب أن يمر %s يوماً على الأقل منذ إنشاء المتجر للتأهل للتوثيق (مر %s يوماً حتى الآن).', v_min_age_days, v_store_age_days);
    end if;
  end if;

  if v_min_completed_orders > 0 then
    select count(*)::int into v_completed_orders
    from public.orders
    where store_id = p_store_id
      and status = 'completed';

    if v_completed_orders < v_min_completed_orders then
      return format('يجب إكمال %s طلبات على الأقل للتأهل للتوثيق (لديك %s طلب مكتمل حالياً).', v_min_completed_orders, v_completed_orders);
    end if;
  end if;

  if v_min_available_products > 0 then
    select count(*)::int into v_available_products
    from public.products
    where store_id = p_store_id
      and coalesce(stock, 0) > 0;

    if v_available_products < v_min_available_products then
      return format('يجب توفر %s منتجات متاحة في المخزون على الأقل للتأهل للتوثيق (لديك %s منتج متوفر حالياً).', v_min_available_products, v_available_products);
    end if;
  end if;

  if v_require_profile then
    if nullif(trim(coalesce(v_store.logo_url, '')), '') is null then
      v_missing := array_append(v_missing, 'شعار المتجر');
    end if;
    if length(trim(coalesce(v_store.description, ''))) < 10 then
      v_missing := array_append(v_missing, 'وصف واضح للمتجر');
    end if;
    if nullif(trim(coalesce(v_store.city, '')), '') is null then
      v_missing := array_append(v_missing, 'المدينة');
    end if;
    if nullif(trim(coalesce(v_store.address, '')), '') is null then
      v_missing := array_append(v_missing, 'العنوان التفصيلي');
    end if;
    if nullif(trim(coalesce(v_store.working_hours, '')), '') is null then
      v_missing := array_append(v_missing, 'ساعات العمل');
    end if;
    if nullif(trim(coalesce(v_store.whatsapp, '')), '') is null then
      v_missing := array_append(v_missing, 'رقم التواصل');
    end if;

    if array_length(v_missing, 1) > 0 then
      return format('يرجى استكمال هوية وبيانات المتجر أولاً للتأهل للتوثيق: %s.', array_to_string(v_missing, '، '));
    end if;
  end if;

  return null;
end;
$$;

-- ============================================================================
-- 2. CORE TABLES & INDEXES
-- ============================================================================

create table if not exists public.platform_gift_codes (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  batch_name text,
  reward_type text not null check (
    reward_type in ('plan_activation', 'extra_slots', 'store_featured', 'deposit_discount')
  ),
  plan_id uuid references public.plans(id) on delete set null,
  duration_days int check (duration_days is null or duration_days > 0),
  extra_slots int check (extra_slots is null or extra_slots > 0),
  discount_type text check (discount_type is null or discount_type in ('percent', 'fixed_sar')),
  discount_value numeric(10,2) check (discount_value is null or discount_value > 0),
  max_discount_sar numeric(10,2) check (max_discount_sar is null or max_discount_sar > 0),
  applicable_request_types text[] not null default array['plan_upgrade', 'extra_slots', 'store_featured']::text[],
  bypass_eligibility boolean not null default false,
  max_uses int not null default 1 check (max_uses > 0),
  used_count int not null default 0 check (used_count >= 0 and used_count <= max_uses),
  assigned_store_id uuid references public.stores(id) on delete set null,
  expires_at timestamptz,
  status text not null default 'active' check (status in ('active', 'depleted', 'revoked')),
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_gift_codes_reward_payload_check check (
    (reward_type = 'plan_activation' and duration_days is not null and duration_days > 0)
    or (reward_type = 'extra_slots' and extra_slots is not null and extra_slots > 0)
    or (reward_type = 'store_featured' and duration_days is not null and duration_days > 0)
    or (
      reward_type = 'deposit_discount'
      and discount_type in ('percent', 'fixed_sar')
      and discount_value is not null
      and discount_value > 0
      and (discount_type <> 'percent' or discount_value <= 95)
    )
  )
);

create index if not exists platform_gift_codes_status_created_idx
  on public.platform_gift_codes (status, created_at desc);

create index if not exists platform_gift_codes_batch_idx
  on public.platform_gift_codes (batch_name)
  where batch_name is not null;

create index if not exists platform_gift_codes_assigned_store_idx
  on public.platform_gift_codes (assigned_store_id)
  where assigned_store_id is not null;

create table if not exists public.platform_gift_code_redemptions (
  id uuid primary key default gen_random_uuid(),
  gift_code_id uuid not null references public.platform_gift_codes(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  redeemed_by uuid references public.profiles(id) on delete set null,
  status text not null default 'applied' check (status in ('reserved', 'applied', 'released')),
  deposit_request_id uuid references public.deposit_requests(id) on delete set null,
  subscription_id uuid references public.store_subscriptions(id) on delete set null,
  addon_id uuid references public.store_product_addons(id) on delete set null,
  discount_applied_sar numeric(10,2) not null default 0 check (discount_applied_sar >= 0),
  details jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists platform_gift_redemptions_code_idx
  on public.platform_gift_code_redemptions (gift_code_id, created_at desc);

create index if not exists platform_gift_redemptions_store_idx
  on public.platform_gift_code_redemptions (store_id, created_at desc);

create index if not exists platform_gift_redemptions_deposit_idx
  on public.platform_gift_code_redemptions (deposit_request_id)
  where deposit_request_id is not null;

create unique index if not exists platform_gift_redemptions_one_per_store_idx
  on public.platform_gift_code_redemptions (gift_code_id, store_id)
  where status in ('reserved', 'applied');

-- Extend deposit_requests with discount tracking columns
alter table public.deposit_requests
  add column if not exists gift_code_id uuid references public.platform_gift_codes(id) on delete set null,
  add column if not exists gift_code text,
  add column if not exists original_amount numeric(10,2),
  add column if not exists discount_amount numeric(10,2) not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'deposit_requests_discount_amount_check'
      and conrelid = 'public.deposit_requests'::regclass
  ) then
    alter table public.deposit_requests
      add constraint deposit_requests_discount_amount_check
      check (discount_amount >= 0);
  end if;
end $$;

-- ============================================================================
-- 3. RLS POLICIES
-- ============================================================================

alter table public.platform_gift_codes enable row level security;
alter table public.platform_gift_code_redemptions enable row level security;

drop policy if exists "admins manage platform gift codes" on public.platform_gift_codes;
create policy "admins manage platform gift codes"
on public.platform_gift_codes
for all
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "admins manage platform gift redemptions" on public.platform_gift_code_redemptions;
create policy "admins manage platform gift redemptions"
on public.platform_gift_code_redemptions
for all
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "owners view own store gift redemptions" on public.platform_gift_code_redemptions;
create policy "owners view own store gift redemptions"
on public.platform_gift_code_redemptions
for select
using (
  exists (
    select 1 from public.stores s
    where s.id = store_id and s.owner_id = auth.uid()
  )
);

-- ============================================================================
-- 4. DEPOSIT REQUEST TRIGGERS & APPROVAL / REJECTION WITH DISCOUNT + STACKING
-- ============================================================================

create or replace function public.validate_deposit_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store record;
  v_sub record;
  v_plan record;
  v_pro_plan record;
  v_pricing jsonb;
  v_monthly_price numeric(10,2);
  v_monthly_days int;
  v_yearly_price numeric(10,2);
  v_yearly_days int;
  v_elig_error text;
  v_base_amount numeric(10,2);
  v_clean_code text;
  v_code record;
  v_discount numeric(10,2) := 0;
  v_final_amount numeric(10,2);
begin
  select id, status
    into v_store
  from public.stores
  where id = new.store_id
  limit 1;

  if not found then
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
    v_base_amount := v_plan.price_sar;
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
      raise exception 'زيادة عدد المنتجات متاحة فقط للمشتركين في الباقة الاحترافية السارية.';
    end if;
    if new.requested_extra_slots <= 0
       or (new.requested_extra_slots % coalesce(v_pro_plan.extra_slot_size, 10)) <> 0 then
      raise exception 'يجب أن تكون الزيادة من مضاعفات % منتجات.', coalesce(v_pro_plan.extra_slot_size, 10);
    end if;
    new.plan_id := v_sub.plan_id;
    new.subscription_id := v_sub.sub_id;
    new.featured_period := null;
    new.requested_featured_days := 0;
    v_base_amount := (new.requested_extra_slots / coalesce(v_pro_plan.extra_slot_size, 10))
                     * coalesce(v_pro_plan.extra_slot_price_sar, 5);
    new.currency := 'SAR';

  elsif new.request_type = 'store_featured' then
    v_elig_error := public.check_store_featured_eligibility(new.store_id);
    if v_elig_error is not null then
      raise exception '%', v_elig_error;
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
      v_base_amount := v_monthly_price;
      new.requested_featured_days := v_monthly_days;
    else
      if v_yearly_price <= 0 then
        raise exception 'باقة التوثيق السنوية غير مفعلة حالياً.';
      end if;
      v_base_amount := v_yearly_price;
      new.requested_featured_days := v_yearly_days;
    end if;

    new.plan_id := v_sub.plan_id;
    new.subscription_id := v_sub.sub_id;
    new.requested_extra_slots := 0;
    new.currency := 'SAR';
  else
    raise exception 'نوع طلب الإيداع غير معروف.';
  end if;

  -- Reset discount fields before optional code validation
  new.original_amount := v_base_amount;
  new.discount_amount := 0;
  new.gift_code_id := null;
  v_clean_code := public.normalize_gift_code(new.gift_code);

  if v_clean_code <> '' then
    select * into v_code
    from public.platform_gift_codes
    where code = v_clean_code
    for update;

    if not found then
      raise exception 'كود الخصم غير موجود أو غير صحيح.';
    end if;

    if v_code.reward_type <> 'deposit_discount' then
      raise exception 'هذا الكود هو بطاقة تفعيل فورية وليس كود خصم على السند؛ يمكنك تفعيله مباشرة بدون رفع سند.';
    end if;

    if v_code.status = 'revoked' then
      raise exception 'تم إيقاف هذا الكود من قِبل الإدارة.';
    end if;

    if v_code.expires_at is not null and v_code.expires_at <= now() then
      raise exception 'انتهت صلاحية هذا الكود.';
    end if;

    if v_code.status = 'depleted' or v_code.used_count >= v_code.max_uses then
      raise exception 'تم استنفاد الحد الأقصى لاستخدام هذا الكود.';
    end if;

    if v_code.assigned_store_id is not null and v_code.assigned_store_id <> new.store_id then
      raise exception 'هذا الكود مخصص لمتجر آخر ولا يمكن استخدامه هنا.';
    end if;

    if not (new.request_type = any(coalesce(v_code.applicable_request_types, array[]::text[]))) then
      raise exception 'هذا الكود غير مخصص لهذا النوع من الطلبات.';
    end if;

    if exists (
      select 1
      from public.platform_gift_code_redemptions r
      where r.gift_code_id = v_code.id
        and r.store_id = new.store_id
        and r.status in ('reserved', 'applied')
    ) then
      raise exception 'سبق أن استخدم متجرك هذا الكود أو لديه طلب معلق به بالفعل.';
    end if;

    if v_code.discount_type = 'percent' then
      v_discount := round((v_base_amount * v_code.discount_value) / 100.0, 2);
      if v_code.max_discount_sar is not null and v_discount > v_code.max_discount_sar then
        v_discount := v_code.max_discount_sar;
      end if;
    else
      v_discount := round(v_code.discount_value, 2);
    end if;

    v_final_amount := round(v_base_amount - v_discount, 2);
    if v_discount <= 0 or v_final_amount < 1 then
      raise exception 'قيمة هذا الخصم تساوي أو تتجاوز مبلغ الطلب؛ لا ينطبق على هذا الطلب.';
    end if;

    new.gift_code_id := v_code.id;
    new.gift_code := v_code.code;
    new.discount_amount := v_discount;
    new.amount := v_final_amount;
  else
    new.gift_code := null;
    new.amount := v_base_amount;
  end if;

  new.status := 'pending';
  new.reviewed_by := null;
  new.reviewed_at := null;
  return new;
end;
$$;

-- Reserve the discount code atomically right after deposit_requests INSERT succeeds
create or replace function public.trg_fn_reserve_deposit_gift_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code record;
begin
  if new.gift_code_id is null then
    return new;
  end if;

  select * into v_code
  from public.platform_gift_codes
  where id = new.gift_code_id
  for update;

  if not found or v_code.used_count >= v_code.max_uses then
    raise exception 'تعذر حجز كود الخصم؛ ربما تم استنفاده للتو.';
  end if;

  update public.platform_gift_codes
  set used_count = used_count + 1,
      status = case when used_count + 1 >= max_uses then 'depleted' else status end,
      updated_at = now()
  where id = v_code.id;

  insert into public.platform_gift_code_redemptions (
    gift_code_id,
    store_id,
    redeemed_by,
    status,
    deposit_request_id,
    discount_applied_sar,
    details
  ) values (
    v_code.id,
    new.store_id,
    auth.uid(),
    'reserved',
    new.id,
    coalesce(new.discount_amount, 0),
    jsonb_build_object(
      'request_type', new.request_type,
      'original_amount', new.original_amount,
      'discount_amount', new.discount_amount,
      'final_amount', new.amount
    )
  );

  return new;
end;
$$;

drop trigger if exists trg_reserve_deposit_gift_code on public.deposit_requests;
create trigger trg_reserve_deposit_gift_code
after insert on public.deposit_requests
for each row execute procedure public.trg_fn_reserve_deposit_gift_code();

-- Update approve_deposit_request: cumulative stacking on plan_upgrade + mark discount redemption applied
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
  v_cur_sub record;
  v_base_end timestamptz;
  v_new_end timestamptz;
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
    -- Check current subscription for cumulative stacking extension
    select ss.id, ss.status, ss.ends_at, p.code as plan_code
      into v_cur_sub
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = v_dep.store_id
      and ss.is_current = true
    limit 1
    for update of ss;

    if v_cur_sub.id is not null
       and coalesce(v_cur_sub.plan_code, 'free') <> 'free'
       and v_cur_sub.status = 'active'
       and v_cur_sub.ends_at is not null
       and v_cur_sub.ends_at > now() then
      v_base_end := v_cur_sub.ends_at;
    else
      v_base_end := now();
    end if;

    v_new_end := v_base_end + interval '1 year';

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
      v_new_end,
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

    if v_dep.gift_code_id is not null then
      update public.platform_gift_code_redemptions
      set status = 'applied',
          subscription_id = v_new_sub_id,
          updated_at = now()
      where deposit_request_id = v_dep.id
        and status = 'reserved';
    end if;

    insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'approve_plan_upgrade',
      'deposit_request',
      v_dep.id,
      jsonb_build_object(
        'store_id', v_dep.store_id,
        'subscription_id', v_new_sub_id,
        'ends_at', v_new_end,
        'amount', v_dep.amount,
        'original_amount', v_dep.original_amount,
        'discount_amount', v_dep.discount_amount,
        'gift_code', v_dep.gift_code,
        'note', p_note
      )
    );

    return jsonb_build_object('status', 'approved', 'subscription_id', v_new_sub_id, 'ends_at', v_new_end);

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

    if v_dep.gift_code_id is not null then
      update public.platform_gift_code_redemptions
      set status = 'applied',
          addon_id = v_addon_id,
          updated_at = now()
      where deposit_request_id = v_dep.id
        and status = 'reserved';
    end if;

    insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
    values (
      auth.uid(),
      'approve_extra_slots',
      'deposit_request',
      v_dep.id,
      jsonb_build_object(
        'store_id', v_dep.store_id,
        'addon_id', v_addon_id,
        'slots_added', v_dep.requested_extra_slots,
        'amount', v_dep.amount,
        'original_amount', v_dep.original_amount,
        'discount_amount', v_dep.discount_amount,
        'gift_code', v_dep.gift_code,
        'note', p_note
      )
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

    if v_dep.gift_code_id is not null then
      update public.platform_gift_code_redemptions
      set status = 'applied',
          updated_at = now()
      where deposit_request_id = v_dep.id
        and status = 'reserved';
    end if;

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
        'original_amount', v_dep.original_amount,
        'discount_amount', v_dep.discount_amount,
        'gift_code', v_dep.gift_code,
        'note', p_note
      )
    );

    return jsonb_build_object('status', 'approved', 'featured_until', v_new_featured_until);
  end if;

  raise exception 'نوع الطلب غير معروف.';
end;
$$;

grant execute on function public.approve_deposit_request(uuid, text) to authenticated;

-- Update reject_deposit_request: release reserved gift code so merchant can retry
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
  v_released_count int := 0;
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

  if v_dep.gift_code_id is not null then
    update public.platform_gift_code_redemptions
    set status = 'released',
        updated_at = now()
    where deposit_request_id = v_dep.id
      and status = 'reserved';

    get diagnostics v_released_count = row_count;

    if v_released_count > 0 then
      update public.platform_gift_codes
      set used_count = greatest(used_count - 1, 0),
          status = case when status = 'depleted' then 'active' else status end,
          updated_at = now()
      where id = v_dep.gift_code_id;
    end if;
  end if;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'reject_deposit_request',
    'deposit_request',
    v_dep.id,
    jsonb_build_object(
      'store_id', v_dep.store_id,
      'note', v_clean_note,
      'gift_code', v_dep.gift_code,
      'gift_code_released', v_released_count > 0
    )
  );

  return jsonb_build_object(
    'status', 'rejected',
    'id', v_dep.id,
    'gift_code_released', v_released_count > 0
  );
end;
$$;

grant execute on function public.reject_deposit_request(uuid, text) to authenticated;

-- ============================================================================
-- 5. MERCHANT RPCs: PREVIEW & INSTANT REDEEM
-- ============================================================================

create or replace function public.preview_platform_gift_code(
  p_store_id uuid,
  p_code text,
  p_request_type text default null,
  p_base_amount numeric default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_store record;
  v_sub record;
  v_clean_code text;
  v_code record;
  v_target_plan record;
  v_base_end timestamptz;
  v_projected_end timestamptz;
  v_is_extension boolean := false;
  v_eligible boolean := true;
  v_ineligible_reason text := null;
  v_current_limit int;
  v_discount numeric(10,2) := 0;
  v_final_amount numeric(10,2) := null;
  v_matches_request boolean := true;
  v_mismatch_reason text := null;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً.';
  end if;

  select s.id, s.owner_id, s.status, s.is_featured, s.featured_until
    into v_store
  from public.stores s
  where s.id = p_store_id
  limit 1;

  if not found or (v_store.owner_id <> auth.uid() and not public.is_admin()) then
    raise exception 'لا تملك صلاحية الوصول إلى هذا المتجر.';
  end if;

  v_clean_code := public.normalize_gift_code(p_code);
  if length(v_clean_code) < 3 then
    raise exception 'يرجى إدخال كود صحيح.';
  end if;

  select * into v_code
  from public.platform_gift_codes
  where code = v_clean_code
  limit 1;

  if not found then
    raise exception 'الكود غير موجود أو غير صحيح. تأكد من كتابته بشكل سليم.';
  end if;

  if v_code.status = 'revoked' then
    raise exception 'تم إيقاف هذا الكود من قِبل الإدارة.';
  end if;

  if v_code.expires_at is not null and v_code.expires_at <= now() then
    raise exception 'انتهت صلاحية هذا الكود.';
  end if;

  if v_code.status = 'depleted' or v_code.used_count >= v_code.max_uses then
    raise exception 'تم استنفاد الحد الأقصى لاستخدام هذا الكود.';
  end if;

  if v_code.assigned_store_id is not null and v_code.assigned_store_id <> p_store_id then
    raise exception 'هذا الكود مخصص لمتجر آخر ولا يمكن استخدامه هنا.';
  end if;

  if exists (
    select 1
    from public.platform_gift_code_redemptions r
    where r.gift_code_id = v_code.id
      and r.store_id = p_store_id
      and r.status in ('reserved', 'applied')
  ) then
    raise exception 'سبق أن استخدم متجرك هذا الكود بالفعل.';
  end if;

  select ss.id as sub_id, ss.plan_id, ss.status, ss.ends_at,
         p.code as plan_code, p.name as plan_name, p.allows_extra_slots
    into v_sub
  from public.store_subscriptions ss
  join public.plans p on p.id = ss.plan_id
  where ss.store_id = p_store_id
    and ss.is_current = true
  limit 1;

  if v_code.reward_type = 'plan_activation' then
    select * into v_target_plan
    from public.plans
    where id = v_code.plan_id
    limit 1;

    if not found then
      select * into v_target_plan from public.plans where code = 'pro_annual' limit 1;
    end if;

    if v_sub.sub_id is not null
       and coalesce(v_sub.plan_code, 'free') <> 'free'
       and v_sub.status = 'active'
       and v_sub.ends_at is not null
       and v_sub.ends_at > now() then
      v_base_end := v_sub.ends_at;
      v_is_extension := true;
    else
      v_base_end := now();
      v_is_extension := false;
    end if;

    v_projected_end := v_base_end + make_interval(days => v_code.duration_days);

    return jsonb_build_object(
      'valid', true,
      'code', v_code.code,
      'reward_type', v_code.reward_type,
      'plan_id', v_target_plan.id,
      'plan_code', v_target_plan.code,
      'plan_name', coalesce(v_target_plan.name, 'الباقة الاحترافية (سنوية)'),
      'duration_days', v_code.duration_days,
      'current_ends_at', v_sub.ends_at,
      'projected_ends_at', v_projected_end,
      'is_extension', v_is_extension,
      'eligible', true,
      'ineligible_reason', null,
      'expires_at', v_code.expires_at
    );

  elsif v_code.reward_type = 'extra_slots' then
    v_current_limit := public.get_store_effective_product_limit(p_store_id);

    if v_sub.sub_id is null
       or coalesce(v_sub.allows_extra_slots, false) = false
       or v_sub.status <> 'active'
       or public.is_store_subscription_expired(p_store_id) then
      v_eligible := false;
      v_ineligible_reason := 'تفعيل حصص المنتجات الإضافية متاح فقط للمشتركين في الباقة الاحترافية السارية.';
    end if;

    return jsonb_build_object(
      'valid', true,
      'code', v_code.code,
      'reward_type', v_code.reward_type,
      'extra_slots', v_code.extra_slots,
      'current_limit', v_current_limit,
      'projected_limit', v_current_limit + v_code.extra_slots,
      'eligible', v_eligible,
      'ineligible_reason', v_ineligible_reason,
      'expires_at', v_code.expires_at
    );

  elsif v_code.reward_type = 'store_featured' then
    if coalesce(v_store.status, 'active') <> 'active' then
      v_eligible := false;
      v_ineligible_reason := 'لا يمكن توثيق متجر غير نشط أو موقوف.';
    elsif not coalesce(v_code.bypass_eligibility, false) then
      v_ineligible_reason := public.check_store_featured_eligibility(p_store_id);
      v_eligible := (v_ineligible_reason is null);
    end if;

    if public.is_store_featured_active(v_store.is_featured, v_store.featured_until)
       and v_store.featured_until is not null
       and v_store.featured_until > now() then
      v_base_end := v_store.featured_until;
      v_is_extension := true;
    else
      v_base_end := now();
      v_is_extension := false;
    end if;

    v_projected_end := v_base_end + make_interval(days => v_code.duration_days);

    return jsonb_build_object(
      'valid', true,
      'code', v_code.code,
      'reward_type', v_code.reward_type,
      'duration_days', v_code.duration_days,
      'bypass_eligibility', coalesce(v_code.bypass_eligibility, false),
      'current_featured_until', v_store.featured_until,
      'projected_featured_until', v_projected_end,
      'is_extension', v_is_extension,
      'eligible', v_eligible,
      'ineligible_reason', v_ineligible_reason,
      'expires_at', v_code.expires_at
    );

  elsif v_code.reward_type = 'deposit_discount' then
    if p_request_type is not null then
      if not (p_request_type = any(coalesce(v_code.applicable_request_types, array[]::text[]))) then
        v_matches_request := false;
        v_mismatch_reason := 'هذا الكود غير مخصص لهذا النوع من الطلبات.';
      elsif p_base_amount is not null and p_base_amount > 0 then
        if v_code.discount_type = 'percent' then
          v_discount := round((p_base_amount * v_code.discount_value) / 100.0, 2);
          if v_code.max_discount_sar is not null and v_discount > v_code.max_discount_sar then
            v_discount := v_code.max_discount_sar;
          end if;
        else
          v_discount := round(v_code.discount_value, 2);
        end if;

        v_final_amount := round(p_base_amount - v_discount, 2);
        if v_discount <= 0 or v_final_amount < 1 then
          v_matches_request := false;
          v_mismatch_reason := 'قيمة هذا الخصم تساوي أو تتجاوز مبلغ الطلب؛ لا ينطبق على هذا الطلب.';
          v_discount := 0;
          v_final_amount := p_base_amount;
        end if;
      end if;
    end if;

    return jsonb_build_object(
      'valid', true,
      'code', v_code.code,
      'reward_type', v_code.reward_type,
      'discount_type', v_code.discount_type,
      'discount_value', v_code.discount_value,
      'max_discount_sar', v_code.max_discount_sar,
      'applicable_request_types', coalesce(v_code.applicable_request_types, array[]::text[]),
      'matches_request_type', v_matches_request,
      'mismatch_reason', v_mismatch_reason,
      'base_amount', p_base_amount,
      'discount_amount', v_discount,
      'final_amount', v_final_amount,
      'eligible', true,
      'ineligible_reason', null,
      'expires_at', v_code.expires_at
    );
  end if;

  raise exception 'نوع الكود غير معروف.';
end;
$$;

grant execute on function public.preview_platform_gift_code(uuid, text, text, numeric) to authenticated;

create or replace function public.redeem_platform_gift_code(
  p_store_id uuid,
  p_code text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store record;
  v_sub record;
  v_clean_code text;
  v_code record;
  v_target_plan record;
  v_base_end timestamptz;
  v_new_end timestamptz;
  v_new_sub_id uuid;
  v_addon_id uuid;
  v_elig_error text;
  v_prev_featured_until timestamptz;
  v_new_featured_until timestamptz;
  v_message text;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً.';
  end if;

  select s.id, s.name, s.owner_id, s.status, s.is_featured, s.featured_until
    into v_store
  from public.stores s
  where s.id = p_store_id
  for update;

  if not found or (v_store.owner_id <> auth.uid() and not public.is_admin()) then
    raise exception 'لا تملك صلاحية تفعيل كود لهذا المتجر.';
  end if;

  v_clean_code := public.normalize_gift_code(p_code);
  if length(v_clean_code) < 3 then
    raise exception 'يرجى إدخال كود صحيح.';
  end if;

  select * into v_code
  from public.platform_gift_codes
  where code = v_clean_code
  for update;

  if not found then
    raise exception 'الكود غير موجود أو غير صحيح.';
  end if;

  if v_code.reward_type = 'deposit_discount' then
    raise exception 'هذا الكود هو كود خصم على الإيداع؛ استخدمه عند رفع سند الإيداع لتخفيض المبلغ.';
  end if;

  if v_code.status = 'revoked' then
    raise exception 'تم إيقاف هذا الكود من قِبل الإدارة.';
  end if;

  if v_code.expires_at is not null and v_code.expires_at <= now() then
    raise exception 'انتهت صلاحية هذا الكود.';
  end if;

  if v_code.status = 'depleted' or v_code.used_count >= v_code.max_uses then
    raise exception 'تم استنفاد الحد الأقصى لاستخدام هذا الكود.';
  end if;

  if v_code.assigned_store_id is not null and v_code.assigned_store_id <> p_store_id then
    raise exception 'هذا الكود مخصص لمتجر آخر ولا يمكن استخدامه هنا.';
  end if;

  if exists (
    select 1
    from public.platform_gift_code_redemptions r
    where r.gift_code_id = v_code.id
      and r.store_id = p_store_id
      and r.status in ('reserved', 'applied')
  ) then
    raise exception 'سبق أن استخدم متجرك هذا الكود بالفعل.';
  end if;

  select ss.id as sub_id, ss.plan_id, ss.status, ss.ends_at,
         p.code as plan_code, p.name as plan_name, p.allows_extra_slots
    into v_sub
  from public.store_subscriptions ss
  join public.plans p on p.id = ss.plan_id
  where ss.store_id = p_store_id
    and ss.is_current = true
  limit 1
  for update of ss;

  if v_code.reward_type = 'plan_activation' then
    select * into v_target_plan
    from public.plans
    where id = v_code.plan_id
    limit 1;

    if not found then
      select * into v_target_plan from public.plans where code = 'pro_annual' limit 1;
    end if;

    if not found then
      raise exception 'الباقة المستهدفة غير موجودة.';
    end if;

    -- Cumulative stacking: extend from current active paid ends_at if still in the future
    if v_sub.sub_id is not null
       and coalesce(v_sub.plan_code, 'free') <> 'free'
       and v_sub.status = 'active'
       and v_sub.ends_at is not null
       and v_sub.ends_at > now() then
      v_base_end := v_sub.ends_at;
    else
      v_base_end := now();
    end if;

    v_new_end := v_base_end + make_interval(days => v_code.duration_days);

    update public.store_subscriptions
    set is_current = false
    where store_id = p_store_id and is_current = true;

    insert into public.store_subscriptions (
      store_id, plan_id, status, starts_at, ends_at, is_current
    ) values (
      p_store_id,
      v_target_plan.id,
      'active',
      now(),
      v_new_end,
      true
    )
    returning id into v_new_sub_id;

    -- Restore any previously frozen product addons
    update public.store_product_addons
    set status = 'active'
    where store_id = p_store_id and status = 'expired';

    update public.platform_gift_codes
    set used_count = used_count + 1,
        status = case when used_count + 1 >= max_uses then 'depleted' else status end,
        updated_at = now()
    where id = v_code.id;

    insert into public.platform_gift_code_redemptions (
      gift_code_id, store_id, redeemed_by, status, subscription_id, details
    ) values (
      v_code.id,
      p_store_id,
      auth.uid(),
      'applied',
      v_new_sub_id,
      jsonb_build_object(
        'reward_type', v_code.reward_type,
        'plan_code', v_target_plan.code,
        'duration_days', v_code.duration_days,
        'previous_ends_at', v_sub.ends_at,
        'new_ends_at', v_new_end
      )
    );

    v_message := format('تم تفعيل/تمديد %s لمدة %s يوماً بنجاح!', coalesce(v_target_plan.name, 'الباقة الاحترافية'), v_code.duration_days);

    return jsonb_build_object(
      'status', 'applied',
      'reward_type', v_code.reward_type,
      'code', v_code.code,
      'subscription_id', v_new_sub_id,
      'duration_days', v_code.duration_days,
      'new_ends_at', v_new_end,
      'message', v_message
    );

  elsif v_code.reward_type = 'extra_slots' then
    if v_sub.sub_id is null
       or coalesce(v_sub.allows_extra_slots, false) = false
       or v_sub.status <> 'active'
       or public.is_store_subscription_expired(p_store_id) then
      raise exception 'تفعيل حصص المنتجات الإضافية متاح فقط للمشتركين في الباقة الاحترافية السارية.';
    end if;

    insert into public.store_product_addons (
      store_id, subscription_id, slots_added, price_sar, status
    ) values (
      p_store_id,
      v_sub.sub_id,
      v_code.extra_slots,
      0,
      'active'
    )
    returning id into v_addon_id;

    update public.platform_gift_codes
    set used_count = used_count + 1,
        status = case when used_count + 1 >= max_uses then 'depleted' else status end,
        updated_at = now()
    where id = v_code.id;

    insert into public.platform_gift_code_redemptions (
      gift_code_id, store_id, redeemed_by, status, subscription_id, addon_id, details
    ) values (
      v_code.id,
      p_store_id,
      auth.uid(),
      'applied',
      v_sub.sub_id,
      v_addon_id,
      jsonb_build_object(
        'reward_type', v_code.reward_type,
        'slots_added', v_code.extra_slots
      )
    );

    v_message := format('تمت إضافة +%s منتج إلى حصة متجرك بنجاح!', v_code.extra_slots);

    return jsonb_build_object(
      'status', 'applied',
      'reward_type', v_code.reward_type,
      'code', v_code.code,
      'addon_id', v_addon_id,
      'slots_added', v_code.extra_slots,
      'new_limit', public.get_store_effective_product_limit(p_store_id),
      'message', v_message
    );

  elsif v_code.reward_type = 'store_featured' then
    if coalesce(v_store.status, 'active') <> 'active' then
      raise exception 'لا يمكن توثيق متجر غير نشط أو موقوف.';
    end if;

    if not coalesce(v_code.bypass_eligibility, false) then
      v_elig_error := public.check_store_featured_eligibility(p_store_id);
      if v_elig_error is not null then
        raise exception '%', v_elig_error;
      end if;
    end if;

    v_prev_featured_until := v_store.featured_until;
    v_new_featured_until := greatest(coalesce(v_store.featured_until, now()), now()) + make_interval(days => v_code.duration_days);

    -- Allow updating admin-protected featured fields safely inside this security definer RPC
    perform set_config('dukany.bypass_store_admin_guard', 'on', true);

    update public.stores
    set is_featured = true,
        featured_until = v_new_featured_until
    where id = p_store_id;

    perform set_config('dukany.bypass_store_admin_guard', 'off', true);

    update public.platform_gift_codes
    set used_count = used_count + 1,
        status = case when used_count + 1 >= max_uses then 'depleted' else status end,
        updated_at = now()
    where id = v_code.id;

    insert into public.platform_gift_code_redemptions (
      gift_code_id, store_id, redeemed_by, status, details
    ) values (
      v_code.id,
      p_store_id,
      auth.uid(),
      'applied',
      jsonb_build_object(
        'reward_type', v_code.reward_type,
        'duration_days', v_code.duration_days,
        'bypass_eligibility', coalesce(v_code.bypass_eligibility, false),
        'previous_featured_until', v_prev_featured_until,
        'new_featured_until', v_new_featured_until
      )
    );

    v_message := format('تم تفعيل/تمديد توثيق وتمييز متجرك لمدة %s يوماً بنجاح!', v_code.duration_days);

    return jsonb_build_object(
      'status', 'applied',
      'reward_type', v_code.reward_type,
      'code', v_code.code,
      'duration_days', v_code.duration_days,
      'new_featured_until', v_new_featured_until,
      'message', v_message
    );
  end if;

  raise exception 'نوع الكود غير معروف.';
end;
$$;

grant execute on function public.redeem_platform_gift_code(uuid, text) to authenticated;

-- Allow protect_store_admin_fields() to respect transaction-local bypass set only by trusted SECURITY DEFINER RPCs
create or replace function public.protect_store_admin_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := false;
begin
  if current_setting('dukany.bypass_store_admin_guard', true) = 'on' then
    return new;
  end if;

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

-- ============================================================================
-- 6. ADMIN RPCs: CREATE (SINGLE/BATCH), REVOKE, LIST
-- ============================================================================

create or replace function public.admin_create_platform_gift_codes(
  p_reward_type text,
  p_custom_code text default null,
  p_quantity int default 1,
  p_batch_name text default null,
  p_plan_id uuid default null,
  p_duration_days int default null,
  p_extra_slots int default null,
  p_discount_type text default null,
  p_discount_value numeric default null,
  p_max_discount_sar numeric default null,
  p_applicable_request_types text[] default null,
  p_bypass_eligibility boolean default false,
  p_max_uses int default 1,
  p_assigned_store_id uuid default null,
  p_expires_at timestamptz default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_qty int := greatest(coalesce(p_quantity, 1), 1);
  v_clean_custom text := public.normalize_gift_code(p_custom_code);
  v_plan_id uuid := p_plan_id;
  v_req_types text[];
  v_prefix text;
  v_code_str text;
  v_attempts int;
  v_created_ids uuid[] := array[]::uuid[];
  v_created_codes text[] := array[]::text[];
  v_new_id uuid;
  i int;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  if p_reward_type not in ('plan_activation', 'extra_slots', 'store_featured', 'deposit_discount') then
    raise exception 'نوع المكافأة غير صالح.';
  end if;

  if v_qty > 100 then
    raise exception 'الحد الأقصى لتوليد دفعة واحدة هو 100 كود.';
  end if;

  if v_clean_custom <> '' then
    if v_qty > 1 then
      raise exception 'لا يمكن تحديد كود مخصص مع إنشاء أكثر من كود في نفس الدفعة.';
    end if;
    if v_clean_custom !~ '^[A-Z0-9\-_]{4,32}$' then
      raise exception 'يجب أن يتكون الكود المخصص من 4 إلى 32 حرفاً إنجليزياً أو أرقاماً (مع - أو _ فقط).';
    end if;
    if exists (select 1 from public.platform_gift_codes where code = v_clean_custom) then
      raise exception 'هذا الكود موجود مسبقاً؛ يرجى اختيار كود آخر.';
    end if;
  end if;

  if coalesce(p_max_uses, 1) < 1 then
    raise exception 'يجب أن يكون عدد مرات الاستخدام 1 على الأقل.';
  end if;

  if p_assigned_store_id is not null and not exists (select 1 from public.stores where id = p_assigned_store_id) then
    raise exception 'المتجر المحدد غير موجود.';
  end if;

  if p_reward_type = 'plan_activation' then
    if v_plan_id is null then
      select id into v_plan_id from public.plans where code = 'pro_annual' limit 1;
    end if;
    if v_plan_id is null or not exists (select 1 from public.plans where id = v_plan_id and code <> 'free') then
      raise exception 'يرجى تحديد باقة مدفوعة صالحة.';
    end if;
    if coalesce(p_duration_days, 0) <= 0 then
      raise exception 'يرجى تحديد مدة التفعيل بالأيام (أكبر من صفر).';
    end if;

  elsif p_reward_type = 'extra_slots' then
    if coalesce(p_extra_slots, 0) <= 0 then
      raise exception 'يرجى تحديد عدد المنتجات الإضافية (أكبر من صفر).';
    end if;

  elsif p_reward_type = 'store_featured' then
    if coalesce(p_duration_days, 0) <= 0 then
      raise exception 'يرجى تحديد مدة التوثيق بالأيام (أكبر من صفر).';
    end if;

  elsif p_reward_type = 'deposit_discount' then
    if coalesce(p_discount_type, '') not in ('percent', 'fixed_sar') then
      raise exception 'يرجى اختيار نوع الخصم (نسبة مئوية أو مبلغ ثابت).';
    end if;
    if coalesce(p_discount_value, 0) <= 0 then
      raise exception 'يرجى إدخال قيمة خصم أكبر من صفر.';
    end if;
    if p_discount_type = 'percent' and p_discount_value > 95 then
      raise exception 'الحد الأقصى لنسبة الخصم على سند الإيداع هو 95%% (للتفعيل المجاني 100%% استخدم بطاقة تفعيل فورية).';
    end if;
    v_req_types := coalesce(
      p_applicable_request_types,
      array['plan_upgrade', 'extra_slots', 'store_featured']::text[]
    );
    if coalesce(array_length(v_req_types, 1), 0) = 0 then
      raise exception 'يرجى اختيار نوع طلب واحد على الأقل ينطبق عليه الخصم.';
    end if;
  end if;

  v_prefix := case
    when p_reward_type = 'deposit_discount' then 'SAVE'
    else 'GIFT'
  end;

  for i in 1..v_qty loop
    if v_clean_custom <> '' then
      v_code_str := v_clean_custom;
    else
      v_attempts := 0;
      loop
        v_attempts := v_attempts + 1;
        v_code_str := public.generate_platform_gift_code(v_prefix);
        exit when not exists (select 1 from public.platform_gift_codes where code = v_code_str);
        if v_attempts > 25 then
          raise exception 'تعذر توليد كود فريد؛ حاول مرة أخرى.';
        end if;
      end loop;
    end if;

    insert into public.platform_gift_codes (
      code,
      batch_name,
      reward_type,
      plan_id,
      duration_days,
      extra_slots,
      discount_type,
      discount_value,
      max_discount_sar,
      applicable_request_types,
      bypass_eligibility,
      max_uses,
      assigned_store_id,
      expires_at,
      note,
      created_by
    ) values (
      v_code_str,
      nullif(trim(coalesce(p_batch_name, '')), ''),
      p_reward_type,
      case when p_reward_type = 'plan_activation' then v_plan_id else null end,
      case when p_reward_type in ('plan_activation', 'store_featured') then p_duration_days else null end,
      case when p_reward_type = 'extra_slots' then p_extra_slots else null end,
      case when p_reward_type = 'deposit_discount' then p_discount_type else null end,
      case when p_reward_type = 'deposit_discount' then round(p_discount_value, 2) else null end,
      case when p_reward_type = 'deposit_discount' and p_discount_type = 'percent' and coalesce(p_max_discount_sar, 0) > 0 then round(p_max_discount_sar, 2) else null end,
      case when p_reward_type = 'deposit_discount' then v_req_types else array['plan_upgrade', 'extra_slots', 'store_featured']::text[] end,
      case when p_reward_type = 'store_featured' then coalesce(p_bypass_eligibility, false) else false end,
      coalesce(p_max_uses, 1),
      p_assigned_store_id,
      p_expires_at,
      nullif(trim(coalesce(p_note, '')), ''),
      auth.uid()
    )
    returning id into v_new_id;

    v_created_ids := array_append(v_created_ids, v_new_id);
    v_created_codes := array_append(v_created_codes, v_code_str);
  end loop;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'create_platform_gift_codes',
    'platform_gift_code',
    v_created_ids[1],
    jsonb_build_object(
      'reward_type', p_reward_type,
      'quantity', v_qty,
      'batch_name', nullif(trim(coalesce(p_batch_name, '')), ''),
      'codes_preview', v_created_codes[1:5],
      'duration_days', p_duration_days,
      'extra_slots', p_extra_slots,
      'discount_type', p_discount_type,
      'discount_value', p_discount_value,
      'max_uses', coalesce(p_max_uses, 1),
      'assigned_store_id', p_assigned_store_id
    )
  );

  return jsonb_build_object(
    'count', v_qty,
    'codes', to_jsonb(v_created_codes),
    'ids', to_jsonb(v_created_ids)
  );
end;
$$;

grant execute on function public.admin_create_platform_gift_codes(
  text, text, int, text, uuid, int, int, text, numeric, numeric, text[], boolean, int, uuid, timestamptz, text
) to authenticated;

create or replace function public.admin_revoke_platform_gift_code(
  p_code_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code record;
begin
  if not public.is_admin() then
    raise exception 'هذه العملية مخصصة للإدارة فقط.';
  end if;

  select * into v_code
  from public.platform_gift_codes
  where id = p_code_id
  for update;

  if not found then
    raise exception 'الكود غير موجود.';
  end if;

  if v_code.status = 'revoked' then
    raise exception 'هذا الكود موقوف بالفعل.';
  end if;

  update public.platform_gift_codes
  set status = 'revoked',
      note = case
        when nullif(trim(coalesce(p_reason, '')), '') is not null then
          coalesce(note || ' | ', '') || 'سبب الإيقاف: ' || trim(p_reason)
        else note
      end,
      updated_at = now()
  where id = v_code.id;

  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'revoke_platform_gift_code',
    'platform_gift_code',
    v_code.id,
    jsonb_build_object('code', v_code.code, 'reason', p_reason)
  );

  return jsonb_build_object('id', v_code.id, 'code', v_code.code, 'status', 'revoked');
end;
$$;

grant execute on function public.admin_revoke_platform_gift_code(uuid, text) to authenticated;

create or replace function public.admin_get_platform_gift_codes()
returns table (
  id uuid,
  code text,
  batch_name text,
  reward_type text,
  plan_id uuid,
  plan_name text,
  duration_days int,
  extra_slots int,
  discount_type text,
  discount_value numeric,
  max_discount_sar numeric,
  applicable_request_types text[],
  bypass_eligibility boolean,
  max_uses int,
  used_count int,
  assigned_store_id uuid,
  assigned_store_name text,
  expires_at timestamptz,
  status text,
  effective_status text,
  note text,
  created_by_name text,
  created_at timestamptz,
  redemptions jsonb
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
    c.code,
    c.batch_name,
    c.reward_type,
    c.plan_id,
    pl.name as plan_name,
    c.duration_days,
    c.extra_slots,
    c.discount_type,
    c.discount_value,
    c.max_discount_sar,
    c.applicable_request_types,
    c.bypass_eligibility,
    c.max_uses,
    c.used_count,
    c.assigned_store_id,
    st.name as assigned_store_name,
    c.expires_at,
    c.status,
    case
      when c.status = 'revoked' then 'revoked'
      when c.status = 'depleted' or c.used_count >= c.max_uses then 'depleted'
      when c.expires_at is not null and c.expires_at <= now() then 'expired'
      else 'active'
    end as effective_status,
    c.note,
    coalesce(pr.full_name, pr.email, 'الإدارة') as created_by_name,
    c.created_at,
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'store_id', r.store_id,
          'store_name', coalesce(rs.name, 'متجر'),
          'store_slug', coalesce(rs.slug, ''),
          'status', r.status,
          'discount_applied_sar', r.discount_applied_sar,
          'details', r.details,
          'created_at', r.created_at
        )
        order by r.created_at desc
      )
      from public.platform_gift_code_redemptions r
      left join public.stores rs on rs.id = r.store_id
      where r.gift_code_id = c.id
    ), '[]'::jsonb) as redemptions
  from public.platform_gift_codes c
  left join public.plans pl on pl.id = c.plan_id
  left join public.stores st on st.id = c.assigned_store_id
  left join public.profiles pr on pr.id = c.created_by
  order by c.created_at desc;
end;
$$;

grant execute on function public.admin_get_platform_gift_codes() to authenticated;
