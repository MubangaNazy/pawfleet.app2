-- Prepaid bookings (grooming plans). When a plan is paid by mobile money, the server marks each visit paid,
-- so finishing the visit records the payment as already paid instead of asking the owner again.
alter table public.walks add column if not exists paid_at timestamptz;
alter table public.walks add column if not exists payment_method text;
alter table public.walks add column if not exists payment_reference text;

-- Check afterwards:
--   select count(*) filter (where paid_at is not null) as prepaid, count(*) from public.walks;
