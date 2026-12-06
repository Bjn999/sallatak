-- ============================================================================
-- Dukany Database Update #002
-- - Prevent duplicate product names within the same store (case-insensitive, trimmed)
-- - Add depositor details (sender_name, sender_phone) to deposit_requests
-- ============================================================================

-- 1. Safely deduplicate any pre-existing duplicate product names in the same store
--    before creating the unique index (appends " (2)", " (3)", etc.)
do $$
declare
  rec record;
begin
  for rec in
    with ranked as (
      select
        id,
        name,
        row_number() over (
          partition by store_id, lower(trim(name))
          order by created_at asc, id asc
        ) as rn
      from public.products
    )
    select id, name, rn
    from ranked
    where rn > 1
  loop
    update public.products
    set name = trim(rec.name) || ' (' || rec.rn || ')'
    where id = rec.id;
  end loop;
end $$;

-- 2. Enforce unique product name per store (case-insensitive & trimmed)
create unique index if not exists products_store_name_unique_idx
  on public.products (store_id, lower(trim(name)));

-- 3. Add depositor info fields (name & phone/wallet) to deposit_requests
alter table public.deposit_requests
  add column if not exists sender_name text,
  add column if not exists sender_phone text;
