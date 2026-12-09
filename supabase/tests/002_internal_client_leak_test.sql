-- Leak test for supabase/migrations/002_jkm_hq_internal_client.sql.
--
-- Paste the whole file into the SQL Editor of a STAGING project (role:
-- postgres) after migrations 001 and 002 have been run there. Never run it on
-- production.
--
-- Everything runs in one transaction that ends in ROLLBACK, so no test data is
-- left behind (the trigger disabled in step 3 is re-enabled, and the ALTER is
-- rolled back anyway). Any failure aborts with an error starting "LEAK:" or
-- "FAIL:". Success ends with the notice ALL INTERNAL CLIENT TESTS PASSED.
--
-- If it stops on an error, nothing was committed. Run `rollback;` once if the
-- editor then reports "current transaction is aborted".
--
-- Fake ids used:
--   intruder   1e000000-0000-4000-8000-0000000000e1  (forced into jkm membership)
--   member C   c0000000-0000-4000-8000-00000000000c  -> client C cc000000-...-0000000000cc

begin;

-- ---------------------------------------------------------------------------
-- 0. Preconditions
-- ---------------------------------------------------------------------------
do $$ begin
  if to_regclass('public.client_meetings') is null then
    raise exception 'FAIL: run supabase/migrations/001_client_portal.sql first';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'clients' and column_name = 'internal')
     or to_regprocedure('private.is_internal_client(uuid)') is null then
    raise exception 'FAIL: run supabase/migrations/002_jkm_hq_internal_client.sql first';
  end if;
  if (select count(*) from public.clients where slug = 'jkm' and internal) <> 1 then
    raise exception 'FAIL: there is no internal client with slug jkm';
  end if;
  if (select count(*) from public.clients where internal) <> 1 then
    raise exception 'FAIL: expected exactly one internal client';
  end if;
  if exists (select 1 from public.client_members m join public.clients c on c.id = m.client_id where c.internal) then
    raise exception 'LEAK: the internal client already has members';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Fixtures (as postgres, which bypasses RLS)
-- ---------------------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('1e000000-0000-4000-8000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'leaktest-intruder@example.invalid', now(), now()),
  ('c0000000-0000-4000-8000-00000000000c', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'leaktest-member-c@example.invalid', now(), now());

insert into public.clients (id, slug, name) values
  ('cc000000-0000-4000-8000-0000000000cc', 'leaktest-client-c', 'Leak Test Client C');

insert into public.client_members (client_id, user_id) values
  ('cc000000-0000-4000-8000-0000000000cc', 'c0000000-0000-4000-8000-00000000000c');

-- JKM data, so "0 rows" below means hidden, not empty.
insert into public.campaign_stats_daily (client_id, day, sent, delivered, replies, positive_replies, meetings_booked, bounces, opt_outs)
  select id, date '2000-01-01', 10, 10, 1, 1, 0, 0, 0 from public.clients where slug = 'jkm';
insert into public.client_meetings (client_id, source_id, company, contact_name, meeting_at, status)
  select id, 'leaktest-jkm-1', 'JKM Prospect', 'Jane J', now() + interval '1 day', 'booked' from public.clients where slug = 'jkm';

-- ---------------------------------------------------------------------------
-- 2. A client_members row for jkm is refused, even as postgres
-- ---------------------------------------------------------------------------
do $$
declare jkm uuid := (select id from public.clients where slug = 'jkm');
begin
  begin
    insert into public.client_members (client_id, user_id) values (jkm, '1e000000-0000-4000-8000-0000000000e1');
    raise exception 'LEAK: a member was added to the internal client';
  exception when raise_exception then
    if sqlerrm not like 'internal client cannot have members%' then raise; end if;
  end;

  -- Moving an existing member into jkm is refused too.
  begin
    update public.client_members set client_id = jkm where user_id = 'c0000000-0000-4000-8000-00000000000c';
    raise exception 'LEAK: a member was moved into the internal client';
  exception when raise_exception then
    if sqlerrm not like 'internal client cannot have members%' then raise; end if;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Force a jkm membership past the trigger; RLS must still show nothing
-- ---------------------------------------------------------------------------
alter table public.client_members disable trigger client_members_not_internal;
insert into public.client_members (client_id, user_id)
  select id, '1e000000-0000-4000-8000-0000000000e1' from public.clients where slug = 'jkm';
alter table public.client_members enable trigger client_members_not_internal;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '1e000000-0000-4000-8000-0000000000e1', 'role', 'authenticated')::text, true);

do $$
declare
  n    bigint;
  stmt text;
begin
  if private.my_client_id() is not null then raise exception 'LEAK: intruder my_client_id() = %', private.my_client_id(); end if;
  if private.is_admin() then raise exception 'LEAK: intruder is_admin() is true'; end if;

  foreach stmt in array array[
    'select count(*) from public.clients',
    'select count(*) from public.client_members',
    'select count(*) from public.campaign_stats_daily',
    'select count(*) from public.client_meetings'
  ] loop
    execute stmt into n;
    if n <> 0 then raise exception 'LEAK: intruder in jkm sees % rows: %', n, stmt; end if;
  end loop;

  foreach stmt in array array['select count(*) from public.admins', 'select count(*) from public.client_sync_tokens'] loop
    begin
      execute stmt into n;
      raise exception 'LEAK: intruder could run: %', stmt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

reset role;

-- Sanity: an ordinary member still sees their own client (the policies are
-- not simply denying everything).
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-4000-8000-00000000000c', 'role', 'authenticated')::text, true);

do $$
declare n bigint;
begin
  if private.my_client_id() is distinct from 'cc000000-0000-4000-8000-0000000000cc'::uuid then
    raise exception 'FAIL: member C my_client_id() = %', private.my_client_id();
  end if;
  select count(*) into n from public.clients;
  if n <> 1 then raise exception 'FAIL: member C sees % clients, expected 1', n; end if;
  select count(*) into n from public.client_members;
  if n <> 1 then raise exception 'FAIL: member C sees % membership rows, expected 1', n; end if;
  select count(*) into n from public.clients where internal;
  if n <> 0 then raise exception 'LEAK: member C sees the internal client'; end if;
  select count(*) into n from public.campaign_stats_daily where day = date '2000-01-01';
  if n <> 0 then raise exception 'LEAK: member C sees JKM stats'; end if;
  select count(*) into n from public.client_meetings where source_id = 'leaktest-jkm-1';
  if n <> 0 then raise exception 'LEAK: member C sees JKM meetings'; end if;
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- 4. A client with members can't be made internal
-- ---------------------------------------------------------------------------
do $$
begin
  -- Checked against the trigger's own message: the BEFORE trigger fires before
  -- the one-internal unique index would.
  begin
    update public.clients set internal = true where id = 'cc000000-0000-4000-8000-0000000000cc';
    raise exception 'LEAK: a client with members was made internal';
  exception when raise_exception then
    if sqlerrm not like 'client with members cannot be made internal%' then raise; end if;
  end;

  -- With no members, the one-internal index still allows only jkm.
  delete from public.client_members where client_id = 'cc000000-0000-4000-8000-0000000000cc';
  begin
    update public.clients set internal = true where id = 'cc000000-0000-4000-8000-0000000000cc';
    raise exception 'FAIL: a second internal client was allowed';
  exception when unique_violation then null;
  end;
end $$;

do $$ begin raise notice 'ALL INTERNAL CLIENT TESTS PASSED'; end $$;

rollback;
