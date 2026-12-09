-- ============================================================================
-- Update #021: Add optional transfer_reference (رقم الحوالة / العملية) to deposit_requests
-- ============================================================================

alter table public.deposit_requests
  add column if not exists transfer_reference text;
