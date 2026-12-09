-- ============================================================================
-- Update #020:
-- 1. Rename Pro Annual plan to "الباقة الاحترافية (سنوية)"
-- 2. Allow 'ANY' (أي عملة) in public.payment_accounts.currency for multi-currency wallets
-- ============================================================================

-- 1. تحديث مسمى الباقة الاحترافية في جدول الباقات
update public.plans
set name = 'الباقة الاحترافية (سنوية)'
where code = 'pro_annual';

-- 2. السماح بقيمة 'ANY' (أي عملة) في عمود currency لجدول payment_accounts
do $$
declare
  v_con record;
begin
  for v_con in
    select conname
    from pg_constraint
    where conrelid = 'public.payment_accounts'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%currency%'
  loop
    execute format(
      'alter table public.payment_accounts drop constraint if exists %I',
      v_con.conname
    );
  end loop;
end $$;

alter table public.payment_accounts
  add constraint payment_accounts_currency_check
  check (currency in ('SAR', 'YER', 'USD', 'ANY'));
