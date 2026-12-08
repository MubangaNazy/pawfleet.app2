-- SECURITY: stop people who are not logged in from reading or changing app data.
--
-- Found 2026-12-08: with only the public (anon) key from the website, anyone could read users (names,
-- emails, phones), dogs, walks (addresses, notes, routes), notifications, community posts and walker
-- stats, and change walks, dogs, payments and walker stats (old "allow_all" policies from schema.sql).
--
-- This step is deliberately behaviour-neutral for logged-in people: every policy on these tables that
-- applied to everyone ("public") or to anon now applies to logged-in users only. Nothing in the app reads
-- these tables before login. Tighter per-person rules are a separate, later step.

do $$
declare
  t text;
  p record;
begin
  foreach t in array array[
    'users', 'dogs', 'health_logs', 'walks', 'payments', 'walker_stats', 'notifications',
    'community_posts', 'direct_messages', 'shop_orders', 'shop_products', 'adoption_listings',
    'health_journal', 'dog_cycle_events', 'messages', 'trails', 'shop_payouts'
  ] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('alter table public.%I enable row level security', t);
    for p in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = t
        and (roles @> array['public']::name[] or roles @> array['anon']::name[])
    loop
      execute format('alter policy %I on public.%I to authenticated', p.policyname, t);
    end loop;
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- The landing page shows three public numbers; give it just those, nothing else.
create or replace function public.pf_public_stats()
returns table (walks_completed bigint, active_walkers bigint, avg_rating numeric)
language sql stable security definer set search_path = public as $$
  select
    (select count(*) from public.walks where status = 'completed'),
    (select count(*) from public.users where role = 'walker' and walker_status = 'active'),
    (select round(avg(rating)::numeric, 1) from public.walks where status = 'completed' and rating is not null);
$$;
revoke all on function public.pf_public_stats() from public;
grant execute on function public.pf_public_stats() to anon, authenticated;

-- Check afterwards (should list no policy with {public} or {anon} on these tables):
--   select tablename, policyname, roles from pg_policies where schemaname = 'public' order by 1;
