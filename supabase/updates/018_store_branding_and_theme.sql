-- ============================================================================
-- Sallatak (سلتك) Database Update #018 (Store Branding: Logo, Cover & Theme Color)
-- - Add logo_url, cover_url, and theme_color columns to public.stores
-- - Create public storage bucket 'store-assets' with strict 1 MB file_size_limit
-- - Update get_public_featured_stores() RPC to expose logo_url, cover_url, theme_color
-- ============================================================================

-- 1. Add branding columns to public.stores
alter table public.stores
  add column if not exists logo_url text,
  add column if not exists cover_url text,
  add column if not exists theme_color text not null default 'emerald';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'stores_theme_color_check'
      and conrelid = 'public.stores'::regclass
  ) then
    alter table public.stores
      add constraint stores_theme_color_check
      check (theme_color in ('emerald', 'navy', 'burgundy', 'gold', 'violet', 'slate'));
  end if;
end $$;

-- 2. Create public 'store-assets' storage bucket (strict 1 MB max per image)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'store-assets',
  'store-assets',
  true,
  1048576,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 1048576,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "public read store assets" on storage.objects;
create policy "public read store assets"
on storage.objects for select
using (bucket_id = 'store-assets');

drop policy if exists "merchants upload own store assets" on storage.objects;
create policy "merchants upload own store assets"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'store-assets'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "merchants update own store assets" on storage.objects;
create policy "merchants update own store assets"
on storage.objects for update to authenticated
using (
  bucket_id = 'store-assets'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
)
with check (
  bucket_id = 'store-assets'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "merchants delete own store assets" on storage.objects;
create policy "merchants delete own store assets"
on storage.objects for delete to authenticated
using (
  bucket_id = 'store-assets'
  and (
    (storage.foldername(name))[1] = (select auth.uid()::text)
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  )
);

-- 3. Update get_public_featured_stores() to prioritize store cover_url + expose logo_url & theme_color
drop function if exists public.get_public_featured_stores();

create or replace function public.get_public_featured_stores()
returns table (
  id uuid,
  name text,
  slug text,
  category text,
  city text,
  description text,
  logo_url text,
  theme_color text,
  cover_image_url text,
  products_count int
)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.id,
    s.name,
    s.slug,
    s.category,
    s.city,
    s.description,
    s.logo_url,
    coalesce(s.theme_color, 'emerald') as theme_color,
    coalesce(
      nullif(trim(coalesce(s.cover_url, '')), ''),
      (
        select coalesce(nullif(p.images[1], ''), p.image_url)
        from public.products p
        where p.store_id = s.id
          and p.is_active = true
          and coalesce(nullif(p.images[1], ''), p.image_url) is not null
        order by p.created_at desc
        limit 1
      )
    ) as cover_image_url,
    (
      select count(*)::int
      from public.products p
      where p.store_id = s.id
        and p.is_active = true
        and p.stock > 0
    ) as products_count
  from public.stores s
  where s.status = 'active'
    and s.slug is not null
    and public.is_store_featured_active(s.is_featured, s.featured_until)
  order by s.featured_until desc nulls first, s.created_at desc
  limit 30;
$$;

grant execute on function public.get_public_featured_stores() to anon, authenticated;
