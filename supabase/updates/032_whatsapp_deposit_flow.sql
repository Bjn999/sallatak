-- ============================================================================
-- Migration 032: Dual-Mode Deposit Flow (WhatsApp Request vs Direct Receipt)
-- ============================================================================
-- 1. Allow public.deposit_requests.receipt_path to be nullable so merchants
--    can submit upgrade / featured / extra-slots requests without uploading
--    a receipt upfront when WhatsApp request mode is active.
-- 2. Add public.deposit_requests.payment_method ('whatsapp_request' | 'direct_receipt')
--    to distinguish WhatsApp-coordinated requests from direct-receipt uploads.
-- 3. Seed platform_settings key 'deposit_flow' defaulting to 'whatsapp_request'
--    so new merchants request first and pay via WhatsApp; Admin can toggle to
--    'direct_receipt' anytime from /admin/settings.
-- 4. Update public.validate_deposit_request() to enforce active mode rules and
--    prevent duplicate pending requests of the same type per store.
-- ============================================================================

-- 1. Make receipt_path nullable and add payment_method column
alter table public.deposit_requests
  alter column receipt_path drop not null;

alter table public.deposit_requests
  add column if not exists payment_method text not null default 'direct_receipt';

alter table public.deposit_requests
  drop constraint if exists deposit_requests_payment_method_check;

alter table public.deposit_requests
  add constraint deposit_requests_payment_method_check
  check (payment_method in ('whatsapp_request', 'direct_receipt'));

-- 2. Seed platform_settings 'deposit_flow' (defaults to whatsapp_request)
insert into public.platform_settings (key, value)
values (
  'deposit_flow',
  jsonb_build_object(
    'mode', 'whatsapp_request',
    'whatsapp_number', '967733182782'
  )
)
on conflict (key) do nothing;

-- 3. Update validate_deposit_request() trigger function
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
  v_flow_mode text;
begin
  select id, status
    into v_store
  from public.stores
  where id = new.store_id
  limit 1;

  if not found then
    raise exception 'المتجر غير موجود.';
  end if;

  -- Prevent duplicate pending requests of the same type for the same store
  if exists (
    select 1
    from public.deposit_requests dr
    where dr.store_id = new.store_id
      and dr.request_type = new.request_type
      and dr.status = 'pending'
  ) then
    raise exception 'لديك طلب مماثل قيد المراجعة حالياً؛ يرجى انتظار البت فيه أو التواصل معنا عبر واتساب.';
  end if;

  -- Read active platform deposit flow mode
  select coalesce(value->>'mode', 'whatsapp_request')
    into v_flow_mode
  from public.platform_settings
  where key = 'deposit_flow'
  limit 1;

  v_flow_mode := coalesce(v_flow_mode, 'whatsapp_request');
  if v_flow_mode not in ('whatsapp_request', 'direct_receipt') then
    v_flow_mode := 'whatsapp_request';
  end if;

  new.receipt_path := nullif(trim(coalesce(new.receipt_path, '')), '');

  if v_flow_mode = 'direct_receipt' and new.receipt_path is null then
    raise exception 'يرجى رفع صورة أو ملف PDF لسند الإيداع قبل إرسال الطلب.';
  end if;

  if new.receipt_path is not null then
    new.payment_method := 'direct_receipt';
  else
    new.payment_method := 'whatsapp_request';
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
      raise exception 'لا يمكن إرسال طلب دفع لباقة مجانية.';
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
    raise exception 'نوع الطلب غير معروف.';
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
      raise exception 'هذا الكود هو بطاقة تفعيل فورية وليس كود خصم؛ يمكنك تفعيله مباشرة بدون طلب دفع.';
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

-- 4. Update admin in-app notification title based on payment_method
create or replace function public.trg_fn_notify_new_deposit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store_name text;
  v_type_label text;
  v_title text;
  v_admin record;
begin
  select s.name into v_store_name
  from public.stores s
  where s.id = new.store_id;

  v_type_label := case new.request_type
    when 'store_featured' then
      case when new.featured_period = 'yearly' then 'توثيق متجر (سنوي)' else 'توثيق متجر (شهري)' end
    when 'extra_slots' then
      'زيادة +' || coalesce(new.requested_extra_slots, 10)::text || ' منتج'
    else
      'ترقية للباقة الاحترافية'
  end;

  v_title := case
    when coalesce(new.payment_method, 'direct_receipt') = 'whatsapp_request'
      then 'طلب ترقية / دفع جديد (واتساب)'
    else 'سند إيداع جديد للمراجعة'
  end;

  for v_admin in
    select id from public.profiles where role = 'admin'
  loop
    insert into public.notifications (user_id, type, title, body, url, metadata)
    values (
      v_admin.id,
      'new_deposit',
      v_title,
      'متجر "' || coalesce(v_store_name, 'متجر') || '" · ' || v_type_label || ' (' || rtrim(to_char(coalesce(new.amount, 0), 'FM999,999,999,990.99'), '.') || ' ر.س)',
      '/admin/deposits',
      jsonb_build_object(
        'deposit_id', new.id,
        'store_id', new.store_id,
        'payment_method', coalesce(new.payment_method, 'direct_receipt')
      )
    );
  end loop;

  return new;
end;
$$;
