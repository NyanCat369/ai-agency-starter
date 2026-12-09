-- JKM HQ, step 1: JKM itself as an internal client (slug 'jkm').
--
-- Self-contained on top of 001_client_portal.sql and safe to run more than
-- once. See docs/jkm-hq.md and supabase/tests/002_internal_client_leak_test.sql.
--
-- JKM's own Sellbird numbers sync into the same tables as a client's, under
-- the internal client row. It must never be visible in a client portal:
-- - client_members can't hold a row for an internal client (trigger).
-- - A client with members can't be flipped to internal (trigger).
-- - Even if a membership got in, my_client_id() and the client_members policy
--   ignore internal clients, so RLS returns nothing.
-- - The app also filters internal = false in every admin list, and
--   resolvePortalUser() rejects an internal client.

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Column and "only one internal client"
-- ---------------------------------------------------------------------------
alter table public.clients add column if not exists internal boolean not null default false;

create unique index if not exists clients_one_internal on public.clients (internal) where internal;

-- ---------------------------------------------------------------------------
-- Helper: is this an internal client? SECURITY DEFINER so policies can call it
-- without going through RLS on clients.
-- ---------------------------------------------------------------------------
create or replace function private.is_internal_client(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select internal from public.clients where id = target), false)
$$;

-- ---------------------------------------------------------------------------
-- No portal member can ever belong to an internal client.
-- ---------------------------------------------------------------------------
create or replace function private.reject_internal_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.clients where id = new.client_id and internal) then
    raise exception 'internal client cannot have members';
  end if;
  return new;
end $$;

drop trigger if exists client_members_not_internal on public.client_members;
create trigger client_members_not_internal before insert or update on public.client_members
  for each row execute function private.reject_internal_member();

-- ---------------------------------------------------------------------------
-- A client that has members can't become internal.
-- ---------------------------------------------------------------------------
create or replace function private.reject_internal_flip() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.client_members where client_id = new.id) then
    raise exception 'client with members cannot be made internal';
  end if;
  return new;
end $$;

drop trigger if exists clients_internal_no_members on public.clients;
create trigger clients_internal_no_members before update of internal on public.clients
  for each row when (new.internal and not old.internal)
  execute function private.reject_internal_flip();

-- ---------------------------------------------------------------------------
-- RLS helpers and policies: internal clients resolve to nothing for members.
-- ---------------------------------------------------------------------------
create or replace function private.my_client_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.client_id
  from public.client_members m
  join public.clients c on c.id = m.client_id and not c.internal
  where m.user_id = (select auth.uid())
$$;

drop policy if exists "own membership or admin" on public.client_members;
create policy "own membership or admin" on public.client_members for select to authenticated
  using (
    (user_id = (select auth.uid()) and not private.is_internal_client(client_id))
    or (select private.is_admin())
  );

revoke all on function private.is_internal_client(uuid), private.reject_internal_member(), private.reject_internal_flip()
  from public, anon, authenticated;
grant execute on function private.is_internal_client(uuid) to authenticated;
revoke all on function private.my_client_id() from public, anon;
grant execute on function private.my_client_id() to authenticated;

-- ---------------------------------------------------------------------------
-- The JKM row. Runs after the triggers, so an existing 'jkm' client that has
-- members makes this migration fail instead of becoming internal.
-- ---------------------------------------------------------------------------
insert into public.clients (slug, name, internal) values ('jkm', 'JKM Growth', true)
  on conflict (slug) do update set internal = true;
