-- Dog sex, spay/neuter status, and heat / pregnancy tracking.

-- ── 1. On every dog ─────────────────────────────────────────────────────────
alter table public.dogs add column if not exists sex text check (sex in ('male', 'female'));
-- 'yes' = spayed / neutered, 'no' = intact, 'unknown' = owner not sure (treated as intact for safety)
alter table public.dogs add column if not exists sterilised text check (sterilised in ('yes', 'no', 'unknown'));

-- ── 2. Cycle events ─────────────────────────────────────────────────────────
-- heat       start_date = first day of bleeding / swelling (end_date optional, defaults to +21 days)
-- pregnancy  start_date = mating date (or best guess); due about 63 days later
-- birth      start_date = whelping date, details.puppies = number born; ends the pregnancy
-- pregnancy_end  pregnancy ended without a birth (false alarm or loss)
create table if not exists public.dog_cycle_events (
  id uuid primary key default gen_random_uuid(),
  dog_id text not null,
  owner_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  kind text not null check (kind in ('heat', 'pregnancy', 'birth', 'pregnancy_end')),
  start_date date not null,
  end_date date,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists dog_cycle_events_dog_idx on public.dog_cycle_events (dog_id, start_date desc);

alter table public.dog_cycle_events enable row level security;
drop policy if exists dog_cycle_owner on public.dog_cycle_events;
create policy dog_cycle_owner on public.dog_cycle_events for all to authenticated
  using (
    public.pf_is_admin()
    or (owner_id = auth.uid() and exists (select 1 from public.dogs d where d.id::text = dog_id and d.owner_id::text = auth.uid()::text))
  )
  with check (
    public.pf_is_admin()
    or (owner_id = auth.uid() and exists (select 1 from public.dogs d where d.id::text = dog_id and d.owner_id::text = auth.uid()::text))
  );

-- Check afterwards:
--   select sex, sterilised, count(*) from public.dogs group by 1, 2;
