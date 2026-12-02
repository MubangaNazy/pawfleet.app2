-- Voice memos in My Pets Journal, plus one behaviour check-in per dog per day.

alter table public.health_journal add column if not exists audio_url text;

alter table public.health_journal drop constraint if exists health_journal_type_check;
alter table public.health_journal add constraint health_journal_type_check
  check (type in ('note', 'symptom', 'vet_visit', 'weight', 'medication', 'grooming', 'vaccination', 'memory', 'behaviour', 'voice'));

-- Owners may correct an entry (used for "update today's behaviour"). Only their own rows.
drop policy if exists health_journal_update_own on public.health_journal;
create policy health_journal_update_own on public.health_journal for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Audio files: <owner id>/<entry id>.webm|.m4a. Links are long random paths; only the owner can upload.
insert into storage.buckets (id, name, public)
values ('journal-audio', 'journal-audio', true)
on conflict (id) do update set public = true;

drop policy if exists journal_audio_read on storage.objects;
create policy journal_audio_read on storage.objects for select using (bucket_id = 'journal-audio');

drop policy if exists journal_audio_insert on storage.objects;
create policy journal_audio_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'journal-audio' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists journal_audio_delete on storage.objects;
create policy journal_audio_delete on storage.objects for delete to authenticated
  using (bucket_id = 'journal-audio' and (storage.foldername(name))[1] = auth.uid()::text);
