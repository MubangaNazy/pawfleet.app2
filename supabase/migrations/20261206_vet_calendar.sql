-- Vet appointment calendar: owners can see which times at a clinic are taken (never who booked them),
-- and vet clinics may list animals on Adopt a Pet (each listing is still reviewed by an admin).

-- Busy times for one clinic between two days. Returns only start time and length, nothing about the
-- booking or the owner. Counts requests and confirmed visits; cancelled ones free the slot again.
create or replace function public.pf_vet_busy(p_vet uuid, p_from date, p_to date)
returns table (starts_at timestamptz, minutes int)
language sql stable security definer set search_path = public as $$
  select w.scheduled_date, coalesce(w.duration, 60)::int
  from public.walks w
  where w.notes like 'VET BOOKING:%'
    and (w.walker_id::text = p_vet::text or w.notes like '%VetId: ' || p_vet::text || '%')
    and w.status in ('pending', 'assigned', 'active')
    and w.scheduled_date >= p_from::timestamptz
    and w.scheduled_date < (p_to + 1)::timestamptz;
$$;
revoke all on function public.pf_vet_busy(uuid, date, date) from public, anon;
grant execute on function public.pf_vet_busy(uuid, date, date) to authenticated;

-- Adopt a Pet: approved breeders/shelters, and vet clinics, may submit listings (admin still approves each).
drop policy if exists pf_adopt_insert on public.adoption_listings;
create policy pf_adopt_insert on public.adoption_listings for insert to authenticated
  with check (
    lister_id = auth.uid() and status = 'pending'
    and exists (
      select 1 from public.users u
      where u.id = auth.uid() and (u.approvals->>'breeder' = 'approved' or u.role = 'vet')
    )
  );

-- Check afterwards:
--   select * from public.pf_vet_busy('<a vet user id>', current_date, current_date + 7);
