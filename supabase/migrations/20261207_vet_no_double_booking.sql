-- One vet, one time slot: refuse a vet booking that overlaps another live booking at the same clinic.
-- The app already hides taken times and checks again before booking; this closes the last gap
-- (two owners pressing Book in the same second). Requests and confirmed visits both hold the slot;
-- cancelled ones free it. The error text PF_SLOT_TAKEN is what the app looks for.

create or replace function public.pf_vet_no_double_booking()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_vet text;
begin
  if new.notes is null or new.notes not like 'VET BOOKING:%' or new.status not in ('pending', 'assigned', 'active') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.scheduled_date is not distinct from old.scheduled_date
     and old.status in ('pending', 'assigned', 'active') then
    return new;  -- time unchanged (e.g. the clinic accepting), nothing to check
  end if;

  v_vet := coalesce(substring(new.notes from 'VetId: ([0-9a-fA-F-]{36})'), new.walker_id::text);
  if v_vet is null then return new; end if;  -- clinic not on PawFleet: confirmed by phone

  -- Queue bookings for the same clinic so two at once cannot both pass the check.
  perform pg_advisory_xact_lock(hashtext('pf_vet_' || v_vet));

  if exists (
    select 1 from public.walks w
    where w.id <> new.id
      and w.notes like 'VET BOOKING:%'
      and w.status in ('pending', 'assigned', 'active')
      and (w.walker_id::text = v_vet or w.notes like '%VetId: ' || v_vet || '%')
      and w.scheduled_date < new.scheduled_date + make_interval(mins => coalesce(new.duration, 30))
      and new.scheduled_date < w.scheduled_date + make_interval(mins => coalesce(w.duration, 30))
  ) then
    raise exception 'PF_SLOT_TAKEN: this time at the clinic is already booked';
  end if;
  return new;
end $$;

drop trigger if exists trg_vet_no_double_booking on public.walks;
create trigger trg_vet_no_double_booking
  before insert or update of scheduled_date, status on public.walks
  for each row execute function public.pf_vet_no_double_booking();
