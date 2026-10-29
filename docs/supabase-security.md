# Supabase security and dashboard sign-in

Last updated: 28 October 2026.

## 1. Current position

| Item | Status |
|---|---|
| Public sign-ups | **Disabled** by the project owner in Supabase on 28 October 2026. The administrator account was created manually. |
| RLS on `leads`, `conversations`, `messages`, `appointments` | Enabled (confirmed by the project owner). |
| Blanket `authenticated` read policies | **Removed** by the project owner on 28 October 2026 using the SQL in section 3. The section 4 query showed `policy_count = 0` on all four tables. `supabase/schema.sql` no longer creates these policies, and re-running it drops them. |
| Anon (`anon`) access | No policies, so anonymous API requests return no rows. |
| Writes through the public API | No insert, update or delete policies, so only server code with the service-role key can write. |
| Service-role key | Used only in server code (`lib/supabase.ts`) and never sent to the browser. Keep it out of any `NEXT_PUBLIC_*` variable. |

## 2. Why the app doesn't need RLS policies

Every table read and write goes through `getSupabaseAdmin()` (service-role key, which bypasses RLS):

| Path | Code | Access |
|---|---|---|
| Lead intake (website form and webhook) | `lib/lead-intake.ts` | Reads, inserts and updates on all four tables |
| Dashboard data | `lib/dashboard-data.ts` | Reads `leads` and `appointments` (joined to `leads` and `conversations`), after `requireDashboardUser()` |

The anon key (`@supabase/ssr`, in `proxy.ts`, `lib/supabase-auth.ts` and
`app/login/actions.ts`) is used only for `auth.getUser()`,
`auth.signInWithPassword()` and `auth.signOut()`. It never queries a table.
There is no browser Supabase client.

So with RLS on and no policies, direct API access is denied for everyone except
the server, and the app keeps working.

## 3. Removing the old policies (run manually in the SQL editor)

```sql
begin;

drop policy if exists "authenticated read leads"         on public.leads;
drop policy if exists "authenticated read conversations" on public.conversations;
drop policy if exists "authenticated read messages"      on public.messages;
drop policy if exists "authenticated read appointments"  on public.appointments;

alter table public.leads         enable row level security;
alter table public.conversations enable row level security;
alter table public.messages      enable row level security;
alter table public.appointments  enable row level security;

commit;
```

Safe to re-run. No data or table structure changes. Afterwards, sign in to
`/dashboard` and submit one test lead to confirm everything still works.

Rollback, only if something breaks (this restores the old, overly permissive state):

```sql
create policy "authenticated read leads"         on public.leads         for select to authenticated using (true);
create policy "authenticated read conversations" on public.conversations for select to authenticated using (true);
create policy "authenticated read messages"      on public.messages      for select to authenticated using (true);
create policy "authenticated read appointments"  on public.appointments  for select to authenticated using (true);
```

## 4. Verification (read-only)

```sql
select
  c.relname                      as table_name,
  c.relrowsecurity               as rls_enabled,
  count(p.policyname)            as policy_count,
  string_agg(p.policyname, ', ') as remaining_policies
from pg_class c
join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
left join pg_policies p on p.schemaname = 'public' and p.tablename = c.relname
where c.relname in ('leads', 'conversations', 'messages', 'appointments')
group by c.relname, c.relrowsecurity
order by c.relname;
```

Expected: 4 rows, each with `rls_enabled = true` and `policy_count = 0`.

## 5. Future multi-client access (Phase 2)

Don't reintroduce `to authenticated using (true)`. When clients get their own
dashboards, add a `client_id` column and per-client policies, for example:

```sql
-- Illustrative only; requires the Phase 2 clients / client_members tables.
create policy "members read own client leads" on public.leads
  for select to authenticated
  using (client_id in (select client_id from client_members where user_id = auth.uid()));
```

## 6. Dashboard sign-in setup

1. Public sign-ups are disabled and your administrator account exists (done).
2. Copy the **anon** (or **publishable**) key: Project Settings → API.
3. Add to `.env.local` and to Vercel (Production and Preview):
   ```
   SUPABASE_ANON_KEY=...
   DASHBOARD_ALLOWED_EMAILS=you@yourdomain.com
   ```
   `DASHBOARD_ALLOWED_EMAILS` takes a comma-separated list. If it is empty, nobody can sign in (the dashboard fails closed).
4. Visit `/dashboard`. You are redirected to `/login`, and after signing in you return to the dashboard.

How access is enforced:
- `proxy.ts` (Next.js 16 replacement for `middleware.ts`) verifies the Supabase session (`auth.getUser()`) and the allowlist on every `/dashboard` request.
- `requireDashboardUser()` repeats the check in the page **and** in each data loader (`lib/dashboard-data.ts`), so service-role reads never run for an unauthenticated request.
- Sign-in attempts are rate-limited per IP and per email. Non-allowlisted emails get the same response as a wrong password and never reach Supabase.
- If public sign-ups are ever re-enabled, the allowlist still keeps new accounts out of the dashboard, and with no RLS policies they can't read data through the API either.
