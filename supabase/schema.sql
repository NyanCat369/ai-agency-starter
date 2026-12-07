-- AI Lead Intake & Appointment Booking — Supabase schema
-- Run in the Supabase SQL editor or via `supabase db push`.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$ begin
  create type lead_status as enum ('new', 'qualifying', 'qualified', 'unqualified', 'booked', 'lost');
exception when duplicate_object then null; end $$;

do $$ begin
  create type lead_temperature as enum ('hot', 'warm', 'cold');
exception when duplicate_object then null; end $$;

do $$ begin
  create type message_role as enum ('lead', 'agent', 'ai', 'system');
exception when duplicate_object then null; end $$;

do $$ begin
  create type appointment_status as enum ('requested', 'confirmed', 'rescheduled', 'cancelled', 'completed', 'no_show');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at current
-- ---------------------------------------------------------------------------
create or replace function set_updated_at()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- leads
-- ---------------------------------------------------------------------------
create table if not exists leads (
  id               uuid primary key default gen_random_uuid(),
  external_id      text,                         -- id from the source system (form, CRM, ad platform)
  source           text not null default 'webhook',
  full_name        text,
  email            text,
  phone            text,
  company          text,
  timezone         text,                         -- IANA tz, e.g. 'America/New_York'
  status           lead_status not null default 'new',
  temperature      lead_temperature,
  score            smallint check (score between 0 and 100),
  service_interest text,
  budget           text,
  urgency          text,
  ai_summary       text,
  raw_payload      jsonb not null default '{}'::jsonb,
  qualified_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (source, external_id)
);

create index if not exists leads_status_idx     on leads (status);
create index if not exists leads_created_at_idx on leads (created_at desc);
create index if not exists leads_email_idx      on leads (lower(email));

drop trigger if exists leads_updated_at on leads;
create trigger leads_updated_at before update on leads
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- conversations: one thread per lead per channel
-- ---------------------------------------------------------------------------
create table if not exists conversations (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid not null references leads (id) on delete cascade,
  channel     text not null default 'web',       -- web | sms | email | whatsapp | voice
  is_open     boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists conversations_lead_idx on conversations (lead_id);

drop trigger if exists conversations_updated_at on conversations;
create trigger conversations_updated_at before update on conversations
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- messages: individual turns inside a conversation
-- ---------------------------------------------------------------------------
create table if not exists messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references conversations (id) on delete cascade,
  role             message_role not null,
  content          text not null,
  metadata         jsonb not null default '{}'::jsonb,  -- e.g. model, token usage, qualification output
  created_at       timestamptz not null default now()
);

create index if not exists messages_conversation_idx on messages (conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- appointments
-- ---------------------------------------------------------------------------
create table if not exists appointments (
  id               uuid primary key default gen_random_uuid(),
  lead_id          uuid not null references leads (id) on delete cascade,
  conversation_id  uuid references conversations (id) on delete set null,
  status           appointment_status not null default 'requested',
  title            text not null default 'Discovery call',
  starts_at        timestamptz,                  -- null when the lead gave only a vague preference
  ends_at          timestamptz,
  timezone         text,
  requested_text   text,                         -- the lead's original wording, e.g. "next Tuesday afternoon"
  ai_confidence    real check (ai_confidence between 0 and 1),
  meeting_url      text,
  calendar_event_id text,
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create index if not exists appointments_lead_idx      on appointments (lead_id);
create index if not exists appointments_starts_at_idx on appointments (starts_at);
create index if not exists appointments_status_idx    on appointments (status);

drop trigger if exists appointments_updated_at on appointments;
create trigger appointments_updated_at before update on appointments
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- RLS is enabled with no policies, so the anon and authenticated roles can't
-- read or write these tables through the API. All app access (lead intake,
-- webhook, dashboard) goes through server code using the service-role key,
-- which bypasses RLS; the dashboard checks the signed-in user against
-- DASHBOARD_ALLOWED_EMAILS before reading. See docs/supabase-security.md.
--
-- Do not add "to authenticated using (true)" policies: they would let any
-- signed-in Supabase user read every row. For multi-client access, add
-- per-client policies scoped to auth.uid() instead.
-- ---------------------------------------------------------------------------
alter table leads         enable row level security;
alter table conversations enable row level security;
alter table messages      enable row level security;
alter table appointments  enable row level security;

-- Earlier versions of this file created blanket read policies. Dropping them
-- here keeps re-runs of this file from leaving them in place.
drop policy if exists "authenticated read leads"         on leads;
drop policy if exists "authenticated read conversations" on conversations;
drop policy if exists "authenticated read messages"      on messages;
drop policy if exists "authenticated read appointments"  on appointments;
