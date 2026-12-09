-- Leak test for supabase/migrations/003_jkm_hq_tables.sql.
--
-- Paste the whole file into the SQL Editor of a STAGING project (role:
-- postgres) after migrations 001, 002 and 003 have been run there. Never run
-- it on production.
--
-- Everything runs in one transaction that ends in ROLLBACK, so no test data is
-- left behind. Any failure aborts with an error starting "LEAK:" or "FAIL:".
-- Success ends with the notice ALL HQ TABLE TESTS PASSED.
--
-- If it stops on an error, nothing was committed. Run `rollback;` once if the
-- editor then reports "current transaction is aborted".
--
-- Fake ids used:
--   member     d0000000-0000-4000-8000-00000000000d  -> client D dd000000-...-0000000000dd
--   admin      ae000000-0000-4000-8000-0000000000ae

begin;

-- ---------------------------------------------------------------------------
-- 0. Preconditions and static checks (as postgres)
-- ---------------------------------------------------------------------------
do $$
declare
  t    text;
  n    bigint;
  r    text;
  priv text;
begin
  if to_regclass('public.hq_inbox_snapshot') is null then
    raise exception 'FAIL: run supabase/migrations/003_jkm_hq_tables.sql first';
  end if;
  if (select count(*) from public.clients where slug = 'jkm' and internal) <> 1 then
    raise exception 'FAIL: there is no internal client with slug jkm (run 002)';
  end if;

  foreach t in array array['hq_fx_rates', 'hq_client_accounts', 'hq_prospects', 'hq_tasks', 'hq_checklist', 'hq_inbox_snapshot'] loop
    if not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass) then
      raise exception 'LEAK: RLS is off on %', t;
    end if;
    select count(*) into n from pg_policies where schemaname = 'public' and tablename = t;
    if n <> 0 then raise exception 'LEAK: % has % policies, expected none', t, n; end if;
    foreach r in array array['anon', 'authenticated'] loop
      foreach priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
        if has_table_privilege(r, 'public.' || t, priv) then
          raise exception 'LEAK: % has % on %', r, priv, t;
        end if;
      end loop;
    end loop;
    if not has_table_privilege('service_role', 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE') then
      raise exception 'FAIL: service_role is missing privileges on %', t;
    end if;
  end loop;

  -- No hq_* table is published to Realtime.
  if to_regclass('pg_catalog.pg_publication_tables') is not null then
    select count(*) into n from pg_publication_tables where schemaname = 'public' and tablename like 'hq\_%';
    if n <> 0 then raise exception 'LEAK: % hq_* tables are in a publication', n; end if;
  end if;

  -- Type USAGE only governs creating objects that use the type (a cast of a
  -- literal is always allowed and reveals nothing), so this is a static check.
  foreach t in array array['hq_currency', 'hq_account_status', 'hq_stage'] loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_type_privilege(r, 'public.' || t, 'USAGE') then raise exception 'LEAK: % has USAGE on type %', r, t; end if;
    end loop;
    if not has_type_privilege('service_role', 'public.' || t, 'USAGE') then raise exception 'FAIL: service_role has no USAGE on type %', t; end if;
  end loop;

  -- The 8 checklist rows from the migration.
  select count(*) into n from public.hq_checklist
  where key in ('domain', 'workspace', 'warmup', 'postal_address', 'verifier_credits', 'company_registration', 'legal_pages', 'accountant');
  if n <> 8 then raise exception 'FAIL: % of the 8 checklist rows exist', n; end if;

  if not exists (select 1 from public.hq_fx_rates where currency = 'EUR' and eur_per_unit = 1) then
    raise exception 'FAIL: hq_fx_rates has no EUR = 1 row';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Fixtures (as postgres): a client with a member, an admin, one row in
--    every hq_* table so updates and deletes have targets.
-- ---------------------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('d0000000-0000-4000-8000-00000000000d', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'hqtest-member@example.invalid', now(), now()),
  ('ae000000-0000-4000-8000-0000000000ae', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'hqtest-admin@example.invalid', now(), now());

insert into public.clients (id, slug, name) values ('dd000000-0000-4000-8000-0000000000dd', 'hqtest-client-d', 'HQ Test Client D');
insert into public.client_members (client_id, user_id) values ('dd000000-0000-4000-8000-0000000000dd', 'd0000000-0000-4000-8000-00000000000d');
insert into public.admins (user_id) values ('ae000000-0000-4000-8000-0000000000ae');

insert into public.hq_fx_rates (currency, eur_per_unit) values ('GBP', 1.17) on conflict (currency) do nothing;
insert into public.hq_client_accounts (client_id, plan, monthly_fee, currency) values ('dd000000-0000-4000-8000-0000000000dd', 'HQ test plan', 1500, 'GBP');
insert into public.hq_prospects (id, company) values ('e0000000-0000-4000-8000-0000000000e0', 'HQ Test Prospect');
insert into public.hq_tasks (title, prospect_id) values ('HQ test task', 'e0000000-0000-4000-8000-0000000000e0');
insert into public.hq_inbox_snapshot (client_id, waiting)
  select id, 3 from public.clients where slug = 'jkm'
  on conflict (client_id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. anon, a client member and an admin: every statement on every hq_* table
--    is refused with permission denied. The DO block is the same each time;
--    only hqtest.who differs.
-- ---------------------------------------------------------------------------
select set_config('hqtest.who', 'anon', true);
set local role anon;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);

do $$
declare
  who  text := current_setting('hqtest.who');
  stmt text;
  n    bigint;
begin
  foreach stmt in array array[
    'select count(*) from public.hq_fx_rates',
    'insert into public.hq_fx_rates (currency, eur_per_unit) values (''USD'', 0.9)',
    'update public.hq_fx_rates set eur_per_unit = 2',
    'delete from public.hq_fx_rates',
    'select count(*) from public.hq_client_accounts',
    'insert into public.hq_client_accounts (client_id, currency) values (''dd000000-0000-4000-8000-0000000000dd'', ''EUR'')',
    'update public.hq_client_accounts set monthly_fee = 0',
    'delete from public.hq_client_accounts',
    'select count(*) from public.hq_prospects',
    'insert into public.hq_prospects (company) values (''x'')',
    'update public.hq_prospects set company = ''x''',
    'delete from public.hq_prospects',
    'select count(*) from public.hq_tasks',
    'insert into public.hq_tasks (title) values (''x'')',
    'update public.hq_tasks set title = ''x''',
    'delete from public.hq_tasks',
    'select count(*) from public.hq_checklist',
    'insert into public.hq_checklist (key, label) values (''hqtest'', ''x'')',
    'update public.hq_checklist set note = ''x''',
    'delete from public.hq_checklist',
    'select count(*) from public.hq_inbox_snapshot',
    'insert into public.hq_inbox_snapshot (client_id) values (''dd000000-0000-4000-8000-0000000000dd'')',
    'update public.hq_inbox_snapshot set waiting = 0',
    'delete from public.hq_inbox_snapshot'
  ] loop
    begin
      if stmt like 'select%' then execute stmt into n; else execute stmt; end if;
      raise exception 'LEAK: % could run: %', who, stmt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

reset role;
select set_config('hqtest.who', 'member d0000000-0000-4000-8000-00000000000d', true);
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'd0000000-0000-4000-8000-00000000000d', 'role', 'authenticated')::text, true);

do $$
declare
  who  text := current_setting('hqtest.who');
  stmt text;
  n    bigint;
begin
  -- Sanity: this really is a working member session.
  if private.my_client_id() is distinct from 'dd000000-0000-4000-8000-0000000000dd'::uuid then
    raise exception 'FAIL: % my_client_id() = %', who, private.my_client_id();
  end if;

  foreach stmt in array array[
    'select count(*) from public.hq_fx_rates',
    'insert into public.hq_fx_rates (currency, eur_per_unit) values (''USD'', 0.9)',
    'update public.hq_fx_rates set eur_per_unit = 2',
    'delete from public.hq_fx_rates',
    'select count(*) from public.hq_client_accounts',
    'insert into public.hq_client_accounts (client_id, currency) values (''dd000000-0000-4000-8000-0000000000dd'', ''EUR'')',
    'update public.hq_client_accounts set monthly_fee = 0',
    'delete from public.hq_client_accounts',
    'select count(*) from public.hq_prospects',
    'insert into public.hq_prospects (company) values (''x'')',
    'update public.hq_prospects set company = ''x''',
    'delete from public.hq_prospects',
    'select count(*) from public.hq_tasks',
    'insert into public.hq_tasks (title) values (''x'')',
    'update public.hq_tasks set title = ''x''',
    'delete from public.hq_tasks',
    'select count(*) from public.hq_checklist',
    'insert into public.hq_checklist (key, label) values (''hqtest'', ''x'')',
    'update public.hq_checklist set note = ''x''',
    'delete from public.hq_checklist',
    'select count(*) from public.hq_inbox_snapshot',
    'insert into public.hq_inbox_snapshot (client_id) values (''dd000000-0000-4000-8000-0000000000dd'')',
    'update public.hq_inbox_snapshot set waiting = 0',
    'delete from public.hq_inbox_snapshot'
  ] loop
    begin
      if stmt like 'select%' then execute stmt into n; else execute stmt; end if;
      raise exception 'LEAK: % could run: %', who, stmt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

reset role;
select set_config('hqtest.who', 'admin ae000000-0000-4000-8000-0000000000ae', true);
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'ae000000-0000-4000-8000-0000000000ae', 'role', 'authenticated')::text, true);

do $$
declare
  who  text := current_setting('hqtest.who');
  stmt text;
  n    bigint;
begin
  -- Sanity: this really is an admin session (admins can read every client).
  if not private.is_admin() then raise exception 'FAIL: % is_admin() is false', who; end if;

  foreach stmt in array array[
    'select count(*) from public.hq_fx_rates',
    'insert into public.hq_fx_rates (currency, eur_per_unit) values (''USD'', 0.9)',
    'update public.hq_fx_rates set eur_per_unit = 2',
    'delete from public.hq_fx_rates',
    'select count(*) from public.hq_client_accounts',
    'insert into public.hq_client_accounts (client_id, currency) values (''dd000000-0000-4000-8000-0000000000dd'', ''EUR'')',
    'update public.hq_client_accounts set monthly_fee = 0',
    'delete from public.hq_client_accounts',
    'select count(*) from public.hq_prospects',
    'insert into public.hq_prospects (company) values (''x'')',
    'update public.hq_prospects set company = ''x''',
    'delete from public.hq_prospects',
    'select count(*) from public.hq_tasks',
    'insert into public.hq_tasks (title) values (''x'')',
    'update public.hq_tasks set title = ''x''',
    'delete from public.hq_tasks',
    'select count(*) from public.hq_checklist',
    'insert into public.hq_checklist (key, label) values (''hqtest'', ''x'')',
    'update public.hq_checklist set note = ''x''',
    'delete from public.hq_checklist',
    'select count(*) from public.hq_inbox_snapshot',
    'insert into public.hq_inbox_snapshot (client_id) values (''dd000000-0000-4000-8000-0000000000dd'')',
    'update public.hq_inbox_snapshot set waiting = 0',
    'delete from public.hq_inbox_snapshot'
  ] loop
    begin
      if stmt like 'select%' then execute stmt into n; else execute stmt; end if;
      raise exception 'LEAK: % could run: %', who, stmt;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- 3. service_role reads and writes every hq_* table, and the triggers hold.
-- ---------------------------------------------------------------------------
set local role service_role;

do $$
declare
  jkm      uuid := (select id from public.clients where slug = 'jkm');
  client_d uuid := 'dd000000-0000-4000-8000-0000000000dd';
  prospect uuid := 'e0000000-0000-4000-8000-0000000000e0';
  n        bigint;
begin
  -- Read and write every table.
  update public.hq_fx_rates set eur_per_unit = 1.18 where currency = 'GBP';
  insert into public.hq_fx_rates (currency, eur_per_unit) values ('USD', 0.92) on conflict (currency) do update set eur_per_unit = excluded.eur_per_unit;
  select count(*) into n from public.hq_fx_rates where currency in ('EUR', 'GBP', 'USD');
  if n <> 3 then raise exception 'FAIL: service_role sees % fx rates', n; end if;

  update public.hq_client_accounts set status = 'active', monthly_fee = 1600 where client_id = client_d;
  select count(*) into n from public.hq_client_accounts where client_id = client_d and status = 'active' and monthly_fee = 1600;
  if n <> 1 then raise exception 'FAIL: service_role could not update hq_client_accounts'; end if;

  -- now() is fixed for the transaction, so backdate first, then change the stage.
  update public.hq_prospects set stage_changed_at = now() - interval '1 day' where id = prospect;
  update public.hq_prospects set next_action = 'Send deck' where id = prospect;
  if (select stage_changed_at from public.hq_prospects where id = prospect) <> now() - interval '1 day' then
    raise exception 'FAIL: stage_changed_at moved without a stage change';
  end if;
  update public.hq_prospects set stage = 'call_booked' where id = prospect;
  if (select stage_changed_at from public.hq_prospects where id = prospect) <> now() then
    raise exception 'FAIL: stage_changed_at did not move on a stage change';
  end if;

  update public.hq_tasks set done_at = now() where prospect_id = prospect;
  insert into public.hq_tasks (title, client_id) values ('HQ test task 2', client_d);
  select count(*) into n from public.hq_tasks where title like 'HQ test task%';
  if n <> 2 then raise exception 'FAIL: service_role sees % test tasks', n; end if;

  update public.hq_checklist set done_on = current_date where key = 'domain';
  update public.hq_inbox_snapshot set waiting = 5 where client_id = jkm;
  select waiting into n from public.hq_inbox_snapshot where client_id = jkm;
  if n <> 5 then raise exception 'FAIL: service_role could not update hq_inbox_snapshot'; end if;

  delete from public.hq_tasks where title = 'HQ test task 2';
  delete from public.hq_client_accounts where client_id = client_d;

  -- hq_client_accounts refuses the internal client.
  begin
    insert into public.hq_client_accounts (client_id, currency) values (jkm, 'EUR');
    raise exception 'LEAK: the internal client got a client account';
  exception when raise_exception then
    if sqlerrm not like 'internal client cannot have a client account%' then raise; end if;
  end;

  -- hq_inbox_snapshot refuses a non-internal client.
  begin
    insert into public.hq_inbox_snapshot (client_id, waiting) values (client_d, 1);
    raise exception 'LEAK: a paying client got an inbox snapshot';
  exception when raise_exception then
    if sqlerrm not like 'inbox snapshot is for the internal client only%' then raise; end if;
  end;

  -- A prospect can't link to a paying client's meeting, or to the internal client.
  insert into public.client_meetings (id, client_id, source_id, company) values
    ('f0000000-0000-4000-8000-0000000000f0', client_d, 'hqtest-d-1', 'Client D Prospect');
  begin
    update public.hq_prospects set meeting_id = 'f0000000-0000-4000-8000-0000000000f0' where id = prospect;
    raise exception 'LEAK: a prospect linked to a paying client''s meeting';
  exception when raise_exception then
    if sqlerrm not like 'prospect meeting must be an internal client meeting%' then raise; end if;
  end;
  begin
    update public.hq_prospects set client_id = jkm where id = prospect;
    raise exception 'LEAK: a prospect linked to the internal client';
  exception when raise_exception then
    if sqlerrm not like 'prospect cannot link to the internal client%' then raise; end if;
  end;

  -- Money and counts can't go negative; EUR stays 1.
  begin
    insert into public.hq_client_accounts (client_id, currency, monthly_fee) values (client_d, 'EUR', -1);
    raise exception 'FAIL: a negative monthly fee was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.hq_inbox_snapshot set waiting = -1 where client_id = jkm;
    raise exception 'FAIL: a negative waiting count was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.hq_fx_rates set eur_per_unit = 2 where currency = 'EUR';
    raise exception 'FAIL: the EUR rate could be changed';
  exception when check_violation then null;
  end;
  begin
    insert into public.hq_tasks (title, client_id, prospect_id) values ('x', client_d, prospect);
    raise exception 'FAIL: a task linked to both a client and a prospect';
  exception when check_violation then null;
  end;
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- 4. A client can't change sides once it has hq data (as postgres).
-- ---------------------------------------------------------------------------
do $$
begin
  insert into public.hq_client_accounts (client_id, currency) values ('dd000000-0000-4000-8000-0000000000dd', 'EUR');
  delete from public.client_members where client_id = 'dd000000-0000-4000-8000-0000000000dd';
  begin
    update public.clients set internal = true where id = 'dd000000-0000-4000-8000-0000000000dd';
    raise exception 'LEAK: a client with a client account was made internal';
  exception when raise_exception then
    if sqlerrm not like 'client with a client account cannot be made internal%' then raise; end if;
  end;
  begin
    update public.clients set internal = false where slug = 'jkm';
    raise exception 'LEAK: the internal client with an inbox snapshot was made non-internal';
  exception when raise_exception then
    if sqlerrm not like 'client with an inbox snapshot must stay internal%' then raise; end if;
  end;
end $$;

do $$ begin raise notice 'ALL HQ TABLE TESTS PASSED'; end $$;

rollback;
