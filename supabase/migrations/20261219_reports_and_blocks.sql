-- Reports, blocking and account restrictions (needed for Google Play's user-content rules).
--
--   user_blocks        who you blocked. Only you can see your list. Admins can't be blocked.
--   user_reports       reports sent to admins. The evidence (messages, post text) is copied by the database
--                      itself, so it can't be faked. Only admins can read reports.
--   user_restrictions  accounts an admin has restricted: no new messages, posts, comments or bookings.
--
-- A block works both ways and is enforced here, not only hidden in the app:
--   direct messages stop; booking chat stops once the booking is over (it stays open during a booking so
--   the dog's handover is safe); no new bookings between the two; open jobs and community posts are hidden.
--
-- The blocking rules are RESTRICTIVE policies: they only ever take access away, and leave the existing
-- rules from 20261209_per_person_access.sql in place. One transaction, safe to run twice.
-- Run in Supabase > SQL Editor.

begin;

-- ── Tables ─────────────────────────────────────────────────────────────────────
create table if not exists public.user_blocks (
  blocker_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  blocked_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists idx_user_blocks_blocked on public.user_blocks (blocked_id);

create table if not exists public.user_reports (
  id               uuid primary key default gen_random_uuid(),
  reporter_id      uuid default auth.uid() references public.users(id) on delete set null,
  reported_user_id uuid references public.users(id) on delete set null,
  content_type     text not null check (content_type in ('person', 'direct_chat', 'walk_chat', 'post', 'comment', 'listing', 'ai_answer')),
  content_id       text,
  reason           text not null check (length(reason) between 1 and 80),
  details          text check (length(details) <= 2000),
  evidence         jsonb,
  status           text not null default 'open' check (status in ('open', 'resolved')),
  admin_note       text,
  resolved_by      uuid references public.users(id) on delete set null,
  resolved_at      timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists idx_user_reports_status on public.user_reports (status, created_at desc);

create table if not exists public.user_restrictions (
  user_id    uuid primary key references public.users(id) on delete cascade,
  reason     text,
  created_by uuid default auth.uid() references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.user_blocks       enable row level security;
alter table public.user_reports      enable row level security;
alter table public.user_restrictions enable row level security;
revoke all on public.user_blocks, public.user_reports, public.user_restrictions from anon, authenticated;
grant select, insert, delete on public.user_blocks       to authenticated;
grant select, insert, update on public.user_reports      to authenticated;
grant select, insert, delete on public.user_restrictions to authenticated;

-- ── Helpers ────────────────────────────────────────────────────────────────────
create or replace function public.pf_pair_blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_blocks
                 where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;
-- Only for triggers: people must not be able to look up who blocked whom.
revoke all on function public.pf_pair_blocked(uuid, uuid) from public, anon, authenticated;

-- Is there a block between me and this person? (text, because some tables store ids as text)
create or replace function public.pf_blocked_with(other text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_blocks
                 where (blocker_id = auth.uid() and blocked_id::text = other)
                    or (blocked_id = auth.uid() and blocker_id::text = other));
$$;

create or replace function public.pf_restricted() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_restrictions where user_id = auth.uid());
$$;

-- A booking between me and this person that is accepted or under way.
create or replace function public.pf_open_booking_with(other text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.walks
                 where status in ('assigned', 'active')
                   and ((owner_id = auth.uid() and walker_id::text = other)
                     or (walker_id = auth.uid() and owner_id::text = other)));
$$;

-- May I write in this booking's chat? Always while it is accepted or under way.
create or replace function public.pf_walk_chat_open(w uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select k.status in ('assigned', 'active')
        or not (public.pf_restricted()
                or public.pf_blocked_with(case when k.owner_id = auth.uid() then k.walker_id::text else k.owner_id::text end))
    from public.walks k where k.id = w), false);
$$;

revoke all on function public.pf_blocked_with(text), public.pf_restricted(), public.pf_open_booking_with(text), public.pf_walk_chat_open(uuid) from public, anon;
grant execute on function public.pf_blocked_with(text), public.pf_restricted(), public.pf_open_booking_with(text), public.pf_walk_chat_open(uuid) to authenticated;

-- ── Rules on the new tables ────────────────────────────────────────────────────
drop policy if exists pf_blocks_read   on public.user_blocks;
drop policy if exists pf_blocks_insert on public.user_blocks;
drop policy if exists pf_blocks_delete on public.user_blocks;
create policy pf_blocks_read on public.user_blocks for select to authenticated using (blocker_id = auth.uid());
create policy pf_blocks_insert on public.user_blocks for insert to authenticated with check (
  blocker_id = auth.uid() and not exists (select 1 from public.users u where u.id = blocked_id and u.role = 'admin'));
create policy pf_blocks_delete on public.user_blocks for delete to authenticated using (blocker_id = auth.uid());

drop policy if exists pf_reports_read   on public.user_reports;
drop policy if exists pf_reports_insert on public.user_reports;
drop policy if exists pf_reports_update on public.user_reports;
create policy pf_reports_read on public.user_reports for select to authenticated using (public.pf_is_admin());
create policy pf_reports_insert on public.user_reports for insert to authenticated with check (reporter_id = auth.uid() and status = 'open');
create policy pf_reports_update on public.user_reports for update to authenticated using (public.pf_is_admin()) with check (public.pf_is_admin());

drop policy if exists pf_restrictions_read   on public.user_restrictions;
drop policy if exists pf_restrictions_insert on public.user_restrictions;
drop policy if exists pf_restrictions_delete on public.user_restrictions;
create policy pf_restrictions_read on public.user_restrictions for select to authenticated using (user_id = auth.uid() or public.pf_is_admin());
create policy pf_restrictions_insert on public.user_restrictions for insert to authenticated with check (
  public.pf_is_admin() and not exists (select 1 from public.users u where u.id = user_id and u.role = 'admin'));
create policy pf_restrictions_delete on public.user_restrictions for delete to authenticated using (public.pf_is_admin());

-- ── Reports: copy the evidence from the real content ───────────────────────────
create or replace function public.pf_report_fill() returns trigger
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); p jsonb; c jsonb;
begin
  if me is null then return new; end if;
  new.created_at := now(); new.admin_note := null; new.resolved_by := null; new.resolved_at := null;
  if (select count(*) from public.user_reports where reporter_id = me and created_at > now() - interval '1 day') >= 20 then
    raise exception 'PF_TOO_MANY_REPORTS';
  end if;

  if new.content_type = 'ai_answer' then
    new.reported_user_id := null;
    new.evidence := jsonb_build_object('text', left(coalesce(new.evidence->>'text', ''), 2000));
    return new;
  end if;
  new.evidence := null;

  if new.content_type = 'direct_chat' and me::text = any (string_to_array(coalesce(new.content_id, ''), '_')) then
    select jsonb_agg(jsonb_build_object('from', m.sender_id, 'text', left(m.text, 1000), 'at', m.created_at) order by m.created_at)
      into new.evidence
      from (select * from public.direct_messages where conversation_id = new.content_id order by created_at desc limit 20) m;
  elsif new.content_type = 'walk_chat' then
    select jsonb_agg(jsonb_build_object('from', m.sender_id, 'text', left(m.text, 1000), 'at', m.created_at) order by m.created_at)
      into new.evidence
      from (select x.* from public.messages x join public.walks w on w.id = x.walk_id
            where w.id::text = new.content_id and (w.owner_id = me or w.walker_id = me)
            order by x.created_at desc limit 20) m;
  elsif new.content_type = 'post' then
    select to_jsonb(x) into p from public.community_posts x where x.id::text = new.content_id;
    if p is not null then
      new.reported_user_id := (p->>'author_id')::uuid;
      new.evidence := jsonb_build_object('text', p->>'content', 'image', p->>'image_url');
    end if;
  elsif new.content_type = 'comment' then -- content_id = "<post id>:<comment id>"
    select to_jsonb(x) into p from public.community_posts x where x.id::text = split_part(new.content_id, ':', 1);
    select e into c from jsonb_array_elements(case when jsonb_typeof(p->'comments') = 'array' then p->'comments' else '[]'::jsonb end) e
      where e->>'id' = split_part(new.content_id, ':', 2) limit 1;
    if c is not null then
      new.reported_user_id := (c->>'author_id')::uuid;
      new.evidence := jsonb_build_object('text', c->>'text');
    end if;
  elsif new.content_type = 'listing' then
    select to_jsonb(x) into p from public.adoption_listings x where x.id::text = new.content_id;
    if p is not null then
      new.reported_user_id := (p->>'lister_id')::uuid;
      new.evidence := jsonb_build_object('text', concat_ws(': ', p->>'name', p->>'description'), 'image', p->>'photo_url');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_report_fill on public.user_reports;
create trigger trg_report_fill before insert on public.user_reports for each row execute function public.pf_report_fill();

-- ── Enforcement: messages ──────────────────────────────────────────────────────
drop policy if exists pf_safety_dm on public.direct_messages;
create policy pf_safety_dm on public.direct_messages as restrictive for insert to authenticated with check (
  not public.pf_restricted()
  and not public.pf_blocked_with(split_part(conversation_id, '_', 1))
  and not public.pf_blocked_with(split_part(conversation_id, '_', 2)));

drop policy if exists pf_safety_walk_chat on public.messages;
create policy pf_safety_walk_chat on public.messages as restrictive for insert to authenticated
  with check (public.pf_is_admin() or public.pf_walk_chat_open(walk_id));

drop policy if exists pf_safety_notify on public.notifications;
create policy pf_safety_notify on public.notifications as restrictive for insert to authenticated with check (
  type not in ('chat_message', 'walk_photo', 'walk_booked', 'shop_message')
  or not public.pf_blocked_with(user_id::text)
  or public.pf_open_booking_with(user_id::text));

-- ── Enforcement: bookings ──────────────────────────────────────────────────────
drop policy if exists pf_safety_open_jobs on public.walks;
create policy pf_safety_open_jobs on public.walks as restrictive for select to authenticated using (
  not (coalesce(status = 'pending' and walker_id is null and owner_id <> auth.uid(), false)
       and public.pf_blocked_with(owner_id::text)));

create or replace function public.pf_walks_safety() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if tg_op = 'INSERT' and not public.pf_is_admin()
     and exists (select 1 from public.user_restrictions where user_id = new.owner_id) then
    raise exception 'PF_RESTRICTED_SELF';
  end if;
  if new.walker_id is not null and (tg_op = 'INSERT' or new.walker_id is distinct from old.walker_id) then
    if public.pf_pair_blocked(new.owner_id, new.walker_id) then raise exception 'PF_BLOCKED'; end if;
    if exists (select 1 from public.user_restrictions where user_id = new.walker_id) then raise exception 'PF_RESTRICTED_PROVIDER'; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_walks_safety on public.walks;
create trigger trg_walks_safety before insert or update on public.walks for each row execute function public.pf_walks_safety();

-- ── Enforcement: community ─────────────────────────────────────────────────────
do $$ begin
  if to_regclass('public.community_posts') is not null then
    execute 'drop policy if exists pf_safety_posts_read on public.community_posts';
    execute 'drop policy if exists pf_safety_posts_insert on public.community_posts';
    execute 'drop policy if exists pf_safety_posts_update on public.community_posts';
    execute 'create policy pf_safety_posts_read on public.community_posts as restrictive for select to authenticated using (not public.pf_blocked_with(author_id::text))';
    execute 'create policy pf_safety_posts_insert on public.community_posts as restrictive for insert to authenticated with check (not public.pf_restricted())';
    execute 'create policy pf_safety_posts_update on public.community_posts as restrictive for update to authenticated using (not public.pf_restricted())';
  end if;
end $$;

commit;

-- Check afterwards (should list 3 tables):
--   select tablename from pg_tables where schemaname = 'public' and tablename in ('user_blocks', 'user_reports', 'user_restrictions');
