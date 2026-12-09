-- ============================================================================
-- Update #022: Verification Eligibility Rules (شروط أهلية التوثيق)
-- Defaults:
--   - min_store_age_days: 30 يوماً
--   - min_completed_orders: 10 طلبات مكتملة
--   - min_available_products: 5 منتجات متوفرة (stock > 0)
--   - require_complete_profile: true (الشعار، الوصف، المدينة، العنوان، ساعات العمل، ورقم التواصل)
-- Admin can edit all thresholds anytime from /admin/settings (0 disables any numeric rule)
-- ============================================================================

-- 1. دمج القيم الافتراضية لقيود التوثيق داخل featured_pricing مع الحفاظ على أي أسعار معدّلة سابقاً
insert into public.platform_settings (key, value)
values (
  'featured_pricing',
  jsonb_build_object(
    'monthly_price_sar', 15,
    'monthly_days', 30,
    'yearly_price_sar', 50,
    'yearly_days', 365,
    'min_store_age_days', 30,
    'min_completed_orders', 10,
    'min_available_products', 5,
    'require_complete_profile', true
  )
)
on conflict (key) do update set
  value = jsonb_build_object(
    'monthly_price_sar', 15,
    'monthly_days', 30,
    'yearly_price_sar', 50,
    'yearly_days', 365,
    'min_store_age_days', 30,
    'min_completed_orders', 10,
    'min_available_products', 5,
    'require_complete_profile', true
  ) || coalesce(public.platform_settings.value, '{}'::jsonb),
  updated_at = now();

-- 2. تحديث دالة التحقق من طلبات الإيداع لفرض شروط أهلية التوثيق على مستوى قاعدة البيانات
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
    new.amount := (new.requested_extra_slots / coalesce(v_pro_plan.extra_slot_size, 10))
                  * coalesce(v_pro_plan.extra_slot_price_sar, 5);
    new.currency := 'SAR';
  elsif new.request_type = 'store_featured' then
    if coalesce(v_store.status, 'active') <> 'active' then
      raise exception 'لا يمكن طلب توثيق متجر غير نشط أو موقوف.';
    end if;

    if v_sub.sub_id is null
       or coalesce(v_sub.plan_code, 'free') = 'free'
       or v_sub.status <> 'active'
       or public.is_store_subscription_expired(new.store_id) then
      raise exception 'ميزة توثيق وتمييز المتجر متاحة فقط لمشتركي الباقة الاحترافية السارية.';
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

    v_min_age_days := greatest(coalesce((v_pricing->>'min_store_age_days')::int, 30), 0);
    v_min_completed_orders := greatest(coalesce((v_pricing->>'min_completed_orders')::int, 10), 0);
    v_min_available_products := greatest(coalesce((v_pricing->>'min_available_products')::int, 5), 0);
    v_require_profile := coalesce((v_pricing->>'require_complete_profile')::boolean, true);

    -- 1. التحقق من عمر المتجر بالأيام
    if v_min_age_days > 0 then
      v_store_age_days := greatest(floor(extract(epoch from (now() - v_store.created_at)) / 86400)::int, 0);
      if v_store_age_days < v_min_age_days then
        raise exception 'يجب أن يمر % يوماً على الأقل منذ إنشاء المتجر للتأهل للتوثيق (مر % يوماً حتى الآن).', v_min_age_days, v_store_age_days;
      end if;
    end if;

    -- 2. التحقق من عدد الطلبات المكتملة
    if v_min_completed_orders > 0 then
      select count(*)::int into v_completed_orders
      from public.orders
      where store_id = new.store_id
        and status = 'completed';

      if v_completed_orders < v_min_completed_orders then
        raise exception 'يجب إكمال % طلبات على الأقل للتأهل للتوثيق (لديك % طلب مكتمل حالياً).', v_min_completed_orders, v_completed_orders;
      end if;
    end if;

    -- 3. التحقق من عدد المنتجات المتوفرة (stock > 0)
    if v_min_available_products > 0 then
      select count(*)::int into v_available_products
      from public.products
      where store_id = new.store_id
        and coalesce(stock, 0) > 0;

      if v_available_products < v_min_available_products then
        raise exception 'يجب توفر % منتجات متاحة في المخزون على الأقل للتأهل للتوثيق (لديك % منتج متوفر حالياً).', v_min_available_products, v_available_products;
      end if;
    end if;

    -- 4. التحقق من اكتمال هوية وبيانات المتجر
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
        raise exception 'يرجى استكمال هوية وبيانات المتجر أولاً للتأهل للتوثيق: %.', array_to_string(v_missing, '، ');
      end if;
    end if;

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
