-- ============================================================================
-- Sallatak (سلتك) Database Update #014 (Product Multi-Images & 1 MB Upload Limits)
-- - Add images text[] column on public.products (max 5 images) & backfill from image_url
-- - Update get_public_store_products() RPC to return images text[] alongside image_url
-- - Create public storage bucket 'product-images' with strict 1 MB file_size_limit
-- - Enforce strict 1 MB file_size_limit & allowed_mime_types on 'bank-receipts' bucket
-- ============================================================================

-- 1. Add images array column to products (up to 5 images per product)
alter table public.products
  add column if not exists images text[] not null default '{}';

-- Backfill existing single image_url into images[1] where images is empty
update public.products
set images = array[trim(image_url)]
where nullif(trim(coalesce(image_url, '')), '') is not null
  and coalesce(array_length(images, 1), 0) = 0;

-- Enforce maximum 5 images per product
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'products_max_images_check'
      and conrelid = 'public.products'::regclass
  ) then
    alter table public.products
      add constraint products_max_images_check
      check (coalesce(array_length(images, 1), 0) <= 5);
  end if;
end $$;

-- 2. Update get_public_store_products RPC to return images[] + primary image_url
drop function if exists public.get_public_store_products(text);

create or replace function public.get_public_store_products(p_store_slug text)
returns table (
  id uuid,
  name text,
  price numeric(12,2),
  currency text,
  stock int,
  description text,
  image_url text,
  images text[],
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
    with ranked as (
      select
        p.id,
        p.name,
        p.price,
        case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end as eff_currency,
        p.stock,
        p.description,
        coalesce(nullif(p.images[1], ''), p.image_url) as eff_image_url,
        case
          when coalesce(array_length(p.images, 1), 0) > 0 then p.images
          when nullif(trim(coalesce(p.image_url, '')), '') is not null then array[trim(p.image_url)]
          else '{}'::text[]
        end as eff_images,
        p.is_active,
        p.created_at,
        row_number() over (order by p.created_at asc, p.id asc) as rn
      from public.products p
      where p.store_id = v_store_id
    )
    select r.id, r.name, r.price, r.eff_currency, r.stock, r.description, r.eff_image_url, r.eff_images, r.created_at
    from ranked r
    where r.rn <= 50 and r.is_active = true
    order by r.created_at desc;
  else
    return query
    select
      p.id,
      p.name,
      p.price,
      case when v_store_currency = 'UNSPECIFIED' then coalesce(p.currency, 'YER') else v_store_currency end as eff_currency,
      p.stock,
      p.description,
      coalesce(nullif(p.images[1], ''), p.image_url) as eff_image_url,
      case
        when coalesce(array_length(p.images, 1), 0) > 0 then p.images
        when nullif(trim(coalesce(p.image_url, '')), '') is not null then array[trim(p.image_url)]
        else '{}'::text[]
      end as eff_images,
      p.created_at
    from public.products p
    where p.store_id = v_store_id and p.is_active = true
    order by p.created_at desc;
  end if;
end;
$$;

grant execute on function public.get_public_store_products(text) to anon, authenticated;

-- 3. Create 'product-images' public bucket (strict 1 MB max per image)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  1048576,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 1048576,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

drop policy if exists "public read product images" on storage.objects;
create policy "public read product images"
on storage.objects for select
using (bucket_id = 'product-images');

drop policy if exists "merchants upload own product images" on storage.objects;
create policy "merchants upload own product images"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'product-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "merchants update own product images" on storage.objects;
create policy "merchants update own product images"
on storage.objects for update to authenticated
using (
  bucket_id = 'product-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
)
with check (
  bucket_id = 'product-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "merchants delete own product images" on storage.objects;
create policy "merchants delete own product images"
on storage.objects for delete to authenticated
using (
  bucket_id = 'product-images'
  and (
    (storage.foldername(name))[1] = (select auth.uid()::text)
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  )
);

-- 4. Enforce 1 MB max file size & allowed MIME types on 'bank-receipts' bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'bank-receipts',
  'bank-receipts',
  false,
  1048576,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update set
  file_size_limit = 1048576,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
