-- Client portal, step 1: schema and Row Level Security.
--
-- Self-contained: runs on a fresh Supabase project without supabase/schema.sql,
-- and is safe to run more than once. See reports/latest.md for the design and
-- supabase/tests/001_client_portal_leak_test.sql for the isolation test.
--
-- Access model:
-- - A client member (one row in client_members) can SELECT only their own
--   client's rows. Each user belongs to at most one client.
-- - An admin (a row in admins) can SELECT every row. The app also checks
--   DASHBOARD_ALLOWED_EMAILS before showing the admin dashboard.
-- - Nobody but service_role can write: there are no INSERT/UPDATE/DELETE
--   grants or policies for anon or authenticated.
-- - Membership is looked up on every query, never read from JWT claims, so
--   removing a member takes effect immediately.
--
-- Never add "using (true)" policies here. Any view over these tables must be
-- created with (security_invoker = true). Keep these tables out of Realtime.

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at current (same definition as schema.sql)
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- Helper functions live in a schema the Data API does not expose.
create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.clients (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name        text not null,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- Several members per client; each user belongs to one client only.
create table if not exists public.client_members (
  client_id   uuid not null references public.clients (id) on delete cascade,
  user_id     uuid not null unique references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (client_id, user_id)
);

create table if not exists public.admins (
  user_id     uuid primary key references auth.users (id) on delete cascade
);

-- One row per client per UTC day. The sync upserts on the primary key, which
-- also serves "last 7/30 days for client X".
create table if not exists public.campaign_stats_daily (
  client_id        uuid not null references public.clients (id) on delete cascade,
  day              date not null,
  sent             integer not null default 0 check (sent >= 0),
  delivered        integer not null default 0 check (delivered >= 0),
  replies          integer not null default 0 check (replies >= 0),
  positive_replies integer not null default 0 check (positive_replies >= 0), -- interested + accepted_offer
  meetings_booked  integer not null default 0 check (meetings_booked >= 0),
  bounces          integer not null default 0 check (bounces >= 0),
  opt_outs         integer not null default 0 check (opt_outs >= 0),
  synced_at        timestamptz not null default now(),
  primary key (client_id, day)
);

do $$ begin
  create type public.client_meeting_status as enum ('booked', 'held', 'no_show', 'cancelled', 'rescheduled');
exception when duplicate_object then null; end $$;

create table if not exists public.client_meetings (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references public.clients (id) on delete cascade,
  source_id     text not null,              -- Sellbird meetings.id
  company       text not null default '',
  contact_name  text not null default '',
  meeting_at    timestamptz,                -- null when only "they booked" is known
  status        public.client_meeting_status not null default 'booked',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (client_id, source_id)
);

create index if not exists client_meetings_client_date_idx
  on public.client_meetings (client_id, meeting_at desc nulls last);

drop trigger if exists client_meetings_updated_at on public.client_meetings;
create trigger client_meetings_updated_at before update on public.client_meetings
  for each row execute function public.set_updated_at();

-- Per-client sync credential. Only the SHA-256 hash of the token is stored.
create table if not exists public.client_sync_tokens (
  client_id     uuid primary key references public.clients (id) on delete cascade,
  token_hash    text not null unique,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);

-- ---------------------------------------------------------------------------
-- Helper functions
-- SECURITY DEFINER so the lookups don't recurse through RLS; empty
-- search_path so they can't be hijacked.
-- ---------------------------------------------------------------------------
create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()))
$$;

create or replace function private.my_client_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select client_id from public.client_members where user_id = (select auth.uid())
$$;

-- ---------------------------------------------------------------------------
-- Grants ("Grant API access to new tables automatically" is off, so nothing
-- is granted unless listed here). Revoke first so re-runs reset to this state.
-- ---------------------------------------------------------------------------
revoke all on public.clients, public.client_members, public.admins, public.campaign_stats_daily,
              public.client_meetings, public.client_sync_tokens
  from public, anon, authenticated;

grant select on public.clients, public.client_members, public.campaign_stats_daily, public.client_meetings
  to authenticated;

grant all on public.clients, public.client_members, public.admins, public.campaign_stats_daily,
             public.client_meetings, public.client_sync_tokens
  to service_role;

revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

revoke all on function private.is_admin(), private.my_client_id() from public, anon;
grant execute on function private.is_admin(), private.my_client_id() to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security: read policies for authenticated only. No write
-- policies exist, so only service_role (which bypasses RLS) can write.
-- admins and client_sync_tokens have RLS on and no policies at all.
-- ---------------------------------------------------------------------------
alter table public.clients              enable row level security;
alter table public.client_members       enable row level security;
alter table public.admins               enable row level security;
alter table public.campaign_stats_daily enable row level security;
alter table public.client_meetings      enable row level security;
alter table public.client_sync_tokens   enable row level security;

drop policy if exists "member or admin reads client" on public.clients;
create policy "member or admin reads client" on public.clients for select to authenticated
  using (id = (select private.my_client_id()) or (select private.is_admin()));

drop policy if exists "own membership or admin" on public.client_members;
create policy "own membership or admin" on public.client_members for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "member or admin reads stats" on public.campaign_stats_daily;
create policy "member or admin reads stats" on public.campaign_stats_daily for select to authenticated
  using (client_id = (select private.my_client_id()) or (select private.is_admin()));

drop policy if exists "member or admin reads meetings" on public.client_meetings;
create policy "member or admin reads meetings" on public.client_meetings for select to authenticated
  using (client_id = (select private.my_client_id()) or (select private.is_admin()));
