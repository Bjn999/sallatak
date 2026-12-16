-- ============================================================================
-- Sallatak (سلتك) Database Update #038: Atomic Stock Adjustment RPC & Notes
-- ============================================================================
-- 1. Updates `trg_fn_log_product_stock_movement` so manual stock adjustments
--    (`manual_restock` / `manual_deduct`) also persist `dukany.stock_log_note`
--    inside `public.inventory_logs`.
-- 2. Adds `public.adjust_product_stock` RPC to atomically add/deduct stock
--    using row-level locking (`FOR UPDATE`), preventing race conditions with
--    concurrent customer orders, and optionally activating a hidden product
--    upon restocking.
-- ============================================================================

-- 1. Preserve optional notes on manual restock / manual deduct log entries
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
      v_cfg_note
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
      v_cfg_note
    );
  end if;

  return new;
end;
$$;

-- 2. Atomic RPC for merchant stock restocking / deduction
create or replace function public.adjust_product_stock(
  p_product_id uuid,
  p_delta int,
  p_note text default null,
  p_activate_if_hidden boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_product record;
  v_store_owner uuid;
  v_old_stock int;
  v_new_stock int;
  v_next_active boolean;
  v_clean_note text;
begin
  if v_uid is null then
    raise exception 'يجب تسجيل الدخول لتعديل المخزون.';
  end if;

  if p_delta is null or p_delta = 0 then
    raise exception 'يرجى إدخال كمية صحيحة أكبر من صفر.';
  end if;

  -- Lock target product row to prevent race conditions with incoming orders
  select p.id, p.store_id, p.stock, p.is_active
  into v_product
  from public.products p
  where p.id = p_product_id
  for update;

  if not found then
    raise exception 'المنتج غير موجود.';
  end if;

  select s.owner_id
  into v_store_owner
  from public.stores s
  where s.id = v_product.store_id;

  if v_store_owner is distinct from v_uid and not public.is_admin() then
    raise exception 'غير مصرح لك بتعديل مخزون هذا المنتج.';
  end if;

  v_old_stock := coalesce(v_product.stock, 0);
  v_new_stock := v_old_stock + p_delta;

  if v_new_stock < 0 then
    raise exception 'الكمية المراد خصمها أكبر من الرصيد الحالي في المخزون (%).', v_old_stock;
  end if;

  if v_new_stock > 999999 then
    raise exception 'الرصيد الإجمالي للمنتج لا يمكن أن يتجاوز 999,999 قطعة.';
  end if;

  v_next_active := coalesce(v_product.is_active, true);
  if p_activate_if_hidden and p_delta > 0 and v_new_stock > 0 then
    v_next_active := true;
  end if;

  v_clean_note := nullif(left(trim(coalesce(p_note, '')), 200), '');
  if v_clean_note is not null then
    perform set_config('dukany.stock_log_note', v_clean_note, true);
  end if;

  update public.products
  set
    stock = v_new_stock,
    is_active = v_next_active
  where id = v_product.id;

  return jsonb_build_object(
    'id', v_product.id,
    'stock_before', v_old_stock,
    'stock', v_new_stock,
    'delta', p_delta,
    'is_active', v_next_active
  );
end;
$$;

grant execute on function public.adjust_product_stock(uuid, int, text, boolean) to authenticated;
