-- ============================================================================
-- Sallatak (سلتك) Database Update #029
-- Exclude self-orders (matching store's own WhatsApp number) from
-- verification eligibility completed-orders count.
-- ============================================================================

create or replace function public.get_store_eligible_completed_orders_count(
  p_store_id uuid
)
returns int
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_store record;
  v_store_phone text;
  v_count int := 0;
begin
  select id, owner_id, whatsapp
    into v_store
  from public.stores
  where id = p_store_id
  limit 1;

  if not found then
    return 0;
  end if;

  if auth.uid() is not null
     and v_store.owner_id <> auth.uid()
     and not public.is_admin() then
    raise exception 'لا تملك صلاحية عرض إحصائيات هذا المتجر.';
  end if;

  v_store_phone := nullif(
    public.normalize_customer_phone_for_store(p_store_id, v_store.whatsapp),
    ''
  );

  select count(*)::int
    into v_count
  from public.orders o
  left join public.customers c on c.id = o.customer_id
  where o.store_id = p_store_id
    and o.status = 'completed'
    and (
      v_store_phone is null
      or coalesce(c.phone, '') <> v_store_phone
    );

  return coalesce(v_count, 0);
end;
$$;

grant execute on function public.get_store_eligible_completed_orders_count(uuid) to authenticated;

-- Update shared eligibility checker to exclude self-orders matching store WhatsApp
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
    v_completed_orders := public.get_store_eligible_completed_orders_count(p_store_id);

    if v_completed_orders < v_min_completed_orders then
      return format('يجب إكمال %s طلبات من عملاء حقيقيين على الأقل للتأهل للتوثيق (لديك %s طلب مؤهل مكتمل حالياً؛ لا تُحتسب الطلبات المسجّلة بنفس رقم واتساب المتجر).', v_min_completed_orders, v_completed_orders);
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
