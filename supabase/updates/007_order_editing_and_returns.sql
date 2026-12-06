-- ============================================================================
-- Dukany Database Update #007
-- - Create public.order_returns table for partial/full returns on completed orders
-- - Create update_order_items RPC: edits items on 'new' & 'processing' orders
--   with atomic delta stock deduction/restoration when status = 'processing'
-- - Create create_order_return RPC: records partial/full return on 'completed'
--   orders with optional restocking and over-return protection
-- ============================================================================

-- 1. Order Returns Table
create table if not exists public.order_returns (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  items jsonb not null default '[]',
  total numeric(12,2) not null default 0 check (total >= 0),
  restocked boolean not null default true,
  reason text,
  created_at timestamptz not null default now()
);

create index if not exists order_returns_order_id_idx on public.order_returns(order_id);
create index if not exists order_returns_store_id_idx on public.order_returns(store_id);

alter table public.order_returns enable row level security;

drop policy if exists "owners manage order returns" on public.order_returns;
create policy "owners manage order returns"
on public.order_returns
for all
using (
  exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())
)
with check (
  exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())
);

-- 2. RPC: update_order_items (supports 'new' and 'processing' with atomic delta stock)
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

  -- Lock order & verify ownership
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

  -- Build map of existing order items (preserving agreed unit price & currency)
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

  -- Aggregate requested new items by product_id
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

  -- If order is already 'processing' and stock was deducted, apply atomic delta adjustments
  if v_order.status = 'processing' and v_order.stock_deducted then
    perform set_config('dukany.bypass_product_guard', 'on', true);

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

        update public.products
        set stock = stock - v_delta
        where id = v_product.id;
      elsif v_delta < 0 then
        update public.products
        set stock = stock + abs(v_delta)
        where id = v_all_pid::uuid and store_id = v_order.store_id;
      end if;
    end loop;
  end if;

  -- Build verified new items array & recalculate total
  for v_all_pid in select jsonb_object_keys(v_new_map) loop
    v_new_qty := (v_new_map->>v_all_pid)::int;

    select id, name, price, currency
      into v_product
    from public.products
    where id = v_all_pid::uuid and store_id = v_order.store_id;

    if not found then
      raise exception 'أحد المنتجات المحددة لم يعد موجوداً في الكتالوج.';
    end if;

    -- Keep original unit price/currency for items already in the order, use catalog for newly added items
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

-- 3. RPC: create_order_return (partial or full return for 'completed' orders)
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

  -- Map ordered quantities & original item metadata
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

  -- Sum previously returned quantities for this order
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
  end if;

  -- Validate each requested return item and optionally restock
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

    -- Prevent duplicate product_id in same p_items payload from exceeding limit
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
