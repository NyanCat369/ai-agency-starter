# Supabase security audit and dashboard sign-in setup

Audit date: 28 October 2026. Nothing in production was changed. Every
recommended change below needs your approval before it is applied.

## 1. What was checked

| Check | Method | Result |
|---|---|---|
| Policies defined in the repo | Read `supabase/schema.sql` | RLS is **enabled** on `leads`, `conversations`, `messages` and `appointments`. Each table has one policy: `for select to authenticated using (true)`. There are no insert, update or delete policies and no `anon` policies. |
| Auth settings (live) | Read-only `GET /auth/v1/settings` | `disable_signup: false` (**public sign-ups are enabled**), email provider on, email confirmation required, anonymous sign-ins off. |
| Auth users (live) | Read-only admin list | 0 users. |
| Live policies match `schema.sql` | Not possible without SQL access | **NOT VERIFIED.** Run the query in section 4. |

## 2. Remaining database exposure

| Risk | Severity | Why |
|---|---|---|
| **Any authenticated user can read every lead, message and appointment** | **CRITICAL** | The `using (true)` policies grant read access to every row for *any* signed-in Supabase user. Sign-ups are open, so anyone holding the project's anon/publishable key can create an account, confirm their email and query the REST API directly. They bypass the dashboard and its allowlist entirely. This app never sends the anon key to browsers, which lowers but does not remove the risk: the key is not treated as a secret by Supabase. |
| Unauthenticated (`anon`) access | Low | With RLS on and no `anon` policies, anonymous requests return no rows. |
| Writes through the public API | Low | There are no insert, update or delete policies, so only the service-role key (server-side only) can write. |
| Service-role key | Controlled | It is used only in server code (`lib/supabase.ts`) and never sent to the browser. Keep it out of any `NEXT_PUBLIC_*` variable. |

## 3. Recommended fixes (need your approval)

**A. Disable public sign-ups (dashboard toggle, not a schema change). Do this before adding the anon key anywhere.**
Supabase Dashboard → Authentication → Sign In / Providers → turn off **"Allow new users to sign up"**.
Then create your own user under Authentication → Users → **Add user** (email and password, "Auto confirm user" ticked).

**B. Remove the blanket `authenticated` read policies (schema change).**
The dashboard reads data with the service-role key on the server, after the
allowlist check, so no client needs these policies. Removing them makes RLS
deny all direct API reads while the app keeps working.

```sql
-- Proposed, not applied. Run in the Supabase SQL editor after approval.
drop policy if exists "authenticated read leads"         on leads;
drop policy if exists "authenticated read conversations" on conversations;
drop policy if exists "authenticated read messages"      on messages;
drop policy if exists "authenticated read appointments"  on appointments;
```

When multi-client dashboards arrive (Phase 2), replace these with per-client
policies, e.g. `using (client_id in (select client_id from client_members where user_id = auth.uid()))`.

## 4. Verify the live policies

Read-only. Run in the SQL editor and compare with section 1:

```sql
select tablename, policyname, roles, cmd, qual
from pg_policies
where schemaname = 'public'
order by tablename, policyname;

select relname, relrowsecurity
from pg_class
where relname in ('leads', 'conversations', 'messages', 'appointments');
```

## 5. Dashboard sign-in setup

1. Apply fix **A** above and create your user.
2. Copy the **anon** (or **publishable**) key: Project Settings → API.
3. Add to `.env.local` and to Vercel (Production and Preview):
   ```
   SUPABASE_ANON_KEY=...
   DASHBOARD_ALLOWED_EMAILS=you@yourdomain.com
   ```
   `DASHBOARD_ALLOWED_EMAILS` takes a comma-separated list. If it is empty, nobody can sign in (the dashboard fails closed).
4. Visit `/dashboard`. You are redirected to `/login`, and after signing in you return to the dashboard.

How access is enforced:
- `middleware.ts` verifies the Supabase session (`auth.getUser()`) and the allowlist on every `/dashboard` request.
- `requireDashboardUser()` repeats the check in the page **and** in each data loader (`lib/dashboard-data.ts`), so service-role reads never run for an unauthenticated request.
- Sign-in attempts are rate-limited per IP and per email. Non-allowlisted emails get the same response as a wrong password and never reach Supabase.
