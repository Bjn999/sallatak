-- ============================================================================
-- Sallatak (سلتك) Database Update #016 (Store Announcement Bar & Store Details)
-- - Add announcement_text & announcement_enabled for storefront top banner
-- - Add working_hours, city, address for store location & operating hours
-- - Add instagram_url, tiktok_url, facebook_url for storefront social links
-- ============================================================================

alter table public.stores
  add column if not exists announcement_text text,
  add column if not exists announcement_enabled boolean not null default false,
  add column if not exists working_hours text,
  add column if not exists city text,
  add column if not exists address text,
  add column if not exists instagram_url text,
  add column if not exists tiktok_url text,
  add column if not exists facebook_url text;
