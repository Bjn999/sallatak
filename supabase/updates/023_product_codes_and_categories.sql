-- ============================================================================
-- Sallatak (سلتك) Database Update #023:
-- 1. Auto-generated immutable Product Code (`product_code`, e.g. P-1001) per store
--    using an atomic store counter (`stores.next_product_number`) so deleted
--    numbers are never reused.
-- 2. Refactor `inventory_logs` to store `product_code` instead of `product_name`
--    and update `trg_fn_log_product_stock_movement` + order RPCs (`place_order`,
--    `update_order_items`, `create_order_return`) to carry `product_code`.
-- 3. Internal Store Product Categories (`public.product_categories`) with
--    plan limits (3 for Free, 30 for Pro Annual), subscription expiry lockout,
--    safe deletion (`ON DELETE SET NULL`), and cross-store integrity checks.
-- 4. Upgrade `get_public_store_products` to return `product_code`, active
--    category metadata, and automatic `sold_count` (for "الأكثر مبيعاً").
-- ============================================================================

-- ============================================================================
-- 1. ATOMIC PRODUCT CODE COUNTER & IMMUTABLE `products.product_code`
-- ============================================================================
alter table public.stores
  add column if not exists next_product_number integer not null default 1001
  check (next_product_number >= 1001);

alter table public.products
  add column if not exists product_code text;

-- Backfill existing products per store in chronological order (P-1001, P-1002, ...)
do $$
declare
  v_store record;
  v_prod record;
  v_next_num int;
  v_max_existing int;
begin
  perform set_config('dukany.bypass_product_guard', 'on', true);
  for v_store in select id, next_product_number from public.stores loop
    select coalesce(max(
      case
        when p.product_code ~ '^P-[0-9]+$' then substr(p.product_code, 3)::int
        else null
      end
    ), 1000)
      into v_max_existing
    from public.products p
    where p.store_id = v_store.id;

    v_next_num := greatest(coalesce(v_store.next_product_number, 1001), v_max_existing + 1);

    for v_prod in
      select id
      from public.products
      where store_id = v_store.id
        and (product_code is null or trim(product_code) = '')
      order by created_at asc, id asc
    loop
      update public.products
      set product_code = 'P-' || v_next_num::text
      where id = v_prod.id;

      v_next_num := v_next_num + 1;
    end loop;

    update public.stores
    set next_product_number = v_next_num
    where id = v_store.id;
  end loop;
end $$;

alter table public.products
  alter column product_code set not null;

create unique index if not exists products_store_product_code_unique_idx
  on public.products (store_id, product_code);

-- Trigger to auto-assign `product_code` on INSERT and lock it against UPDATE
create or replace function public.trg_fn_assign_and_lock_product_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seq int;
begin
  if tg_op = 'INSERT' then
    update public.stores
    set next_product_number = next_product_number + 1
    where id = new.store_id
    returning next_product_number - 1 into v_seq;

    if v_seq is null then
      raise exception 'المتجر غير موجود.';
    end if;

    new.product_code := 'P-' || v_seq::text;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.product_code is distinct from old.product_code then
      raise exception 'لا يمكن تعديل رقم المنتج بعد إنشائه.';
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_z_assign_product_code on public.products;
create trigger trg_z_assign_product_code
before insert or update on public.products
for each row execute procedure public.trg_fn_assign_and_lock_product_code();

-- ============================================================================
-- 2. INVENTORY LOGS: STORE `product_code` INSTEAD OF `product_name`
-- ============================================================================
alter table public.inventory_logs
  add column if not exists product_code text;

-- Backfill existing logs from live products where linked
update public.inventory_logs il
set product_code = p.product_code
from public.products p
where il.product_id = p.id
  and (il.product_code is null or trim(il.product_code) = '');

-- Fallback marker for pre-migration logs of already-deleted products
update public.inventory_logs
set product_code = '—'
where product_code is null or trim(product_code) = '';

alter table public.inventory_logs
  alter column product_code set not null;

alter table public.inventory_logs
  drop column if exists product_name;

create index if not exists inventory_logs_store_code_created_idx
  on public.inventory_logs (store_id, product_code, created_at desc);

-- Update stock movement audit trigger to record `product_code`
create or replace function public.trg_fn_log_product_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cfg_reason text;
  v_cfg_order_id_text text;
  v_cfg_order_id uuid;
  v_cfg_order_code text;
  v_cfg_note text;
  v_diff int;
  v_reason text;
  v_is_order_event boolean := false;
begin
  if tg_op = 'INSERT' then
    if coalesce(new.stock, 0) > 0 then
      insert into public.inventory_logs (
        store_id, product_id, product_code, movement_type, reason,
        quantity, stock_before, stock_after
      ) values (
        new.store_id, new.id, new.product_code, 'in', 'initial_stock',
        new.stock, 0, new.stock
      );
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if coalesce(old.stock, 0) > 0
       and exists (select 1 from public.stores s where s.id = old.store_id) then
      insert into public.inventory_logs (
        store_id, product_id, product_code, movement_type, reason,
        quantity, stock_before, stock_after
      ) values (
        old.store_id, null, old.product_code, 'out', 'product_deleted',
        old.stock, old.stock, 0
      );
    end if;
    return old;
  end if;

  -- UPDATE OF stock
  if new.stock is not distinct from old.stock then
    return new;
  end if;

  v_diff := coalesce(new.stock, 0) - coalesce(old.stock, 0);
  v_cfg_reason := nullif(trim(coalesce(current_setting('dukany.stock_log_reason', true), '')), '');
  v_cfg_order_id_text := nullif(trim(coalesce(current_setting('dukany.stock_log_order_id', true), '')), '');
  v_cfg_order_code := nullif(trim(coalesce(current_setting('dukany.stock_log_order_code', true), '')), '');
  v_cfg_note := nullif(trim(coalesce(current_setting('dukany.stock_log_note', true), '')), '');

  if v_cfg_order_id_text is not null then
    begin
      v_cfg_order_id := v_cfg_order_id_text::uuid;
    exception when others then
      v_cfg_order_id := null;
    end;
  end if;

  if v_diff > 0 then
    if v_cfg_reason in ('order_cancel_restock', 'order_edit_restock', 'order_return_restock') then
      v_reason := v_cfg_reason;
      v_is_order_event := true;
    else
      v_reason := 'manual_restock';
    end if;

    insert into public.inventory_logs (
      store_id, product_id, product_code, movement_type, reason,
      quantity, stock_before, stock_after,
      order_id, order_code, note
    ) values (
      new.store_id, new.id, new.product_code, 'in', v_reason,
      v_diff, coalesce(old.stock, 0), coalesce(new.stock, 0),
      case when v_is_order_event then v_cfg_order_id else null end,
      case when v_is_order_event then v_cfg_order_code else null end,
      case when v_is_order_event then v_cfg_note else null end
    );
  elsif v_diff < 0 then
    if v_cfg_reason in ('order_sale', 'order_edit_deduct') then
      v_reason := v_cfg_reason;
      v_is_order_event := true;
    else
      v_reason := 'manual_deduct';
    end if;

    insert into public.inventory_logs (
      store_id, product_id, product_code, movement_type, reason,
      quantity, stock_before, stock_after,
      order_id, order_code, note
    ) values (
      new.store_id, new.id, new.product_code, 'out', v_reason,
      abs(v_diff), coalesce(old.stock, 0), coalesce(new.stock, 0),
      case when v_is_order_event then v_cfg_order_id else null end,
      case when v_is_order_event then v_cfg_order_code else null end,
      case when v_is_order_event then v_cfg_note else null end
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_log_product_stock_movement on public.products;
create trigger trg_log_product_stock_movement
after insert or update of stock or delete on public.products
for each row execute procedure public.trg_fn_log_product_stock_movement();

-- ============================================================================
-- 3. INTERNAL STORE PRODUCT CATEGORIES (`public.product_categories`)
-- ============================================================================
create table if not exists public.product_categories (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index if not exists product_categories_store_name_unique_idx
  on public.product_categories (store_id, lower(trim(name)));

create index if not exists product_categories_store_sort_idx
  on public.product_categories (store_id, sort_order asc, created_at asc);

alter table public.products
  add column if not exists category_id uuid references public.product_categories(id) on delete set null;

create index if not exists products_store_category_idx
  on public.products (store_id, category_id);

-- Helper: Category limit by subscription plan (3 for Free, 30 for Pro Annual)
create or replace function public.get_store_category_limit(p_store_id uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select
      case
        when coalesce(p.code, 'free') = 'free' then 3
        else 30
      end
    from public.store_subscriptions ss
    join public.plans p on p.id = ss.plan_id
    where ss.store_id = p_store_id
      and ss.is_current = true
    limit 1
  ), 3);
$$;

grant execute on function public.get_store_category_limit(uuid) to authenticated;

-- Guard trigger on `product_categories`: subscription expiry lockout + plan limit
create or replace function public.guard_product_category_mutations()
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
begin
  if tg_op in ('INSERT', 'UPDATE') then
    new.name := trim(coalesce(new.name, ''));
    if length(new.name) < 1 or length(new.name) > 40 then
      raise exception 'يجب أن يكون اسم القسم بين حرف واحد و40 حرفاً.';
    end if;
  end if;

  if auth.uid() is not null then
    select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin')
      into v_is_admin;
  else
    v_is_admin := true;
  end if;

  if v_is_admin then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  v_store_id := case when tg_op = 'DELETE' then old.store_id else new.store_id end;
  v_expired := public.is_store_subscription_expired(v_store_id);

  if v_expired then
    raise exception 'انتهت صلاحية اشتراك المتجر. يرجى تجديد الاشتراك لرفع القيد عن إدارة الأقسام.';
  end if;

  if tg_op = 'INSERT' then
    v_limit := public.get_store_category_limit(v_store_id);
    select count(*) into v_current_count
    from public.product_categories
    where store_id = v_store_id;

    if v_current_count >= v_limit then
      if v_limit <= 3 then
        raise exception 'وصلت إلى الحد الأقصى للأقسام في الباقة المجانية (% أقسام). قم بالترقية للباقة الاحترافية لإضافة حتى 30 قسماً.', v_limit;
      else
        raise exception 'وصلت إلى الحد الأقصى المسموح به للأقسام (% قسماً).', v_limit;
      end if;
    end if;
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists trg_guard_product_category_mutations on public.product_categories;
create trigger trg_guard_product_category_mutations
before insert or update or delete on public.product_categories
for each row execute procedure public.guard_product_category_mutations();

-- Upgrade product guard trigger to also enforce category ownership (multi-tenant safety)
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
begin
  -- Validate logical field limits & category ownership on INSERT/UPDATE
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
  end if;

  if current_setting('dukany.bypass_product_guard', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if auth.uid() is not null then
    select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin')
      into v_is_admin;
  else
    v_is_admin := true;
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

-- RLS Policies for `public.product_categories`
alter table public.product_categories enable row level security;

drop policy if exists "public read active store categories" on public.product_categories;
create policy "public read active store categories"
on public.product_categories
for select
to anon, authenticated
using (
  is_active = true
  and exists (
    select 1
    from public.stores s
    where s.id = store_id
      and coalesce(s.status, 'active') = 'active'
  )
);

drop policy if exists "owners manage own store categories" on public.product_categories;
create policy "owners manage own store categories"
on public.product_categories
for all
to authenticated
using (
  exists (
    select 1
    from public.stores s
    where s.id = store_id
      and s.owner_id = auth.uid()
  )
)
with check (
  exists (
    select 1
    from public.stores s
    where s.id = store_id
      and s.owner_id = auth.uid()
  )
);

drop policy if exists "admins manage all store categories" on public.product_categories;
create policy "admins manage all store categories"
on public.product_categories
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- ============================================================================
-- 4. UPGRADE `get_public_store_products` (CODES + CATEGORIES + BEST SELLERS)
-- ============================================================================
drop function if exists public.get_public_store_products(text);
create or replace function public.get_public_store_products(p_store_slug text)
returns table (
  id uuid,
  product_code text,
  name text,
  price numeric(12,2),
  currency text,
  stock int,
  description text,
  image_url text,
  images text[],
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
        case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end as eff_currency,
        p.stock,
        p.description,
        p.image_url,
        p.images,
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
      r.id,
      r.product_code,
      r.name,
      r.price,
      r.eff_currency,
      r.stock,
      r.description,
      r.image_url,
      r.images,
      r.cat_id,
      r.cat_name,
      r.cat_sort_order,
      r.sold_qty,
      r.created_at
    from ranked r
    where r.rn <= 50 and r.is_active = true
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
      case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end,
      p.stock,
      p.description,
      p.image_url,
      p.images,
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

-- ============================================================================
-- 5. INCLUDE `product_code` IN ORDER & RETURN ITEMS JSONB
-- ============================================================================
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

    select p.id, p.product_code, p.name, p.price, p.currency, p.stock, p.is_active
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
        'product_code', v_product.product_code,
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

grant execute on function public.place_order(text, text, text, text, jsonb, text) to anon, authenticated;

create or replace function public.update_order_items(
  p_order_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_order_code text;
  v_store_currency text;
  v_old_map jsonb := '{}'::jsonb;
  v_old_price_map jsonb := '{}'::jsonb;
  v_old_curr_map jsonb := '{}'::jsonb;
  v_new_map jsonb := '{}'::jsonb;
  v_item jsonb;
  v_pid text;
  v_qty int;
  v_old_qty int;
  v_new_qty int;
  v_delta int;
  v_product record;
  v_unit_price numeric(12,2);
  v_item_currency text;
  v_line_total numeric(12,2);
  v_total numeric(12,2) := 0;
  v_verified_items jsonb := '[]'::jsonb;
  v_all_pid text;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'لا يمكن حفظ طلب فارغ. إذا كنت تريد حذف جميع الأصناف، قم بإلغاء الطلب بدلاً من ذلك.';
  end if;

  select o.*, s.currency as store_currency
    into v_order
  from public.orders o
  join public.stores s on s.id = o.store_id
  where o.id = p_order_id
    and s.owner_id = auth.uid()
  for update of o;

  if not found then
    raise exception 'الطلب غير موجود أو لا تملك صلاحية تعديله.';
  end if;

  if v_order.status not in ('new', 'processing') then
    raise exception 'لا يمكن تعديل أصناف الطلب بعد إكماله أو إلغائه.';
  end if;

  v_store_currency := coalesce(v_order.store_currency, 'YER');
  v_order_code := '#' || upper(substr(replace(v_order.id::text, '-', ''), 1, 6));

  for v_item in select * from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) loop
    v_pid := coalesce(v_item->>'product_id', v_item->>'id');
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_pid is not null and v_qty > 0 then
      v_old_map := jsonb_set(
        v_old_map,
        array[v_pid],
        to_jsonb(coalesce((v_old_map->>v_pid)::int, 0) + v_qty),
        true
      );
      if v_item ? 'price' then
        v_old_price_map := jsonb_set(v_old_price_map, array[v_pid], to_jsonb((v_item->>'price')::numeric), true);
      end if;
      if v_item ? 'currency' then
        v_old_curr_map := jsonb_set(v_old_curr_map, array[v_pid], to_jsonb(v_item->>'currency'), true);
      end if;
    end if;
  end loop;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := coalesce(v_item->>'product_id', v_item->>'id');
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_pid is null or v_qty <= 0 then
      raise exception 'بيانات الأصناف أو الكميات غير صالحة.';
    end if;
    v_new_map := jsonb_set(
      v_new_map,
      array[v_pid],
      to_jsonb(coalesce((v_new_map->>v_pid)::int, 0) + v_qty),
      true
    );
  end loop;

  if v_order.status = 'processing' and v_order.stock_deducted then
    perform set_config('dukany.bypass_product_guard', 'on', true);
    perform set_config('dukany.stock_log_order_id', v_order.id::text, true);
    perform set_config('dukany.stock_log_order_code', v_order_code, true);
    perform set_config('dukany.stock_log_note', '', true);

    for v_all_pid in
      select distinct k
      from (
        select jsonb_object_keys(v_old_map) as k
        union
        select jsonb_object_keys(v_new_map) as k
      ) keys
      order by k asc
    loop
      v_old_qty := coalesce((v_old_map->>v_all_pid)::int, 0);
      v_new_qty := coalesce((v_new_map->>v_all_pid)::int, 0);
      v_delta := v_new_qty - v_old_qty;

      if v_delta > 0 then
        select id, name, stock
          into v_product
        from public.products
        where id = v_all_pid::uuid and store_id = v_order.store_id
        for update;

        if not found then
          raise exception 'أحد المنتجات المحددة غير موجود في المتجر.';
        end if;

        if v_product.stock < v_delta then
          raise exception 'المخزون غير كافٍ للزيادة على المنتج "%" (المتوفر: %، الزيادة المطلوبة: %).',
            v_product.name, v_product.stock, v_delta;
        end if;

        perform set_config('dukany.stock_log_reason', 'order_edit_deduct', true);
        update public.products
        set stock = stock - v_delta
        where id = v_product.id;
      elsif v_delta < 0 then
        perform set_config('dukany.stock_log_reason', 'order_edit_restock', true);
        update public.products
        set stock = stock + abs(v_delta)
        where id = v_all_pid::uuid and store_id = v_order.store_id;
      end if;
    end loop;

    perform set_config('dukany.stock_log_reason', '', true);
  end if;

  for v_all_pid in select jsonb_object_keys(v_new_map) loop
    v_new_qty := (v_new_map->>v_all_pid)::int;

    select id, product_code, name, price, currency
      into v_product
    from public.products
    where id = v_all_pid::uuid and store_id = v_order.store_id;

    if not found then
      raise exception 'أحد المنتجات المحددة لم يعد موجوداً في الكتالوج.';
    end if;

    if v_old_price_map ? v_all_pid then
      v_unit_price := (v_old_price_map->>v_all_pid)::numeric;
    else
      v_unit_price := v_product.price;
    end if;

    if v_old_curr_map ? v_all_pid then
      v_item_currency := v_old_curr_map->>v_all_pid;
    else
      v_item_currency := case
        when v_store_currency = 'UNSPECIFIED' then coalesce(v_product.currency, 'YER')
        else v_store_currency
      end;
    end if;

    v_line_total := v_unit_price * v_new_qty;
    v_total := v_total + v_line_total;

    v_verified_items := v_verified_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'product_code', v_product.product_code,
        'name', v_product.name,
        'price', v_unit_price,
        'currency', v_item_currency,
        'quantity', v_new_qty,
        'line_total', v_line_total
      )
    );
  end loop;

  update public.orders
  set items = v_verified_items, total = v_total
  where id = v_order.id;

  return jsonb_build_object(
    'order_id', v_order.id,
    'total', v_total,
    'items', v_verified_items,
    'status', v_order.status,
    'stock_deducted', v_order.stock_deducted
  );
end;
$$;

grant execute on function public.update_order_items(uuid, jsonb) to authenticated;

create or replace function public.create_order_return(
  p_order_id uuid,
  p_items jsonb,
  p_restock boolean default true,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_order_code text;
  v_store_currency text;
  v_ordered_qty_map jsonb := '{}'::jsonb;
  v_ordered_item_map jsonb := '{}'::jsonb;
  v_prev_returned_map jsonb := '{}'::jsonb;
  v_ret_row record;
  v_item jsonb;
  v_pid text;
  v_qty int;
  v_max_returnable int;
  v_orig_item jsonb;
  v_prod_code text;
  v_unit_price numeric(12,2);
  v_item_currency text;
  v_line_total numeric(12,2);
  v_return_total numeric(12,2) := 0;
  v_verified_items jsonb := '[]'::jsonb;
  v_created public.order_returns%rowtype;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'يرجى تحديد صنف واحد على الأقل للإرجاع.';
  end if;

  select o.*, s.currency as store_currency
    into v_order
  from public.orders o
  join public.stores s on s.id = o.store_id
  where o.id = p_order_id
    and s.owner_id = auth.uid()
  for update of o;

  if not found then
    raise exception 'الطلب غير موجود أو لا تملك صلاحية تعديله.';
  end if;

  if v_order.status <> 'completed' then
    raise exception 'تسجيل المرتجع متاح للطلبات المكتملة فقط.';
  end if;

  v_store_currency := coalesce(v_order.store_currency, 'YER');
  v_order_code := '#' || upper(substr(replace(v_order.id::text, '-', ''), 1, 6));

  for v_item in select * from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) loop
    v_pid := coalesce(v_item->>'product_id', v_item->>'id');
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_pid is not null and v_qty > 0 then
      v_ordered_qty_map := jsonb_set(
        v_ordered_qty_map,
        array[v_pid],
        to_jsonb(coalesce((v_ordered_qty_map->>v_pid)::int, 0) + v_qty),
        true
      );
      v_ordered_item_map := jsonb_set(v_ordered_item_map, array[v_pid], v_item, true);
    end if;
  end loop;

  for v_ret_row in select items from public.order_returns where order_id = v_order.id loop
    for v_item in select * from jsonb_array_elements(coalesce(v_ret_row.items, '[]'::jsonb)) loop
      v_pid := coalesce(v_item->>'product_id', v_item->>'id');
      v_qty := coalesce((v_item->>'quantity')::int, 0);
      if v_pid is not null and v_qty > 0 then
        v_prev_returned_map := jsonb_set(
          v_prev_returned_map,
          array[v_pid],
          to_jsonb(coalesce((v_prev_returned_map->>v_pid)::int, 0) + v_qty),
          true
        );
      end if;
    end loop;
  end loop;

  if coalesce(p_restock, true) then
    perform set_config('dukany.bypass_product_guard', 'on', true);
    perform set_config('dukany.stock_log_reason', 'order_return_restock', true);
    perform set_config('dukany.stock_log_order_id', v_order.id::text, true);
    perform set_config('dukany.stock_log_order_code', v_order_code, true);
    perform set_config('dukany.stock_log_note', coalesce(trim(p_reason), ''), true);
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := coalesce(v_item->>'product_id', v_item->>'id');
    v_qty := coalesce((v_item->>'quantity')::int, 0);

    if v_pid is null or v_qty <= 0 then
      raise exception 'كمية الإرجاع غير صالحة.';
    end if;

    if not (v_ordered_qty_map ? v_pid) then
      raise exception 'أحد الأصناف المحددة غير موجود في هذا الطلب.';
    end if;

    v_max_returnable := (v_ordered_qty_map->>v_pid)::int - coalesce((v_prev_returned_map->>v_pid)::int, 0);

    if v_qty > v_max_returnable then
      raise exception 'الكمية المطلوب إرجاعها تتجاوز الكمية المتبقية القابلة للإرجاع (%).', v_max_returnable;
    end if;

    v_prev_returned_map := jsonb_set(
      v_prev_returned_map,
      array[v_pid],
      to_jsonb(coalesce((v_prev_returned_map->>v_pid)::int, 0) + v_qty),
      true
    );

    v_orig_item := v_ordered_item_map->v_pid;
    v_prod_code := nullif(trim(coalesce(v_orig_item->>'product_code', '')), '');
    if v_prod_code is null then
      select product_code into v_prod_code
      from public.products
      where id = v_pid::uuid and store_id = v_order.store_id;
    end if;

    v_unit_price := coalesce((v_orig_item->>'price')::numeric, 0);
    v_item_currency := coalesce(
      v_orig_item->>'currency',
      case when v_store_currency = 'UNSPECIFIED' then 'YER' else v_store_currency end
    );
    v_line_total := v_unit_price * v_qty;
    v_return_total := v_return_total + v_line_total;

    v_verified_items := v_verified_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_pid,
        'product_code', v_prod_code,
        'name', coalesce(v_orig_item->>'name', 'منتج'),
        'price', v_unit_price,
        'currency', v_item_currency,
        'quantity', v_qty,
        'line_total', v_line_total
      )
    );

    if coalesce(p_restock, true) then
      update public.products
      set stock = stock + v_qty
      where id = v_pid::uuid and store_id = v_order.store_id;
    end if;
  end loop;

  if coalesce(p_restock, true) then
    perform set_config('dukany.stock_log_reason', '', true);
  end if;

  insert into public.order_returns (order_id, store_id, items, total, restocked, reason)
  values (
    v_order.id,
    v_order.store_id,
    v_verified_items,
    v_return_total,
    coalesce(p_restock, true),
    nullif(trim(coalesce(p_reason, '')), '')
  )
  returning * into v_created;

  return jsonb_build_object(
    'id', v_created.id,
    'order_id', v_created.order_id,
    'items', v_created.items,
    'total', v_created.total,
    'restocked', v_created.restocked,
    'reason', v_created.reason,
    'created_at', v_created.created_at
  );
end;
$$;

grant execute on function public.create_order_return(uuid, jsonb, boolean, text) to authenticated;
