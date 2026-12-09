# JKM HQ

The admin dashboard (`/dashboard`) as JKM's own CEO app. Admin-only, same auth as before (`DASHBOARD_ALLOWED_EMAILS`, `requireDashboardUser()`).

## Decisions (2026-12-09)

- **Replies waiting**: prospect replies with nothing sent back yet, including ones whose reply draft is pending approval in Sellbird. One number.
- **Expected next month**: signed clients only. Prospects are never counted.
- **FX**: one rate per currency (EUR per USD, EUR per GBP), overwritten by hand. No history.
- **Month boundaries** (setup fees this month, expected next month) use **Europe/Ljubljana**.

## The internal JKM client (step 1)

JKM's own Sellbird syncs through the same endpoint and tables as a client's, under one client row with `slug = 'jkm'` and `internal = true` (`supabase/migrations/002_jkm_hq_internal_client.sql`). Four layers keep it out of every client portal:

1. **Database triggers.** `client_members` refuses a row for an internal client, and a client that has members can't be flipped to `internal = true`. A partial unique index allows only one internal client.
2. **RLS.** `private.my_client_id()` and the `client_members` select policy ignore internal clients, so even a forced membership reads 0 rows.
3. **Portal auth.** `resolvePortalUser()` signs out and returns `no_access` unless the client row says `internal = false`.
4. **Admin app.** `getActiveClients`, `getClientsForAdmin` and `resolveSelectedClient` leave out internal clients. The slug `jkm` is reserved in `createClientRecord`. `addClientMember` and `rotateSyncToken` refuse the internal client.

The JKM sync token is not rotated from `/dashboard/clients`. A Settings page will own it (step 2 or 3).

Leak test for staging: `supabase/tests/002_internal_client_leak_test.sql`.

**Deploy order:** run migration 002 before deploying this code. The app now selects and filters on `clients.internal`, so without the column the dashboard and portal fail closed (errors, no data).

## Routes (step 2)

All under `app/dashboard/layout.tsx` (header "JKM HQ", nav, client switcher). Every page and the layout call `requireDashboardUser()` first (`tests/dashboard-shell.test.ts`).

| Route | Content |
|---|---|
| `/dashboard` | Today (placeholders until step 8). `?client=<slug>` redirects to the preview for a listed slug, otherwise to `/dashboard`. |
| `/dashboard/clients` | Client management (members, sync tokens) |
| `/dashboard/clients/[slug]` | Portal preview. Only non-internal, active clients; `jkm` and unknown slugs are a 404. |
| `/dashboard/pipeline`, `/tasks`, `/checklist`, `/settings` | Coming soon |
| `/dashboard/archive` | The old Tally leads view, unchanged |

The full design and build order are in `reports/jkm-hq-design.md` (local, not tracked).
