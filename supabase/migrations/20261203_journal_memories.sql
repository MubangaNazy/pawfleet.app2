-- My Pets Journal: memories (title + photo) and daily behaviour check-ins.
alter table public.health_journal add column if not exists title text;
alter table public.health_journal add column if not exists photo_url text;
-- behaviour entries: { "energy": "High", "appetite": "Normal", "mood": "Playful", "sleep": "Good" }
alter table public.health_journal add column if not exists details jsonb;

alter table public.health_journal drop constraint if exists health_journal_type_check;
alter table public.health_journal add constraint health_journal_type_check
  check (type in ('note', 'symptom', 'vet_visit', 'weight', 'medication', 'grooming', 'vaccination', 'memory', 'behaviour'));

-- Check afterwards:
--   select type, count(*) from public.health_journal group by 1;
