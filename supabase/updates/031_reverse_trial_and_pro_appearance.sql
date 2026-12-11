-- ============================================================================
-- Sallatak (سلتك) Database Update #031
-- 30-Day Pro Reverse Trial + Non-Destructive Pro Appearance & Announcement Gating
--
-- Highlights:
--   1. Seed configurable `trial_config` in `public.platform_settings` (30 days default)
--   2. Update `plans.max_products` (10 for Free) & detailed `plans.features` for Free & Pro
--   3. New stores automatically start with 30-day `pro_annual` trial (`status = 'trial'`)
--   4. Smooth non-destructive fallback to Free plan when trial ends (no deleted products,
--      merchant can toggle `is_active` to pick which 10 products appear publicly)
--   5. Pro-exclusive features gated via `is_store_pro_active()`:
--      - Custom store themes (6 colors vs default emerald)
--      - Store cover image (`cover_url`)
--      - Scheduled announcement bar & countdown
--      - Product discounts (`compare_at_price`), 30 categories, 3 option groups (15 values)
--   6. Early upgrade during active trial stacks remaining trial days onto the paid year
-- ============================================================================

-- ============================================================================
-- 1. TRIAL CONFIG & UPDATED PLAN FEATURES
-- ============================================================================

insert into public.platform_settings (key, value)
values (
  'trial_config',
  jsonb_build_object(
    'enabled', true,
    'trial_days', 30
  )
)
on conflict (key) do nothing;

update public.plans
set max_products = 10,
    features = jsonb_build_array(
      'حتى 10 منتجات ظاهرة في متجرك',
      'شعار المتجر وبيانات التواصل وروابط السوشيال',
      'إدارة كاملة للطلبات والمخزون والمرتجعات والعملاء',
      'حتى 3 أقسام ومجموعة خيارات واحدة لكل منتج (حتى 8 قيم)',
      'المظهر الافتراضي للمتجر (بدون غلاف أو إعلان مجدول)'
    )
where code = 'free';

update public.plans
set features = jsonb_build_array(
      'تجربة مجانية 30 يوماً للمتاجر الجديدة',
      'حتى 50 منتجاً أساسياً مع إمكانية شراء حزم إضافية',
      'حتى 30 قسماً و3 مجموعات خيارات لكل منتج (حتى 15 قيمة)',
      'خصومات المنتجات والسعر قبل التخفيض',
      'تخصيص ألوان المتجر الـ 6 وإضافة صورة الغلاف',
      'الشريط الإعلاني المجدول مع العدّاد التنازلي',
      'أهلية توثيق المتجر والظهور في الصفحة الرئيسية'
    )
where code = 'pro_annual';

-- ============================================================================
-- 2. CORE SUBSCRIPTION & PRO-STATUS HELPER FUNCTIONS
-- ============================================================================

create or replace function public.is_store_trial_active(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = p_store_id
      and ss.is_current = true
      and coalesce(p.code, 'free') <> 'free'
      and ss.status = 'trial'
      and ss.ends_at is not null
      and ss.ends_at > now()
  );
$$;

grant execute on function public.is_store_trial_active(uuid) to authenticated;

create or replace function public.is_store_trial_expired(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.store_subscriptions ss
    where ss.store_id = p_store_id
      and ss.is_current = true
      and ss.status = 'trial'
      and (ss.ends_at is null or ss.ends_at <= now())
  );
$$;

grant execute on function public.is_store_trial_expired(uuid) to authenticated;

-- Unified source of truth: Does store currently have active Pro features (paid OR active trial)?
create or replace function public.is_store_pro_active(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = p_store_id
      and ss.is_current = true
      and coalesce(p.code, 'free') <> 'free'
      and ss.status in ('active', 'trial')
      and (ss.ends_at is null or ss.ends_at > now())
  );
$$;

grant execute on function public.is_store_pro_active(uuid) to anon, authenticated;

-- Paid subscription expiry ONLY (expired trial falls back smoothly to Free, NOT hard-locked!)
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
        and ss.status = 'active'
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
  with free_plan as (
    select coalesce((select max_products from public.plans where code = 'free' limit 1), 10) as free_max
  )
  select coalesce((
    select
      case
        -- Expired paid subscription keeps base Pro limit (locked from editing)
        when public.is_store_subscription_expired(ss.store_id) then
          coalesce(p.max_products, 50)
        -- Active paid subscription gets base Pro + active permanent addons
        when coalesce(p.allows_extra_slots, false) and ss.status = 'active' then
          coalesce(p.max_products, 50) + coalesce((
            select sum(a.slots_added)
            from public.store_product_addons a
            where a.store_id = ss.store_id
              and a.status = 'active'
          ), 0)
        -- Active Pro trial gets base Pro limit (no extra slots during trial)
        when ss.status = 'trial' and ss.ends_at is not null and ss.ends_at > now() then
          coalesce(p.max_products, 50)
        -- Expired trial falls back smoothly to Free plan limit
        when ss.status = 'trial' then
          (select free_max from free_plan)
        else
          coalesce(p.max_products, (select free_max from free_plan))
      end
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = p_store_id
      and ss.is_current = true
    limit 1
  ), (select free_max from free_plan));
$$;

-- Lightweight public access helper for storefront rendering (theme, cover, announcement)
create or replace function public.get_public_store_access(p_store_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_store_id uuid;
begin
  select id into v_store_id
  from public.stores
  where slug = trim(coalesce(p_store_slug, ''))
  limit 1;

  if v_store_id is null then
    return jsonb_build_object(
      'is_pro_active', false,
      'is_trial_active', false,
      'effective_limit', 10
    );
  end if;

  return jsonb_build_object(
    'is_pro_active', public.is_store_pro_active(v_store_id),
    'is_trial_active', public.is_store_trial_active(v_store_id),
    'effective_limit', public.get_store_effective_product_limit(v_store_id)
  );
end;
$$;

grant execute on function public.get_public_store_access(text) to anon, authenticated;

-- Update plan-gated feature helpers to use `is_store_pro_active()`
create or replace function public.store_allows_discounts(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_store_pro_active(p_store_id);
$$;

grant execute on function public.store_allows_discounts(uuid) to authenticated;

create or replace function public.get_store_category_limit(p_store_id uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select case when public.is_store_pro_active(p_store_id) then 30 else 3 end;
$$;

grant execute on function public.get_store_category_limit(uuid) to authenticated;

create or replace function public.get_store_option_limits(p_store_id uuid)
returns table (
  max_groups int,
  max_values int
)
language sql
stable
security definer
set search_path = public
as $$
  select
    case when public.is_store_pro_active(p_store_id) then 3 else 1 end as max_groups,
    case when public.is_store_pro_active(p_store_id) then 15 else 8 end as max_values;
$$;

grant execute on function public.get_store_option_limits(uuid) to authenticated;

-- ============================================================================
-- 3. DEFAULT SUBSCRIPTION TRIGGER: 30-DAY PRO REVERSE TRIAL FOR NEW STORES
-- ============================================================================

create or replace function public.create_default_store_subscription()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trial_cfg jsonb;
  v_trial_enabled boolean := true;
  v_trial_days int := 30;
  v_pro_plan_id uuid;
  v_free_plan_id uuid;
begin
  select value into v_trial_cfg
  from public.platform_settings
  where key = 'trial_config'
  limit 1;

  if v_trial_cfg is not null then
    v_trial_enabled := coalesce((v_trial_cfg->>'enabled')::boolean, true);
    v_trial_days := greatest(coalesce((v_trial_cfg->>'trial_days')::int, 30), 0);
  end if;

  if v_trial_enabled and v_trial_days > 0 then
    select id into v_pro_plan_id from public.plans where code = 'pro_annual' limit 1;
    if v_pro_plan_id is not null then
      insert into public.store_subscriptions (
        store_id, plan_id, status, starts_at, ends_at, is_current
      ) values (
        new.id, v_pro_plan_id, 'trial', now(), now() + make_interval(days => v_trial_days), true
      )
      on conflict do nothing;
      return new;
    end if;
  end if;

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

-- ============================================================================
-- 4. NON-DESTRUCTIVE PRO APPEARANCE GUARD ON `public.stores`
-- ============================================================================

create or replace function public.protect_store_admin_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := false;
  v_is_pro boolean := false;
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

    -- Pro-exclusive appearance & announcement gating (non-destructive: old saved values stay intact!)
    v_is_pro := public.is_store_pro_active(new.id);
    if not v_is_pro then
      if new.theme_color is distinct from old.theme_color
         and coalesce(new.theme_color, 'emerald') <> 'emerald' then
        raise exception 'تخصيص ألوان المتجر متاح لمشتركي الباقة الاحترافية فقط.';
      end if;

      if new.cover_url is distinct from old.cover_url
         and nullif(trim(coalesce(new.cover_url, '')), '') is not null then
        raise exception 'صورة غلاف المتجر متاحة لمشتركي الباقة الاحترافية فقط.';
      end if;

      if (coalesce(new.announcement_enabled, false) = true
          and coalesce(old.announcement_enabled, false) = false)
         or (
           coalesce(new.announcement_enabled, false) = true
           and (
             new.announcement_text is distinct from old.announcement_text
             or new.announcement_starts_at is distinct from old.announcement_starts_at
             or new.announcement_ends_at is distinct from old.announcement_ends_at
             or new.announcement_show_countdown is distinct from old.announcement_show_countdown
           )
         ) then
        raise exception 'الشريط الإعلاني المجدول متاح لمشتركي الباقة الاحترافية فقط.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 5. NON-DESTRUCTIVE PRODUCT GUARD & STOREFRONT VISIBILITY CAP
-- ============================================================================

create or replace function public.guard_product_mutations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store_id uuid;
  v_is_admin boolean := false;
  v_expired boolean;
  v_limit int;
  v_current_count int;
  v_max_groups int := 3;
  v_max_values int := 15;
  v_group jsonb;
  v_val jsonb;
  v_gname text;
  v_vlabel text;
  v_vdelta numeric;
  v_seen_groups text[] := array[]::text[];
  v_seen_vals text[];
  v_check_options_plan boolean := false;
begin
  if auth.uid() is not null then
    select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin')
      into v_is_admin;
  else
    v_is_admin := true;
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    new.name := trim(coalesce(new.name, ''));
    if length(new.name) < 2 or length(new.name) > 100 then
      raise exception 'يجب أن يكون اسم المنتج بين حرفين و100 حرف.';
    end if;

    if new.description is not null and length(trim(new.description)) > 600 then
      raise exception 'الحد الأقصى لوصف المنتج هو 600 حرف.';
    end if;

    if new.price is null or new.price < 0 or new.price > 99999999.99 then
      raise exception 'السعر يجب أن يكون بين 0 و 99,999,999.';
    end if;

    -- Validate `compare_at_price` (allow keeping existing value untouched on non-discount edits after trial!)
    if new.compare_at_price is not null then
      if not v_is_admin
         and current_setting('dukany.bypass_product_guard', true) <> 'on'
         and (tg_op = 'INSERT' or new.compare_at_price is distinct from old.compare_at_price)
         and not public.store_allows_discounts(new.store_id) then
        raise exception 'ميزة الخصومات والسعر قبل التخفيض متاحة لمشتركي الباقة الاحترافية فقط.';
      end if;

      if new.compare_at_price > 99999999.99 then
        raise exception 'السعر قبل الخصم يجب ألا يتجاوز 99,999,999.';
      end if;

      if new.compare_at_price <= new.price then
        raise exception 'السعر قبل الخصم يجب أن يكون أكبر من سعر البيع الحالي.';
      end if;
    end if;

    if new.stock is null or new.stock < 0 or new.stock > 999999 then
      raise exception 'الكمية يجب أن تكون عدداً صحيحاً بين 0 و 999,999.';
    end if;

    if new.category_id is not null then
      if not exists (
        select 1
        from public.product_categories pc
        where pc.id = new.category_id
          and pc.store_id = new.store_id
      ) then
        raise exception 'القسم المختار غير تابع لهذا المتجر.';
      end if;
    end if;

    if new.options is null then
      new.options := '[]'::jsonb;
    end if;

    if jsonb_typeof(new.options) <> 'array' then
      raise exception 'صيغة خيارات المنتج غير صالحة.';
    end if;

    v_check_options_plan := (
      tg_op = 'INSERT'
      or new.options is distinct from old.options
    );

    if jsonb_array_length(new.options) > 0 then
      if not v_is_admin
         and current_setting('dukany.bypass_product_guard', true) <> 'on'
         and v_check_options_plan then
        select l.max_groups, l.max_values
          into v_max_groups, v_max_values
        from public.get_store_option_limits(new.store_id) l;
      end if;

      if jsonb_array_length(new.options) > v_max_groups then
        if v_max_groups = 1 then
          raise exception 'الباقة المجانية تتيح مجموعة خيارات واحدة لكل منتج. قم بالترقية للباقة الاحترافية لإضافة حتى 3 مجموعات.';
        else
          raise exception 'الحد الأقصى لمجموعات الخيارات لكل منتج هو % مجموعات.', v_max_groups;
        end if;
      end if;

      for v_group in select * from jsonb_array_elements(new.options) loop
        if jsonb_typeof(v_group) <> 'object' then
          raise exception 'صيغة مجموعة الخيارات غير صالحة.';
        end if;

        v_gname := trim(coalesce(v_group->>'name', ''));
        if length(v_gname) < 1 or length(v_gname) > 30 then
          raise exception 'يجب أن يكون اسم مجموعة الخيارات بين حرف واحد و30 حرفاً.';
        end if;

        if lower(v_gname) = any(v_seen_groups) then
          raise exception 'لا يمكن تكرار اسم مجموعة الخيارات "%" في نفس المنتج.', v_gname;
        end if;
        v_seen_groups := array_append(v_seen_groups, lower(v_gname));

        if v_group->'values' is null
           or jsonb_typeof(v_group->'values') <> 'array'
           or jsonb_array_length(v_group->'values') = 0 then
          raise exception 'يجب إضافة قيمة واحدة على الأقل داخل خيار "%".', v_gname;
        end if;

        if jsonb_array_length(v_group->'values') > v_max_values then
          raise exception 'الحد الأقصى لعدد القيم داخل خيار "%" هو % قيمة.', v_gname, v_max_values;
        end if;

        v_seen_vals := array[]::text[];
        for v_val in select * from jsonb_array_elements(v_group->'values') loop
          v_vlabel := trim(coalesce(v_val->>'label', ''));
          if length(v_vlabel) < 1 or length(v_vlabel) > 30 then
            raise exception 'يجب أن يكون اسم كل قيمة خيار بين حرف واحد و30 حرفاً.';
          end if;

          if lower(v_vlabel) = any(v_seen_vals) then
            raise exception 'لا يمكن تكرار القيمة "%" داخل خيار "%".', v_vlabel, v_gname;
          end if;
          v_seen_vals := array_append(v_seen_vals, lower(v_vlabel));

          v_vdelta := coalesce((v_val->>'price_delta')::numeric, 0);
          if v_vdelta < 0 or v_vdelta > 99999999.99 then
            raise exception 'فرق السعر للخيار "%" غير صالح.', v_vlabel;
          end if;
        end loop;
      end loop;
    end if;
  end if;

  if current_setting('dukany.bypass_product_guard', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if v_is_admin then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  v_store_id := case when tg_op = 'DELETE' then old.store_id else new.store_id end;
  v_expired := public.is_store_subscription_expired(v_store_id);

  if v_expired then
    raise exception 'انتهت صلاحية اشتراك المتجر. يرجى تجديد الاشتراك لرفع القيد عن إضافة وتعديل وحذف المنتجات.';
  end if;

  if tg_op = 'INSERT' then
    v_limit := public.get_store_effective_product_limit(v_store_id);
    select count(*) into v_current_count from public.products where store_id = v_store_id;
    if v_current_count >= v_limit then
      raise exception 'لقد وصلت إلى الحد الأقصى المسموح به للمنتجات (%). قم بترقية الباقة أو زيادة حصة المنتجات من الإعدادات.', v_limit;
    end if;
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- Upgrade `get_public_store_products` for smooth trial-expiry active product capping + hiding Pro discounts
drop function if exists public.get_public_store_products(text);
create or replace function public.get_public_store_products(p_store_slug text)
returns table (
  id uuid,
  product_code text,
  name text,
  price numeric(12,2),
  compare_at_price numeric(12,2),
  currency text,
  stock int,
  description text,
  image_url text,
  images text[],
  options jsonb,
  category_id uuid,
  category_name text,
  category_sort_order int,
  sold_count int,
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
  v_paid_expired boolean;
  v_is_pro boolean;
  v_limit int;
begin
  select s.id, s.currency, s.status into v_store_id, v_store_currency, v_store_status
  from public.stores s
  where s.slug = p_store_slug;

  if v_store_id is null or coalesce(v_store_status, 'active') <> 'active' then
    return;
  end if;

  v_paid_expired := public.is_store_subscription_expired(v_store_id);
  v_is_pro := public.is_store_pro_active(v_store_id);
  v_limit := public.get_store_effective_product_limit(v_store_id);

  if v_paid_expired then
    return query
    with ordered_sales as (
      select
        coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
        sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as qty
      from public.orders o
      cross join lateral jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) as item
      where o.store_id = v_store_id
        and o.status <> 'cancelled'
        and coalesce(item->>'product_id', item->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      group by 1
    ),
    returned_sales as (
      select
        coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
        sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as qty
      from public.order_returns r
      cross join lateral jsonb_array_elements(coalesce(r.items, '[]'::jsonb)) as item
      where r.store_id = v_store_id
        and coalesce(item->>'product_id', item->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      group by 1
    ),
    net_sales as (
      select
        os.pid,
        greatest(0, os.qty - coalesce(rs.qty, 0))::int as sold_qty
      from ordered_sales os
      left join returned_sales rs on rs.pid = os.pid
    ),
    ranked as (
      select
        p.id,
        p.product_code,
        p.name,
        p.price,
        null::numeric(12,2) as eff_compare_at_price,
        case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end as eff_currency,
        p.stock,
        p.description,
        p.image_url,
        p.images,
        coalesce(p.options, '[]'::jsonb) as prod_options,
        pc.id as cat_id,
        pc.name as cat_name,
        pc.sort_order as cat_sort_order,
        coalesce(ns.sold_qty, 0)::int as sold_qty,
        p.created_at,
        p.is_active,
        row_number() over (order by p.created_at asc, p.id asc) as rn
      from public.products p
      left join public.product_categories pc
        on pc.id = p.category_id
       and pc.store_id = v_store_id
       and pc.is_active = true
      left join net_sales ns on ns.pid = p.id
      where p.store_id = v_store_id
    )
    select
      r.id, r.product_code, r.name, r.price, r.eff_compare_at_price,
      r.eff_currency, r.stock, r.description, r.image_url, r.images,
      r.prod_options, r.cat_id, r.cat_name, r.cat_sort_order, r.sold_qty, r.created_at
    from ranked r
    where r.rn <= v_limit and r.is_active = true
    order by r.created_at desc;

  elsif not v_is_pro then
    -- Free plan or expired trial: cap visible active products at `v_limit` (merchant can toggle `is_active` to pick which ones!)
    return query
    with ordered_sales as (
      select
        coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
        sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as qty
      from public.orders o
      cross join lateral jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) as item
      where o.store_id = v_store_id
        and o.status <> 'cancelled'
        and coalesce(item->>'product_id', item->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      group by 1
    ),
    returned_sales as (
      select
        coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
        sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as qty
      from public.order_returns r
      cross join lateral jsonb_array_elements(coalesce(r.items, '[]'::jsonb)) as item
      where r.store_id = v_store_id
        and coalesce(item->>'product_id', item->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      group by 1
    ),
    net_sales as (
      select
        os.pid,
        greatest(0, os.qty - coalesce(rs.qty, 0))::int as sold_qty
      from ordered_sales os
      left join returned_sales rs on rs.pid = os.pid
    ),
    active_ranked as (
      select
        p.id,
        p.product_code,
        p.name,
        p.price,
        null::numeric(12,2) as eff_compare_at_price,
        case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end as eff_currency,
        p.stock,
        p.description,
        p.image_url,
        p.images,
        coalesce(p.options, '[]'::jsonb) as prod_options,
        pc.id as cat_id,
        pc.name as cat_name,
        pc.sort_order as cat_sort_order,
        coalesce(ns.sold_qty, 0)::int as sold_qty,
        p.created_at,
        row_number() over (order by p.created_at asc, p.id asc) as rn
      from public.products p
      left join public.product_categories pc
        on pc.id = p.category_id
       and pc.store_id = v_store_id
       and pc.is_active = true
      left join net_sales ns on ns.pid = p.id
      where p.store_id = v_store_id
        and p.is_active = true
    )
    select
      r.id, r.product_code, r.name, r.price, r.eff_compare_at_price,
      r.eff_currency, r.stock, r.description, r.image_url, r.images,
      r.prod_options, r.cat_id, r.cat_name, r.cat_sort_order, r.sold_qty, r.created_at
    from active_ranked r
    where r.rn <= v_limit
    order by r.created_at desc;

  else
    return query
    with ordered_sales as (
      select
        coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
        sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as qty
      from public.orders o
      cross join lateral jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) as item
      where o.store_id = v_store_id
        and o.status <> 'cancelled'
        and coalesce(item->>'product_id', item->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      group by 1
    ),
    returned_sales as (
      select
        coalesce((item->>'product_id')::uuid, (item->>'id')::uuid) as pid,
        sum(greatest(coalesce((item->>'quantity')::int, 0), 0))::int as qty
      from public.order_returns r
      cross join lateral jsonb_array_elements(coalesce(r.items, '[]'::jsonb)) as item
      where r.store_id = v_store_id
        and coalesce(item->>'product_id', item->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      group by 1
    ),
    net_sales as (
      select
        os.pid,
        greatest(0, os.qty - coalesce(rs.qty, 0))::int as sold_qty
      from ordered_sales os
      left join returned_sales rs on rs.pid = os.pid
    )
    select
      p.id,
      p.product_code,
      p.name,
      p.price,
      case
        when p.compare_at_price is not null and p.compare_at_price > p.price then p.compare_at_price
        else null
      end,
      case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end,
      p.stock,
      p.description,
      p.image_url,
      p.images,
      coalesce(p.options, '[]'::jsonb),
      pc.id,
      pc.name,
      pc.sort_order,
      coalesce(ns.sold_qty, 0)::int,
      p.created_at
    from public.products p
    left join public.product_categories pc
      on pc.id = p.category_id
     and pc.store_id = v_store_id
     and pc.is_active = true
    left join net_sales ns on ns.pid = p.id
    where p.store_id = v_store_id
      and p.is_active = true
    order by p.created_at desc;
  end if;
end;
$$;

grant execute on function public.get_public_store_products(text) to anon, authenticated;

-- Upgrade `place_order` to enforce matching visibility caps for expired paid AND free/expired-trial stores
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
  v_opt record;
  v_qty int;
  v_unit_price numeric(12,2);
  v_item_currency text;
  v_line_key text;
  v_line_total numeric(12,2);
  v_total numeric(12,2) := 0;
  v_prev_curr_total numeric(12,2);
  v_totals_by_currency jsonb := '{}'::jsonb;
  v_merged_map jsonb := '{}'::jsonb;
  v_merged_order text[] := array[]::text[];
  v_existing_line jsonb;
  v_new_qty int;
  v_verified_items jsonb := '[]'::jsonb;
  v_paid_expired boolean;
  v_is_pro boolean;
  v_limit int;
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

  v_paid_expired := public.is_store_subscription_expired(v_store.id);
  v_is_pro := public.is_store_pro_active(v_store.id);
  v_limit := public.get_store_effective_product_limit(v_store.id);

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_qty <= 0 then
      raise exception 'كمية المنتج غير صالحة.';
    end if;

    select p.id, p.product_code, p.name, p.price, p.currency, p.stock, p.is_active, coalesce(p.options, '[]'::jsonb) as options
      into v_product
    from public.products p
    where p.id = (v_item->>'product_id')::uuid
      and p.store_id = v_store.id;

    if not found or not v_product.is_active then
      raise exception 'أحد المنتجات المطلوبة غير متاح حالياً.';
    end if;

    if v_paid_expired then
      select rn into v_product_rank from (
        select id, row_number() over (order by created_at asc, id asc) as rn
        from public.products
        where store_id = v_store.id
      ) ranked where id = v_product.id;

      if coalesce(v_product_rank, 999999) > v_limit then
        raise exception 'المنتج "%" غير متاح حالياً.', v_product.name;
      end if;
    elsif not v_is_pro then
      select rn into v_product_rank from (
        select id, row_number() over (order by created_at asc, id asc) as rn
        from public.products
        where store_id = v_store.id
          and is_active = true
      ) ranked where id = v_product.id;

      if coalesce(v_product_rank, 999999) > v_limit then
        raise exception 'المنتج "%" غير متاح حالياً.', v_product.name;
      end if;
    end if;

    if v_product.stock <= 0 then
      raise exception 'المنتج "%" منتهي الكمية.', v_product.name;
    end if;

    select *
      into v_opt
    from public.validate_and_price_product_options(
      v_product.options,
      v_item->'selected_options',
      v_product.name
    );

    v_unit_price := round(v_product.price + coalesce(v_opt.price_delta, 0), 2);
    v_item_currency := case
      when v_store.currency = 'UNSPECIFIED' then coalesce(v_product.currency, 'YER')
      else v_store.currency
    end;
    v_line_key := public.build_order_line_key(v_product.id, v_opt.clean_options);

    if v_merged_map ? v_line_key then
      v_existing_line := v_merged_map->v_line_key;
      v_new_qty := coalesce((v_existing_line->>'quantity')::int, 0) + v_qty;
      v_line_total := round(v_unit_price * v_new_qty, 2);
      v_existing_line := jsonb_set(v_existing_line, array['quantity'], to_jsonb(v_new_qty), true);
      v_existing_line := jsonb_set(v_existing_line, array['line_total'], to_jsonb(v_line_total), true);
      v_merged_map := jsonb_set(v_merged_map, array[v_line_key], v_existing_line, true);
    else
      v_line_total := round(v_unit_price * v_qty, 2);
      v_merged_order := array_append(v_merged_order, v_line_key);
      v_merged_map := jsonb_set(
        v_merged_map,
        array[v_line_key],
        jsonb_build_object(
          'line_key', v_line_key,
          'product_id', v_product.id,
          'product_code', v_product.product_code,
          'name', v_product.name,
          'selected_options', coalesce(v_opt.clean_options, '{}'::jsonb),
          'options_label', v_opt.options_label,
          'price', v_unit_price,
          'currency', v_item_currency,
          'quantity', v_qty,
          'line_total', v_line_total
        ),
        true
      );
    end if;
  end loop;

  foreach v_line_key in array v_merged_order loop
    v_existing_line := v_merged_map->v_line_key;
    v_line_total := coalesce((v_existing_line->>'line_total')::numeric, 0);
    v_item_currency := coalesce(v_existing_line->>'currency', 'YER');
    v_total := v_total + v_line_total;

    v_prev_curr_total := coalesce((v_totals_by_currency->>v_item_currency)::numeric, 0);
    v_totals_by_currency := jsonb_set(
      v_totals_by_currency,
      array[v_item_currency],
      to_jsonb(v_prev_curr_total + v_line_total),
      true
    );

    v_verified_items := v_verified_items || jsonb_build_array(v_existing_line);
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

grant execute on function public.place_order(text, text, text, text, jsonb, text) to anon, authenticated;

-- ============================================================================
-- 6. EARLY-UPGRADE STACKING DURING ACTIVE TRIAL (DEPOSITS & GIFT CODES)
-- ============================================================================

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
    -- Stack onto remaining days of active paid subscription OR active trial (early-upgrade bonus!)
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
       and v_cur_sub.status in ('active', 'trial')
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

    perform set_config('dukany.bypass_store_admin_guard', 'on', true);

    update public.stores
    set is_featured = true,
        featured_until = v_new_featured_until
    where id = v_dep.store_id;

    perform set_config('dukany.bypass_store_admin_guard', 'off', true);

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

-- Also update `preview_platform_gift_code` & `redeem_platform_gift_code` to stack onto active trial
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
       and v_sub.status in ('active', 'trial')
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
      v_ineligible_reason := 'تفعيل حصص المنتجات الإضافية متاح فقط للمشتركين في الباقة الاحترافية المدفوعة السارية.';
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

    if v_sub.sub_id is not null
       and coalesce(v_sub.plan_code, 'free') <> 'free'
       and v_sub.status in ('active', 'trial')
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
      raise exception 'تفعيل حصص المنتجات الإضافية متاح فقط للمشتركين في الباقة الاحترافية المدفوعة السارية.';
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
