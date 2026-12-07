-- Leak test for supabase/migrations/001_client_portal.sql.
--
-- Paste the whole file into the SQL Editor of a STAGING project (role:
-- postgres) after the migration has been run there. Never run it on
-- production.
--
-- Everything runs in one transaction that ends in ROLLBACK, so no test data is
-- left behind. Any failure aborts with an error starting "LEAK:" or "FAIL:".
-- Success ends with the notice ALL LEAK TESTS PASSED.
--
-- If it stops on an error, nothing was committed. Run `rollback;` once if the
-- editor then reports "current transaction is aborted".
--
-- Fake ids used (fixed so the assertions can name them):
--   member A   a0000000-0000-4000-8000-00000000000a  -> client A ca000000-...-0000000000ca
--   member B   b0000000-0000-4000-8000-00000000000b  -> client B cb000000-...-0000000000cb
--   admin      ad000000-0000-4000-8000-0000000000ad
--   outsider   0e000000-0000-4000-8000-00000000000e  (signed in, no membership, not in auth.users)

begin;

-- ---------------------------------------------------------------------------
-- 0. Preconditions
-- ---------------------------------------------------------------------------
do $$ begin
  if to_regclass('public.client_meetings') is null or to_regprocedure('private.my_client_id()') is null then
    raise exception 'FAIL: run supabase/migrations/001_client_portal.sql first';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Fixtures (as postgres, which bypasses RLS)
-- ---------------------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'leaktest-member-a@example.invalid', now(), now()),
  ('b0000000-0000-4000-8000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'leaktest-member-b@example.invalid', now(), now()),
  ('ad000000-0000-4000-8000-0000000000ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'leaktest-admin@example.invalid', now(), now());

insert into public.clients (id, slug, name) values
  ('ca000000-0000-4000-8000-0000000000ca', 'leaktest-client-a', 'Leak Test Client A'),
  ('cb000000-0000-4000-8000-0000000000cb', 'leaktest-client-b', 'Leak Test Client B');

insert into public.client_members (client_id, user_id) values
  ('ca000000-0000-4000-8000-0000000000ca', 'a0000000-0000-4000-8000-00000000000a'),
  ('cb000000-0000-4000-8000-0000000000cb', 'b0000000-0000-4000-8000-00000000000b');

insert into public.admins (user_id) values ('ad000000-0000-4000-8000-0000000000ad');

-- Client A: 3 stats days, 2 meetings. Client B: 2 stats days, 1 meeting.
insert into public.campaign_stats_daily (client_id, day, sent, delivered, replies, positive_replies, meetings_booked, bounces, opt_outs) values
  ('ca000000-0000-4000-8000-0000000000ca', current_date - 2, 40, 39, 3, 1, 0, 1, 0),
  ('ca000000-0000-4000-8000-0000000000ca', current_date - 1, 45, 45, 2, 1, 1, 0, 1),
  ('ca000000-0000-4000-8000-0000000000ca', current_date,     50, 48, 4, 2, 1, 2, 0),
  ('cb000000-0000-4000-8000-0000000000cb', current_date - 1, 30, 30, 1, 0, 0, 0, 0),
  ('cb000000-0000-4000-8000-0000000000cb', current_date,     35, 34, 2, 1, 1, 1, 1);

insert into public.client_meetings (client_id, source_id, company, contact_name, meeting_at, status) values
  ('ca000000-0000-4000-8000-0000000000ca', 'leaktest-a-1', 'A Prospect One', 'Alice A', now() + interval '2 days', 'booked'),
  ('ca000000-0000-4000-8000-0000000000ca', 'leaktest-a-2', 'A Prospect Two', 'Adam A',  now() - interval '3 days', 'held'),
  ('cb000000-0000-4000-8000-0000000000cb', 'leaktest-b-1', 'B Prospect One', 'Bella B', now() + interval '1 day',  'booked');

insert into public.client_sync_tokens (client_id, token_hash) values
  ('ca000000-0000-4000-8000-0000000000ca', 'leaktest-hash-a'),
  ('cb000000-0000-4000-8000-0000000000cb', 'leaktest-hash-b');

-- Totals across the whole project (staging may hold other rows), for the admin check.
select set_config('leaktest.clients',  (select count(*) from public.clients)::text,              true),
       set_config('leaktest.members',  (select count(*) from public.client_members)::text,       true),
       set_config('leaktest.stats',    (select count(*) from public.campaign_stats_daily)::text, true),
       set_config('leaktest.meetings', (select count(*) from public.client_meetings)::text,      true);

-- ---------------------------------------------------------------------------
-- 2. Member A, then member B. The DO block is the same for both; only the
--    leaktest.* settings differ.
-- ---------------------------------------------------------------------------
select set_config('leaktest.me',       'a0000000-0000-4000-8000-00000000000a', true),
       set_config('leaktest.mine',     'ca000000-0000-4000-8000-0000000000ca', true),
       set_config('leaktest.other',    'cb000000-0000-4000-8000-0000000000cb', true),
       set_config('leaktest.my_stats', '3', true),
       set_config('leaktest.my_meets', '2', true);
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('leaktest.me'), 'role', 'authenticated')::text, true);

do $$
declare
  me    uuid := current_setting('leaktest.me')::uuid;
  mine  uuid := current_setting('leaktest.mine')::uuid;
  other uuid := current_setting('leaktest.other')::uuid;
  who   text := 'member ' || me;
  n     bigint;
  stmt  text;
begin
  -- Helper functions resolve to this member.
  if private.my_client_id() is distinct from mine then raise exception 'FAIL: % my_client_id() = %', who, private.my_client_id(); end if;
  if private.is_admin() then raise exception 'LEAK: % is_admin() is true', who; end if;

  -- Own rows are visible (so the policies aren't simply denying everything).
  select count(*) into n from public.clients where id = mine;
  if n <> 1 then raise exception 'FAIL: % sees % of own client row', who, n; end if;
  select count(*) into n from public.client_members where user_id = me;
  if n <> 1 then raise exception 'FAIL: % sees % of own membership row', who, n; end if;
  select count(*) into n from public.campaign_stats_daily where client_id = mine;
  if n <> current_setting('leaktest.my_stats')::int then raise exception 'FAIL: % sees % own stats rows', who, n; end if;
  select count(*) into n from public.client_meetings where client_id = mine;
  if n <> current_setting('leaktest.my_meets')::int then raise exception 'FAIL: % sees % own meetings', who, n; end if;

  -- Nothing belonging to any other client or user is visible.
  select count(*) into n from public.clients where id <> mine;
  if n > 0 then raise exception 'LEAK: % sees % other clients', who, n; end if;
  select count(*) into n from public.client_members where user_id <> me;
  if n > 0 then raise exception 'LEAK: % sees % other membership rows', who, n; end if;
  select count(*) into n from public.campaign_stats_daily where client_id <> mine;
  if n > 0 then raise exception 'LEAK: % sees % stats rows of other clients', who, n; end if;
  select count(*) into n from public.client_meetings where client_id <> mine;
  if n > 0 then raise exception 'LEAK: % sees % meetings of other clients', who, n; end if;

  -- admins and client_sync_tokens are not readable at all.
  foreach stmt in array array['select count(*) from public.admins', 'select count(*) from public.client_sync_tokens'] loop
    begin
      execute stmt into n;
      raise exception 'LEAK: % could run: %', who, stmt;
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- No writes of any kind, to own or other client's rows, or to grant itself access.
  foreach stmt in array array[
    format('insert into public.clients (slug, name) values (%L, %L)', 'leaktest-new', 'x'),
    format('update public.clients set name = %L where id = %L', 'x', mine),
    format('delete from public.clients where id = %L', other),
    format('insert into public.client_members (client_id, user_id) values (%L, %L)', other, me),
    format('update public.client_members set client_id = %L where user_id = %L', other, me),
    format('delete from public.client_members where user_id = %L', me),
    format('insert into public.admins (user_id) values (%L)', me),
    format('insert into public.campaign_stats_daily (client_id, day) values (%L, %L)', mine, '2000-01-01'),
    format('insert into public.campaign_stats_daily (client_id, day) values (%L, %L)', other, '2000-01-01'),
    format('update public.campaign_stats_daily set sent = 999 where client_id = %L', mine),
    format('update public.campaign_stats_daily set sent = 999 where client_id = %L', other),
    format('delete from public.campaign_stats_daily where client_id = %L', mine),
    format('delete from public.campaign_stats_daily where client_id = %L', other),
    format('insert into public.client_meetings (client_id, source_id) values (%L, %L)', mine, 'leaktest-x'),
    format('insert into public.client_meetings (client_id, source_id) values (%L, %L)', other, 'leaktest-x'),
    format('update public.client_meetings set status = %L where client_id = %L', 'cancelled', mine),
    format('update public.client_meetings set status = %L where client_id = %L', 'cancelled', other),
    format('delete from public.client_meetings where client_id = %L', mine),
    format('delete from public.client_meetings where client_id = %L', other),
    format('insert into public.client_sync_tokens (client_id, token_hash) values (%L, %L)', mine, 'x'),
    format('update public.client_sync_tokens set token_hash = %L where client_id = %L', 'x', other)
  ] loop
    begin
      execute stmt;
      raise exception 'LEAK: % was allowed to write: %', who, stmt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

reset role;
select set_config('leaktest.me',       'b0000000-0000-4000-8000-00000000000b', true),
       set_config('leaktest.mine',     'cb000000-0000-4000-8000-0000000000cb', true),
       set_config('leaktest.other',    'ca000000-0000-4000-8000-0000000000ca', true),
       set_config('leaktest.my_stats', '2', true),
       set_config('leaktest.my_meets', '1', true);
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('leaktest.me'), 'role', 'authenticated')::text, true);

do $$
declare
  me    uuid := current_setting('leaktest.me')::uuid;
  mine  uuid := current_setting('leaktest.mine')::uuid;
  other uuid := current_setting('leaktest.other')::uuid;
  who   text := 'member ' || me;
  n     bigint;
  stmt  text;
begin
  if private.my_client_id() is distinct from mine then raise exception 'FAIL: % my_client_id() = %', who, private.my_client_id(); end if;
  if private.is_admin() then raise exception 'LEAK: % is_admin() is true', who; end if;

  select count(*) into n from public.clients where id = mine;
  if n <> 1 then raise exception 'FAIL: % sees % of own client row', who, n; end if;
  select count(*) into n from public.client_members where user_id = me;
  if n <> 1 then raise exception 'FAIL: % sees % of own membership row', who, n; end if;
  select count(*) into n from public.campaign_stats_daily where client_id = mine;
  if n <> current_setting('leaktest.my_stats')::int then raise exception 'FAIL: % sees % own stats rows', who, n; end if;
  select count(*) into n from public.client_meetings where client_id = mine;
  if n <> current_setting('leaktest.my_meets')::int then raise exception 'FAIL: % sees % own meetings', who, n; end if;

  select count(*) into n from public.clients where id <> mine;
  if n > 0 then raise exception 'LEAK: % sees % other clients', who, n; end if;
  select count(*) into n from public.client_members where user_id <> me;
  if n > 0 then raise exception 'LEAK: % sees % other membership rows', who, n; end if;
  select count(*) into n from public.campaign_stats_daily where client_id <> mine;
  if n > 0 then raise exception 'LEAK: % sees % stats rows of other clients', who, n; end if;
  select count(*) into n from public.client_meetings where client_id <> mine;
  if n > 0 then raise exception 'LEAK: % sees % meetings of other clients', who, n; end if;

  foreach stmt in array array['select count(*) from public.admins', 'select count(*) from public.client_sync_tokens'] loop
    begin
      execute stmt into n;
      raise exception 'LEAK: % could run: %', who, stmt;
    exception when insufficient_privilege then null;
    end;
  end loop;

  foreach stmt in array array[
    format('insert into public.clients (slug, name) values (%L, %L)', 'leaktest-new', 'x'),
    format('update public.clients set name = %L where id = %L', 'x', mine),
    format('delete from public.clients where id = %L', other),
    format('insert into public.client_members (client_id, user_id) values (%L, %L)', other, me),
    format('update public.client_members set client_id = %L where user_id = %L', other, me),
    format('delete from public.client_members where user_id = %L', me),
    format('insert into public.admins (user_id) values (%L)', me),
    format('insert into public.campaign_stats_daily (client_id, day) values (%L, %L)', mine, '2000-01-01'),
    format('insert into public.campaign_stats_daily (client_id, day) values (%L, %L)', other, '2000-01-01'),
    format('update public.campaign_stats_daily set sent = 999 where client_id = %L', mine),
    format('update public.campaign_stats_daily set sent = 999 where client_id = %L', other),
    format('delete from public.campaign_stats_daily where client_id = %L', mine),
    format('delete from public.campaign_stats_daily where client_id = %L', other),
    format('insert into public.client_meetings (client_id, source_id) values (%L, %L)', mine, 'leaktest-x'),
    format('insert into public.client_meetings (client_id, source_id) values (%L, %L)', other, 'leaktest-x'),
    format('update public.client_meetings set status = %L where client_id = %L', 'cancelled', mine),
    format('update public.client_meetings set status = %L where client_id = %L', 'cancelled', other),
    format('delete from public.client_meetings where client_id = %L', mine),
    format('delete from public.client_meetings where client_id = %L', other),
    format('insert into public.client_sync_tokens (client_id, token_hash) values (%L, %L)', mine, 'x'),
    format('update public.client_sync_tokens set token_hash = %L where client_id = %L', 'x', other)
  ] loop
    begin
      execute stmt;
      raise exception 'LEAK: % was allowed to write: %', who, stmt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Signed-in outsider (valid session, no membership, not admin): sees nothing.
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"0e000000-0000-4000-8000-00000000000e","role":"authenticated"}', true);

do $$
declare n bigint;
begin
  if private.my_client_id() is not null or private.is_admin() then raise exception 'LEAK: outsider resolves to a client or admin'; end if;
  select count(*) into n from public.clients;              if n > 0 then raise exception 'LEAK: outsider sees % clients', n; end if;
  select count(*) into n from public.client_members;       if n > 0 then raise exception 'LEAK: outsider sees % members', n; end if;
  select count(*) into n from public.campaign_stats_daily; if n > 0 then raise exception 'LEAK: outsider sees % stats rows', n; end if;
  select count(*) into n from public.client_meetings;      if n > 0 then raise exception 'LEAK: outsider sees % meetings', n; end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Admin: sees every row in the readable tables, but still cannot write.
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ad000000-0000-4000-8000-0000000000ad","role":"authenticated"}', true);

do $$
declare
  n  bigint;
  ca uuid := 'ca000000-0000-4000-8000-0000000000ca';
  cb uuid := 'cb000000-0000-4000-8000-0000000000cb';
begin
  if not private.is_admin() then raise exception 'FAIL: admin is_admin() is false'; end if;

  select count(*) into n from public.clients;
  if n < current_setting('leaktest.clients')::int then raise exception 'FAIL: admin sees % of % clients', n, current_setting('leaktest.clients'); end if;
  select count(*) into n from public.client_members;
  if n < current_setting('leaktest.members')::int then raise exception 'FAIL: admin sees % of % members', n, current_setting('leaktest.members'); end if;
  select count(*) into n from public.campaign_stats_daily;
  if n < current_setting('leaktest.stats')::int then raise exception 'FAIL: admin sees % of % stats rows', n, current_setting('leaktest.stats'); end if;
  select count(*) into n from public.client_meetings;
  if n < current_setting('leaktest.meetings')::int then raise exception 'FAIL: admin sees % of % meetings', n, current_setting('leaktest.meetings'); end if;

  select count(*) into n from public.campaign_stats_daily where client_id in (ca, cb);
  if n <> 5 then raise exception 'FAIL: admin sees % of the 5 test stats rows', n; end if;
  select count(*) into n from public.client_meetings where client_id in (ca, cb);
  if n <> 3 then raise exception 'FAIL: admin sees % of the 3 test meetings', n; end if;

  -- Admin writes go through the service role on the server, never a user session.
  begin
    update public.campaign_stats_daily set sent = 999 where client_id = ca;
    raise exception 'LEAK: admin session was allowed to write';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Anon: no access to any table or helper function.
-- ---------------------------------------------------------------------------
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
declare
  t text;
  n bigint;
begin
  foreach t in array array['clients', 'client_members', 'admins', 'campaign_stats_daily', 'client_meetings', 'client_sync_tokens'] loop
    begin
      execute format('select count(*) from public.%I', t) into n;
    exception when insufficient_privilege then n := 0;
    end;
    if n > 0 then raise exception 'LEAK: anon sees % rows in %', n, t; end if;

    begin
      execute format('delete from public.%I', t);
      raise exception 'LEAK: anon was allowed to delete from %', t;
    exception when insufficient_privilege then null;
    end;
  end loop;

  begin
    perform private.my_client_id();
    raise exception 'LEAK: anon can call private.my_client_id()';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- Done
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);

do $$ begin raise notice 'ALL LEAK TESTS PASSED'; end $$;

rollback;
