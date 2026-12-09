-- ============================================================================
-- Sallatak (سلتك) Database Update #024: Scheduled / Timed Store Announcements
-- - Add optional `announcement_starts_at` & `announcement_ends_at` timestamps
--   so merchants can schedule temporary offers/banners that activate and expire
--   automatically without manual intervention or cron jobs.
-- - Add optional `announcement_show_countdown` flag to display a live remaining
--   time pill in the storefront announcement bar.
-- ============================================================================

alter table public.stores
  add column if not exists announcement_starts_at timestamptz,
  add column if not exists announcement_ends_at timestamptz,
  add column if not exists announcement_show_countdown boolean not null default false;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.stores'::regclass
      and conname = 'stores_announcement_schedule_check'
  ) then
    alter table public.stores
      add constraint stores_announcement_schedule_check
      check (
        announcement_starts_at is null
        or announcement_ends_at is null
        or announcement_ends_at > announcement_starts_at
      );
  end if;
end $$;
