-- ============================================================================
-- Sallatak (سلتك) Database Update #015 (Inventory Stock Movements & Audit Logs)
-- - Create public.inventory_logs table recording every IN (وارد) & OUT (صادر) stock movement
-- - Auto-log INSERT (initial_stock), manual UPDATE (manual_restock / manual_deduct),
--   and DELETE (product_deleted) via AFTER trigger on public.products
-- - Tag order-driven stock changes inside transition_order_status, update_order_items,
--   and create_order_return with exact reason + order reference (#ABC123)
-- ============================================================================

-- 1. Inventory Logs Table
create table if not exists public.inventory_logs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  movement_type text not null check (movement_type in ('in', 'out')),
  reason text not null check (
    reason in (
      'initial_stock',
      'manual_restock',
      'manual_deduct',
      'product_deleted',
      'order_sale',
      'order_cancel_restock',
      'order_edit_deduct',
      'order_edit_restock',
      'order_return_restock'
    )
  ),
  quantity int not null check (quantity > 0),
  stock_before int not null,
  stock_after int not null,
  order_id uuid references public.orders(id) on delete set null,
  order_code text,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists inventory_logs_store_created_idx
  on public.inventory_logs (store_id, created_at desc);

create index if not exists inventory_logs_store_type_created_idx
  on public.inventory_logs (store_id, movement_type, created_at desc);

create index if not exists inventory_logs_product_id_idx
  on public.inventory_logs (product_id);

alter table public.inventory_logs enable row level security;

drop policy if exists "owners view inventory logs" on public.inventory_logs;
create policy "owners view inventory logs"
on public.inventory_logs
for select
to authenticated
using (
  exists (
    select 1
    from public.stores s
    where s.id = store_id
      and s.owner_id = auth.uid()
  )
);

drop policy if exists "admins view all inventory logs" on public.inventory_logs;
create policy "admins view all inventory logs"
on public.inventory_logs
for select
to authenticated
using (public.is_admin());

-- 2. Trigger Function: automatically record every stock movement on public.products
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
        store_id, product_id, product_name, movement_type, reason,
        quantity, stock_before, stock_after
      ) values (
        new.store_id, new.id, new.name, 'in', 'initial_stock',
        new.stock, 0, new.stock
      );
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if coalesce(old.stock, 0) > 0
       and exists (select 1 from public.stores s where s.id = old.store_id) then
      insert into public.inventory_logs (
        store_id, product_id, product_name, movement_type, reason,
        quantity, stock_before, stock_after
      ) values (
        old.store_id, null, old.name, 'out', 'product_deleted',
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
      store_id, product_id, product_name, movement_type, reason,
      quantity, stock_before, stock_after,
      order_id, order_code, note
    ) values (
      new.store_id, new.id, new.name, 'in', v_reason,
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
      store_id, product_id, product_name, movement_type, reason,
      quantity, stock_before, stock_after,
      order_id, order_code, note
    ) values (
      new.store_id, new.id, new.name, 'out', v_reason,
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

-- 3. Update transition_order_status to tag order_sale & order_cancel_restock
create or replace function public.transition_order_status(
  p_order_id uuid,
  p_new_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_order_code text;
  v_item jsonb;
  v_prod_id uuid;
  v_qty int;
  v_product record;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً.';
  end if;

  if p_new_status not in ('processing', 'completed', 'cancelled') then
    raise exception 'حالة الطلب غير صالحة.';
  end if;

  select o.*
    into v_order
  from public.orders o
  join public.stores s on s.id = o.store_id
  where o.id = p_order_id
    and s.owner_id = auth.uid()
  for update of o;

  if not found then
    raise exception 'الطلب غير موجود أو لا تملك صلاحية تعديله.';
  end if;

  if v_order.status = 'cancelled' then
    raise exception 'لا يمكن تغيير حالة طلب ملغي.';
  end if;

  if v_order.status = 'completed' then
    raise exception 'الطلب مكتمل ومغلق بالفعل.';
  end if;

  if v_order.status = 'new' and p_new_status = 'completed' then
    raise exception 'يجب تجهيز الطلب أولاً قبل إكماله.';
  end if;

  if v_order.status = 'processing' and p_new_status = 'processing' then
    return jsonb_build_object('order_id', v_order.id, 'status', v_order.status, 'stock_deducted', v_order.stock_deducted);
  end if;

  v_order_code := '#' || upper(substr(replace(v_order.id::text, '-', ''), 1, 6));

  if v_order.status = 'new' and p_new_status = 'processing' then
    perform set_config('dukany.bypass_product_guard', 'on', true);
    perform set_config('dukany.order_transition', 'on', true);
    perform set_config('dukany.stock_log_reason', 'order_sale', true);
    perform set_config('dukany.stock_log_order_id', v_order.id::text, true);
    perform set_config('dukany.stock_log_order_code', v_order_code, true);
    perform set_config('dukany.stock_log_note', '', true);

    for v_item in select * from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) loop
      v_prod_id := coalesce((v_item->>'product_id')::uuid, (v_item->>'id')::uuid);
      v_qty := coalesce((v_item->>'quantity')::int, 0);

      if v_prod_id is not null and v_qty > 0 then
        select id, name, stock
          into v_product
        from public.products
        where id = v_prod_id and store_id = v_order.store_id
        for update;

        if not found then
          raise exception 'أحد منتجات هذا الطلب لم يعد موجوداً في الكتالوج.';
        end if;

        if v_product.stock < v_qty then
          raise exception 'المخزون غير كافٍ للمنتج "%" (المتوفر: %، المطلوب: %).', v_product.name, v_product.stock, v_qty;
        end if;

        update public.products
        set stock = stock - v_qty
        where id = v_product.id;
      end if;
    end loop;

    perform set_config('dukany.stock_log_reason', '', true);

    update public.orders
    set status = 'processing', stock_deducted = true
    where id = v_order.id;

    return jsonb_build_object('order_id', v_order.id, 'status', 'processing', 'stock_deducted', true);
  end if;

  if v_order.status = 'processing' and p_new_status = 'completed' then
    perform set_config('dukany.order_transition', 'on', true);

    update public.orders
    set status = 'completed'
    where id = v_order.id;

    return jsonb_build_object('order_id', v_order.id, 'status', 'completed', 'stock_deducted', v_order.stock_deducted);
  end if;

  if p_new_status = 'cancelled' then
    perform set_config('dukany.bypass_product_guard', 'on', true);
    perform set_config('dukany.order_transition', 'on', true);

    if v_order.stock_deducted then
      perform set_config('dukany.stock_log_reason', 'order_cancel_restock', true);
      perform set_config('dukany.stock_log_order_id', v_order.id::text, true);
      perform set_config('dukany.stock_log_order_code', v_order_code, true);
      perform set_config('dukany.stock_log_note', '', true);

      for v_item in select * from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) loop
        v_prod_id := coalesce((v_item->>'product_id')::uuid, (v_item->>'id')::uuid);
        v_qty := coalesce((v_item->>'quantity')::int, 0);

        if v_prod_id is not null and v_qty > 0 then
          update public.products
          set stock = stock + v_qty
          where id = v_prod_id and store_id = v_order.store_id;
        end if;
      end loop;

      perform set_config('dukany.stock_log_reason', '', true);
    end if;

    update public.orders
    set status = 'cancelled', stock_deducted = false
    where id = v_order.id;

    return jsonb_build_object('order_id', v_order.id, 'status', 'cancelled', 'stock_deducted', false);
  end if;

  raise exception 'انتقال الحالة غير مسموح به.';
end;
$$;

grant execute on function public.transition_order_status(uuid, text) to authenticated;

-- 4. Update update_order_items to tag order_edit_deduct & order_edit_restock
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

    select id, name, price, currency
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

-- 5. Update create_order_return to tag order_return_restock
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
