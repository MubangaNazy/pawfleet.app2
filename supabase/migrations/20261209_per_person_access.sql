-- SECURITY step 2: each logged-in person only sees and changes what is theirs.
--
-- Until now (after 20261208_lock_anonymous_access.sql) any logged-in account could read and change every
-- booking, payment and notification, and read everyone's email, phone number and ID documents.
-- After this:
--   walks          owner, the walker/vet on it, the vet named in a vet trip (VetId:), admins; approved-or-pending
--                  walkers also see open jobs (pending, nobody assigned) so they can accept them.
--   payments       the walker paid, the owner of the walk, admins.
--   notifications  only your own (anyone logged in can still SEND one, the app needs that).
--   walker_stats   everyone can read (points/badges); only the walker themself or an admin writes.
--   dogs           everyone logged in can read (walkers/vets need the pet); only the owner or an admin writes.
--   health_logs    everyone logged in can read; only the pet's owner writes.
--   community      everyone reads; you post as yourself; others may only like/comment, never edit your post.
--   users          everyone sees names, photos, roles, prices, map pins. Email, NRC/ID, applications and push
--                  tokens: only yourself and admins. Phone: yourself, admins, vets/shops (business numbers), and
--                  people you have a booking or shop order with.
-- The app reads people through pf_people() and its own row through pf_me() (deployed before this file).
--
-- Runs as one transaction: if anything fails, nothing changes. Run in Supabase > SQL Editor.

begin;

-- ── Helpers ────────────────────────────────────────────────────────────────────
create or replace function public.pf_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where id = auth.uid() and role = 'admin');
$$;

create or replace function public.pf_is_walker() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where id = auth.uid() and role = 'walker');
$$;

-- Drop every policy on a table, so old "allow everything" ones can't survive next to the new rules.
create or replace function public.pf_drop_policies(t text) returns void
language plpgsql as $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
    execute format('drop policy %I on public.%I', p.policyname, t);
  end loop;
end $$;

-- ── Walks (all bookings) ───────────────────────────────────────────────────────
select public.pf_drop_policies('walks');
alter table public.walks enable row level security;
grant select, insert, update, delete on public.walks to authenticated;

create policy pf_walks_read on public.walks for select to authenticated using (
  owner_id = auth.uid() or walker_id = auth.uid() or public.pf_is_admin()
  or coalesce(notes, '') like '%VetId: ' || auth.uid()::text || '%'
  or (status = 'pending' and walker_id is null and public.pf_is_walker())
);
create policy pf_walks_insert on public.walks for insert to authenticated
  with check (owner_id = auth.uid() or public.pf_is_admin());
create policy pf_walks_update on public.walks for update to authenticated
  using (
    owner_id = auth.uid() or walker_id = auth.uid() or public.pf_is_admin()
    or coalesce(notes, '') like '%VetId: ' || auth.uid()::text || '%'
    or (status = 'pending' and walker_id is null and public.pf_is_walker())
  )
  with check (
    owner_id = auth.uid() or walker_id = auth.uid() or walker_id is null or public.pf_is_admin()
    or coalesce(notes, '') like '%VetId: ' || auth.uid()::text || '%'
  );
create policy pf_walks_delete on public.walks for delete to authenticated
  using (owner_id = auth.uid() or public.pf_is_admin());

-- Someone who is not the owner (walker, vet) can move a booking along but not change who owns it, what it
-- costs, whether it was paid, or hand it to a third person.
create or replace function public.pf_walks_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' or public.pf_is_admin() then return new; end if;
  if new.paid_at is distinct from old.paid_at then
    raise exception 'Only the payment system can mark a booking as paid' using errcode = '42501';
  end if;
  if auth.uid() is distinct from old.owner_id then
    if new.owner_id is distinct from old.owner_id or new.price is distinct from old.price
       or new.walker_earning is distinct from old.walker_earning then
      raise exception 'Only the owner can change this booking' using errcode = '42501';
    end if;
    if new.walker_id is not null and new.walker_id is distinct from old.walker_id and new.walker_id <> auth.uid() then
      raise exception 'You can only take a job for yourself' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_walks_guard on public.walks;
create trigger trg_walks_guard before update on public.walks for each row execute function public.pf_walks_guard();

-- ── Payments ───────────────────────────────────────────────────────────────────
select public.pf_drop_policies('payments');
alter table public.payments enable row level security;
grant select, insert, update on public.payments to authenticated;

create policy pf_payments_read on public.payments for select to authenticated using (
  walker_id = auth.uid() or public.pf_is_admin()
  or exists (select 1 from public.walks w where w.id = payments.walk_id and w.owner_id = auth.uid())
);
create policy pf_payments_insert on public.payments for insert to authenticated with check (
  walker_id = auth.uid() or public.pf_is_admin()
  or exists (select 1 from public.walks w where w.id = payments.walk_id and w.owner_id = auth.uid())
);
create policy pf_payments_update on public.payments for update to authenticated
  using (
    walker_id = auth.uid() or public.pf_is_admin()
    or exists (select 1 from public.walks w where w.id = payments.walk_id and w.owner_id = auth.uid())
  )
  with check (
    walker_id = auth.uid() or public.pf_is_admin()
    or exists (select 1 from public.walks w where w.id = payments.walk_id and w.owner_id = auth.uid())
  );
create policy pf_payments_delete on public.payments for delete to authenticated using (public.pf_is_admin());

-- ── Notifications ──────────────────────────────────────────────────────────────
select public.pf_drop_policies('notifications');
alter table public.notifications enable row level security;
grant select, insert, update, delete on public.notifications to authenticated;

create policy pf_notifications_read on public.notifications for select to authenticated
  using (user_id::text = auth.uid()::text or public.pf_is_admin());
create policy pf_notifications_send on public.notifications for insert to authenticated
  with check (true);
create policy pf_notifications_update on public.notifications for update to authenticated
  using (user_id::text = auth.uid()::text or public.pf_is_admin())
  with check (user_id::text = auth.uid()::text or public.pf_is_admin());
create policy pf_notifications_delete on public.notifications for delete to authenticated
  using (user_id::text = auth.uid()::text or public.pf_is_admin());

-- ── Walker stats (points, streaks, badges) ─────────────────────────────────────
select public.pf_drop_policies('walker_stats');
alter table public.walker_stats enable row level security;
grant select, insert, update on public.walker_stats to authenticated;

create policy pf_wstats_read on public.walker_stats for select to authenticated using (true);
create policy pf_wstats_insert on public.walker_stats for insert to authenticated
  with check (walker_id = auth.uid() or public.pf_is_admin());
create policy pf_wstats_update on public.walker_stats for update to authenticated
  using (walker_id = auth.uid() or public.pf_is_admin())
  with check (walker_id = auth.uid() or public.pf_is_admin());
create policy pf_wstats_delete on public.walker_stats for delete to authenticated using (public.pf_is_admin());

-- ── Pets ───────────────────────────────────────────────────────────────────────
select public.pf_drop_policies('dogs');
alter table public.dogs enable row level security;
grant select, insert, update, delete on public.dogs to authenticated;

create policy pf_dogs_read   on public.dogs for select to authenticated using (true);
create policy pf_dogs_insert on public.dogs for insert to authenticated with check (owner_id = auth.uid() or public.pf_is_admin());
create policy pf_dogs_update on public.dogs for update to authenticated
  using (owner_id = auth.uid() or public.pf_is_admin()) with check (owner_id = auth.uid() or public.pf_is_admin());
create policy pf_dogs_delete on public.dogs for delete to authenticated using (owner_id = auth.uid() or public.pf_is_admin());

select public.pf_drop_policies('health_logs');
alter table public.health_logs enable row level security;
grant select, insert, update, delete on public.health_logs to authenticated;

create policy pf_health_read on public.health_logs for select to authenticated using (true);
create policy pf_health_write on public.health_logs for all to authenticated
  using (public.pf_is_admin() or exists (select 1 from public.dogs d where d.id = health_logs.dog_id and d.owner_id = auth.uid()))
  with check (public.pf_is_admin() or exists (select 1 from public.dogs d where d.id = health_logs.dog_id and d.owner_id = auth.uid()));

-- ── Community posts ────────────────────────────────────────────────────────────
do $$ begin
  if to_regclass('public.community_posts') is not null then
    perform public.pf_drop_policies('community_posts');
    execute 'alter table public.community_posts enable row level security';
    execute 'grant select, insert, update, delete on public.community_posts to authenticated';
    execute 'create policy pf_posts_read on public.community_posts for select to authenticated using (true)';
    execute 'create policy pf_posts_insert on public.community_posts for insert to authenticated with check (author_id::text = auth.uid()::text)';
    execute 'create policy pf_posts_update on public.community_posts for update to authenticated using (true) with check (true)';
    execute 'create policy pf_posts_delete on public.community_posts for delete to authenticated using (author_id::text = auth.uid()::text or public.pf_is_admin())';
  end if;
end $$;

-- Others can like and comment, but only the author (or an admin) can change the post itself.
create or replace function public.pf_posts_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' or public.pf_is_admin()
     or old.author_id::text = auth.uid()::text then return new; end if;
  if (to_jsonb(new) - 'likes' - 'liked_by' - 'comments') is distinct from (to_jsonb(old) - 'likes' - 'liked_by' - 'comments') then
    raise exception 'You can only like or comment on someone else''s post' using errcode = '42501';
  end if;
  return new;
end $$;
do $$ begin
  if to_regclass('public.community_posts') is not null then
    execute 'drop trigger if exists trg_posts_guard on public.community_posts';
    execute 'create trigger trg_posts_guard before update on public.community_posts for each row execute function public.pf_posts_guard()';
  end if;
end $$;

-- ── Users: private columns ─────────────────────────────────────────────────────
-- Rows stay visible (names, photos, prices, map pins); the private columns are not readable directly any
-- more. Write policies from 20260922_close_users_write_hole.sql stay as they are.
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'users' and cmd = 'SELECT' loop
    execute format('drop policy %I on public.users', p.policyname);
  end loop;
end $$;
alter table public.users enable row level security;
create policy pf_users_read on public.users for select to authenticated using (true);

do $$ declare c record; cols text := ''; begin
  revoke select on public.users from authenticated;
  for c in select column_name from information_schema.columns
           where table_schema = 'public' and table_name = 'users'
             and column_name not in ('phone', 'email', 'password', 'nrc', 'nrc_image_url', 'applications', 'fcm_token', 'referred_by_admin_id')
  loop
    cols := cols || case when cols = '' then '' else ', ' end || quote_ident(c.column_name);
  end loop;
  execute format('grant select (%s) on public.users to authenticated', cols);
end $$;

-- Everyone, as the app needs them. Private fields are removed unless you may see them (rules at the top).
create or replace function public.pf_people() returns setof jsonb
language sql stable security definer set search_path = public as $$
  select case
    when public.pf_is_admin() or u.id = auth.uid() then to_jsonb(u) - 'password'
    else (to_jsonb(u) - array['email', 'password', 'nrc', 'nrc_image_url', 'applications', 'fcm_token', 'referred_by_admin_id'])
         - case when u.role in ('vet', 'shopowner')
                  or exists (select 1 from public.walks w where w.status <> 'cancelled' and (
                       (w.owner_id = auth.uid() and (w.walker_id = u.id or coalesce(w.notes, '') like '%VetId: ' || u.id::text || '%'))
                    or (w.owner_id = u.id and (w.walker_id = auth.uid() or coalesce(w.notes, '') like '%VetId: ' || auth.uid()::text || '%'))))
                  or exists (select 1 from public.shop_orders o where
                       (o.buyer_id::text = auth.uid()::text and o.shop_owner_id::text = u.id::text)
                    or (o.buyer_id::text = u.id::text and o.shop_owner_id::text = auth.uid()::text))
                then '-' else 'phone' end
  end
  from public.users u
  where auth.uid() is not null
  order by u.created_at;
$$;

-- Your own full profile.
create or replace function public.pf_me() returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(u) - 'password' from public.users u where u.id = auth.uid();
$$;

-- Ratings and completed counts for walker/groomer/vet cards, without showing anyone else's bookings.
create or replace function public.pf_provider_ratings()
returns table (provider_id uuid, completed bigint, rated bigint, avg_rating numeric)
language sql stable security definer set search_path = public as $$
  select walker_id, count(*), count(rating), round(avg(rating)::numeric, 1)
  from public.walks where status = 'completed' and walker_id is not null group by walker_id;
$$;

revoke all on function public.pf_people() from public;
revoke all on function public.pf_me() from public;
revoke all on function public.pf_provider_ratings() from public;
grant execute on function public.pf_people() to authenticated;
grant execute on function public.pf_me() to authenticated;
grant execute on function public.pf_provider_ratings() to authenticated;

drop function public.pf_drop_policies(text);

commit;

-- Check afterwards:
--   select tablename, policyname, cmd, roles from pg_policies where schemaname = 'public'
--     and tablename in ('walks','payments','notifications','walker_stats','dogs','health_logs','community_posts','users') order by 1, 3;

-- Follow-up (run separately 2026-12-09): Supabase grants new functions to anon by default, not through
-- "public", so the revoke above did not cover logged-out visitors.
revoke execute on function public.pf_people(), public.pf_me(), public.pf_provider_ratings() from anon;
