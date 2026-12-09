-- JKM HQ, step 4: the admin-only hq_* tables.
--
-- Self-contained on top of 001_client_portal.sql and 002_jkm_hq_internal_client.sql,
-- and safe to run more than once. See docs/jkm-hq.md and
-- supabase/tests/003_hq_tables_leak_test.sql.
--
-- Access model: service_role only.
-- - No grants to anon or authenticated on any hq_* table or hq_* type, so the
--   Data API refuses them before RLS is even looked at. That includes admins:
--   the app reads these tables with the service-role client, server-side, after
--   requireDashboardUser().
-- - RLS is enabled on every hq_* table with NO policies, as a second wall.
-- - Never add policies or grants for anon/authenticated here, never expose
--   these tables through a view, and keep them out of Realtime.
--
-- JKM's internal client (clients.internal) never appears in hq_client_accounts,
-- and hq_inbox_snapshot holds the internal client only (triggers below).

create schema if not exists private;

do $$ begin
  if to_regclass('public.clients') is null or not exists (
    select 1 from information_schema.columns where table_schema = 'public' and table_name = 'clients' and column_name = 'internal'
  ) then
    raise exception 'run 001_client_portal.sql and 002_jkm_hq_internal_client.sql first';
  end if;
end $$;

-- Shared trigger: keep updated_at current (same definition as 001 and schema.sql).
create or replace function public.set_updated_at()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.hq_currency as enum ('USD', 'GBP', 'EUR');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.hq_account_status as enum ('onboarding', 'active', 'paused', 'notice', 'ended');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.hq_stage as enum ('replied', 'call_booked', 'call_held', 'proposal_sent', 'won', 'lost');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- hq_fx_rates: one rate per currency, overwritten by hand (EUR per 1 unit).
-- ---------------------------------------------------------------------------
create table if not exists public.hq_fx_rates (
  currency      public.hq_currency primary key,
  eur_per_unit  numeric(12,6) not null check (eur_per_unit > 0),
  updated_at    timestamptz not null default now(),
  check (currency <> 'EUR' or eur_per_unit = 1)
);

insert into public.hq_fx_rates (currency, eur_per_unit) values ('EUR', 1)
  on conflict (currency) do nothing;

drop trigger if exists hq_fx_rates_updated_at on public.hq_fx_rates;
create trigger hq_fx_rates_updated_at before update on public.hq_fx_rates
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- hq_client_accounts: billing for each paying client (never the internal one).
-- ---------------------------------------------------------------------------
create table if not exists public.hq_client_accounts (
  client_id          uuid primary key references public.clients (id) on delete cascade,
  plan               text not null default '' check (char_length(plan) <= 120),
  monthly_fee        numeric(10,2) not null default 0 check (monthly_fee >= 0),
  currency           public.hq_currency not null,
  setup_fee          numeric(10,2) not null default 0 check (setup_fee >= 0),
  setup_fee_due_on   date,
  setup_fee_paid_on  date,
  start_date         date,
  min_term_end       date,
  status             public.hq_account_status not null default 'onboarding',
  ends_on            date,
  notes              text not null default '' check (char_length(notes) <= 4000),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (min_term_end is null or start_date is null or min_term_end >= start_date),
  check (ends_on is null or start_date is null or ends_on >= start_date)
);

create index if not exists hq_client_accounts_status_idx on public.hq_client_accounts (status);

drop trigger if exists hq_client_accounts_updated_at on public.hq_client_accounts;
create trigger hq_client_accounts_updated_at before update on public.hq_client_accounts
  for each row execute function public.set_updated_at();

create or replace function private.hq_reject_internal_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.clients where id = new.client_id and internal) then
    raise exception 'internal client cannot have a client account';
  end if;
  return new;
end $$;

drop trigger if exists hq_client_accounts_not_internal on public.hq_client_accounts;
create trigger hq_client_accounts_not_internal before insert or update on public.hq_client_accounts
  for each row execute function private.hq_reject_internal_account();

-- ---------------------------------------------------------------------------
-- hq_prospects: JKM's sales pipeline (manual, optionally linked to a synced
-- JKM call in client_meetings).
-- ---------------------------------------------------------------------------
create table if not exists public.hq_prospects (
  id                uuid primary key default gen_random_uuid(),
  company           text not null check (char_length(company) between 1 and 200),
  contact_name      text not null default '' check (char_length(contact_name) <= 200),
  email             text check (email is null or char_length(email) <= 320),
  source            text not null default 'outreach' check (source in ('outreach', 'referral', 'inbound', 'other')),
  stage             public.hq_stage not null default 'replied',
  stage_changed_at  timestamptz not null default now(),
  call_at           timestamptz,
  next_action       text not null default '' check (char_length(next_action) <= 500),
  next_action_on    date,
  monthly_value     numeric(10,2) check (monthly_value is null or monthly_value >= 0),
  setup_value       numeric(10,2) check (setup_value is null or setup_value >= 0),
  currency          public.hq_currency not null default 'EUR',
  lost_reason       text not null default '' check (char_length(lost_reason) <= 500),
  meeting_id        uuid references public.client_meetings (id) on delete set null,
  client_id         uuid references public.clients (id) on delete set null,
  notes             text not null default '' check (char_length(notes) <= 4000),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists hq_prospects_stage_next_idx on public.hq_prospects (stage, next_action_on);
create index if not exists hq_prospects_call_at_idx on public.hq_prospects (call_at);
create unique index if not exists hq_prospects_meeting_idx on public.hq_prospects (meeting_id) where meeting_id is not null;

drop trigger if exists hq_prospects_updated_at on public.hq_prospects;
create trigger hq_prospects_updated_at before update on public.hq_prospects
  for each row execute function public.set_updated_at();

-- A linked call must be one of JKM's own (internal client) meetings; a won
-- prospect links to a paying (non-internal) client. Stage changes are stamped.
create or replace function private.hq_check_prospect() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.meeting_id is not null and not exists (
    select 1 from public.client_meetings m join public.clients c on c.id = m.client_id
    where m.id = new.meeting_id and c.internal
  ) then
    raise exception 'prospect meeting must be an internal client meeting';
  end if;
  if new.client_id is not null and exists (select 1 from public.clients where id = new.client_id and internal) then
    raise exception 'prospect cannot link to the internal client';
  end if;
  if tg_op = 'UPDATE' and new.stage is distinct from old.stage then
    new.stage_changed_at = now();
  end if;
  return new;
end $$;

drop trigger if exists hq_prospects_check on public.hq_prospects;
create trigger hq_prospects_check before insert or update on public.hq_prospects
  for each row execute function private.hq_check_prospect();

-- ---------------------------------------------------------------------------
-- hq_tasks: to-dos, optionally linked to one client or one prospect.
-- ---------------------------------------------------------------------------
create table if not exists public.hq_tasks (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(title) between 1 and 300),
  due_on       date,
  done_at      timestamptz,
  client_id    uuid references public.clients (id) on delete set null,
  prospect_id  uuid references public.hq_prospects (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (num_nonnulls(client_id, prospect_id) <= 1)
);

create index if not exists hq_tasks_open_due_idx on public.hq_tasks (due_on) where done_at is null;

drop trigger if exists hq_tasks_updated_at on public.hq_tasks;
create trigger hq_tasks_updated_at before update on public.hq_tasks
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- hq_checklist: business setup items. Seeded once; a re-run keeps your
-- progress (do nothing on conflict).
-- ---------------------------------------------------------------------------
create table if not exists public.hq_checklist (
  key         text primary key check (key ~ '^[a-z0-9_]{2,40}$'),
  label       text not null check (char_length(label) between 1 and 200),
  sort        smallint not null default 0,
  done_on     date,
  note        text not null default '' check (char_length(note) <= 1000),
  updated_at  timestamptz not null default now()
);

insert into public.hq_checklist (key, label, sort) values
  ('domain',               'Domain',                    10),
  ('workspace',            'Google Workspace',          20),
  ('warmup',               'Mailbox warm-up',           30),
  ('postal_address',       'Postal address',            40),
  ('verifier_credits',     'Email verifier credits',    50),
  ('company_registration', 'Company registration',      60),
  ('legal_pages',          'Legal pages published',     70),
  ('accountant',           'Accountant',                80)
on conflict (key) do nothing;

drop trigger if exists hq_checklist_updated_at on public.hq_checklist;
create trigger hq_checklist_updated_at before update on public.hq_checklist
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- hq_inbox_snapshot: "replies waiting" from JKM's own Sellbird. Internal client only.
-- ---------------------------------------------------------------------------
create table if not exists public.hq_inbox_snapshot (
  client_id          uuid primary key references public.clients (id) on delete cascade,
  waiting            integer not null default 0 check (waiting >= 0),
  oldest_waiting_at  timestamptz,
  synced_at          timestamptz not null default now()
);

create or replace function private.hq_require_internal_inbox() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.clients where id = new.client_id and internal) then
    raise exception 'inbox snapshot is for the internal client only';
  end if;
  return new;
end $$;

drop trigger if exists hq_inbox_snapshot_internal_only on public.hq_inbox_snapshot;
create trigger hq_inbox_snapshot_internal_only before insert or update on public.hq_inbox_snapshot
  for each row execute function private.hq_require_internal_inbox();

-- A client can't change sides after the fact: it can't become internal while
-- it has a client account, or stop being internal while it has an inbox snapshot.
create or replace function private.hq_check_internal_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.internal and exists (select 1 from public.hq_client_accounts where client_id = new.id) then
    raise exception 'client with a client account cannot be made internal';
  end if;
  if not new.internal and exists (select 1 from public.hq_inbox_snapshot where client_id = new.id) then
    raise exception 'client with an inbox snapshot must stay internal';
  end if;
  return new;
end $$;

drop trigger if exists clients_internal_hq on public.clients;
create trigger clients_internal_hq before update of internal on public.clients
  for each row when (new.internal is distinct from old.internal)
  execute function private.hq_check_internal_change();

-- ---------------------------------------------------------------------------
-- Grants. "Grant API access to new tables automatically" is off, but revoke
-- first anyway so re-runs reset to exactly this state.
-- ---------------------------------------------------------------------------
revoke all on public.hq_fx_rates, public.hq_client_accounts, public.hq_prospects, public.hq_tasks,
              public.hq_checklist, public.hq_inbox_snapshot
  from public, anon, authenticated;

grant all on public.hq_fx_rates, public.hq_client_accounts, public.hq_prospects, public.hq_tasks,
             public.hq_checklist, public.hq_inbox_snapshot
  to service_role;

-- Types are usable by PUBLIC by default; restrict them to service_role.
revoke all on type public.hq_currency, public.hq_account_status, public.hq_stage from public, anon, authenticated;
grant usage on type public.hq_currency, public.hq_account_status, public.hq_stage to service_role;

-- Trigger functions run as their owner; nobody needs to call them directly.
revoke all on function private.hq_reject_internal_account(), private.hq_check_prospect(),
                       private.hq_require_internal_inbox(), private.hq_check_internal_change()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security: on, with no policies, for every hq_* table.
-- ---------------------------------------------------------------------------
alter table public.hq_fx_rates         enable row level security;
alter table public.hq_client_accounts  enable row level security;
alter table public.hq_prospects        enable row level security;
alter table public.hq_tasks            enable row level security;
alter table public.hq_checklist        enable row level security;
alter table public.hq_inbox_snapshot   enable row level security;

-- Drop any policy that may have been added by hand, so a re-run restores "none".
do $$
declare p record;
begin
  for p in select schemaname, tablename, policyname from pg_policies
           where schemaname = 'public' and tablename like 'hq\_%' loop
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;
