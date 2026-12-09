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

The JKM sync token is not rotated from `/dashboard/clients`; it is created and rotated on `/dashboard/settings` (`rotateInternalSyncToken`, which works only for the internal client).

Leak test for staging: `supabase/tests/002_internal_client_leak_test.sql`.

**Deploy order:** run migration 002 before deploying this code. The app now selects and filters on `clients.internal`, so without the column the dashboard and portal fail closed (errors, no data).

## HQ tables (step 4)

`supabase/migrations/003_jkm_hq_tables.sql` (after 001 and 002): `hq_fx_rates` (EUR = 1 seeded), `hq_client_accounts`, `hq_prospects`, `hq_tasks`, `hq_checklist` (8 items seeded; a re-run keeps your progress), `hq_inbox_snapshot`, and enums `hq_currency`, `hq_account_status`, `hq_stage`.

- **service_role only.** No grants to `anon` or `authenticated` (admins included) on any `hq_*` table or type. RLS is on with no policies; a re-run drops any policy added by hand. The app reads these tables only with the service-role client after `requireDashboardUser()`.
- **Triggers:** `hq_client_accounts` refuses the internal client; `hq_inbox_snapshot` accepts only the internal client; a prospect's `meeting_id` must be a JKM (internal) meeting and its `client_id` a paying client; `stage_changed_at` is stamped on stage changes; a client with an account can't become internal, and the internal client can't stop being internal while it has an inbox snapshot.
- **Money** is `numeric(10,2)` and never negative; the EUR rate is fixed at 1.
- **Portal isolation:** `tests/portal-isolation.test.ts` fails if any portal file, or anything it imports, mentions `hq_` or is a `lib/hq-*` module.

Leak test for staging: `supabase/tests/003_hq_tables_leak_test.sql`. **Run order on staging and production:** 001 (if not yet), 002, 003, then the three leak tests on staging.

## Billing and money (step 5)

- **Billing** per client on `/dashboard/clients` (open a client → Billing). Writes `hq_client_accounts` through `saveClientAccount` (`lib/hq-actions.ts`): admin check first, zod validation, and JKM's internal client is refused before anything is written. An empty minimum term end defaults to start + 3 months.
- **Exchange rates** on `/dashboard/settings`: EUR per USD and EUR per GBP (`saveFxRates`); EUR is fixed at 1. Amber after 35 days.
- **Money maths** in `lib/hq-money.ts` (pure, unit-tested): integer cents, rates as integer millionths, BigInt multiply and one half-up rounding per currency total. A missing rate gives "rate missing", never 0.
  - **MRR**: monthly fees of `active` and `notice` accounts.
  - **Setup fees this month**: paid (by paid date) and due (unpaid, by due date) in the current Ljubljana month.
  - **Expected next month**: monthly fees of `onboarding`, `active` and `notice` accounts whose `ends_on` is empty or after the 1st of next month (an account ending exactly on the 1st is not counted), plus unpaid setup fees due next month on accounts that haven't ended. No proration; prospects are never counted.
- **Today page**: Clients (active clients = `active` + `notice`; minimum term end amber within 30 days) and Money (MRR ≈ €, setup fees paid / due, expected next month, rates updated).

## Dates and times in HQ (step 6)

Everything under `/dashboard` except the client portal preview (`/dashboard/clients/[slug]`, which must look exactly like the client's portal) formats dates through `lib/hq-format.ts`, in **Europe/Ljubljana**:

| Helper | Example |
|---|---|
| `formatHqDate(v)` | 9 Dec 2026 |
| `formatHqDate(v, "short")` | 09.12.2026 |
| `formatHqTime(v)` | 14:30 (24-hour, never AM/PM) |
| `formatHqDateTime(v)` | 9 Dec 2026, 14:30 |

`v` can be a `Date`, an ISO timestamp (shown in Ljubljana time) or a `date` column value `YYYY-MM-DD` (shown as is). The strings are built by hand with a fixed month list, so they don't depend on ICU data or the browser.

HQ date **inputs** are text fields (`dd.mm.yyyy`), not the browser's date picker, which follows the browser's locale and can be month first. The server accepts `9.12.2026`, `09.12.2026` or `2026-12-09` (`parseHqDate`) and refuses anything else, including month-first input. `tests/hq-format.test.ts` fails if any HQ file uses `en-US`, `hour12: true`, `h:mm a`, `toLocale*String`, a native date input, or its own `Intl.DateTimeFormat`.

## Tasks and checklist (step 6)

- **Tasks** (`/dashboard/tasks`): title (1–200), optional due date, optional link to one paying client **or** one prospect (JKM's internal client is refused). Open tasks are listed overdue (red), today, upcoming by date, then undated; done tasks from the last 30 days follow, muted. Done / Undo, Edit (title and due date), Delete (with confirm).
- **Checklist** (`/dashboard/checklist`): the 8 seeded rows in sort order; each has "Done on" (empty = open) and a note (up to 500 characters). Rows are never created or deleted from the app.
- **Today**: Tasks (primary: overdue; the next 7 open tasks) and Checklist (primary: N / 8 done; the open items; one line "Business setup complete" when all are done).
- "Today" and "overdue" use the Ljubljana date (`hqToday`).

## Pipeline (step 7)

`/dashboard/pipeline` (`hq_prospects`; operations `saveProspect`, `setProspectStage`, `addProspectFromMeeting`, `deleteProspect` in `lib/hq-actions.ts`, pure helpers in `lib/hq-pipeline.ts`):

- **Add / edit**: company (required), contact, email (optional, validated, lower-cased), source, stage, call date + time, next action and date, monthly and setup value, currency (default USD), notes; lost reason required only for `lost` (cleared otherwise). A `won` prospect can link to a paying client (never JKM's internal client); the form points to Clients to create one first.
- **Call times** are typed as `dd.mm.yyyy` + `HH:MM` (24-hour) in **Ljubljana time** and stored as a UTC timestamp (`ljubljanaToUtc`). On the spring-forward night a time like 02:30 doesn't exist and is refused; on the fall-back night 02:30 happens twice and the first (summer-time) one is used.
- **Order**: replied, call booked, call held, proposal sent (each by next action date, then call time), then Won and Lost from the last 90 days, collapsed.
- **Quick stage change** per row; moving to won asks for the client (optional), moving to lost asks for a reason.
- **Synced JKM calls not in pipeline**: JKM's own `client_meetings` (internal client only, always filtered by its id) from the last 30 days plus upcoming, that no prospect links to (old won/lost prospects included). "Add to pipeline" creates a `call_booked` prospect from the meeting's own company, contact and time and links `meeting_id`; a paying client's meeting is refused by the app before the database trigger would.
- **"Mark call held?"**: shown when the linked meeting's synced status is `held` but the prospect is still `call_booked`. One click; never automatic.
- **Delete** (with confirm): tasks linked to the prospect stay (`prospect_id` set null by the database).
- **Today → Pipeline**: open pipeline per month ≈ € (monthly values of replied … proposal sent, converted with the FX rates; "rate missing" if needed), counts per stage, and the next 5 actions by date (overdue red).
- **Tasks**: the prospect picker lists open prospects only.

## Needs you and the inbox sync (step 8)

**Replies waiting** come from JKM's own Sellbird through the existing sync. For `--client jkm` only, `scripts/sync_sellbird.py` adds `"inbox": {"waiting": <int>, "oldest_waiting_at": <iso or null>}`: a count and one timestamp, never text or addresses. The definition, from Sellbird's schema (`models/conversation.py`, `agents/handler.py`, `agents/sender.py`):

- a conversation's `thread_json` is a list of messages; `sender` `"prospect"` is them, anything else is us;
- **waiting** = the last message is theirs. Sellbird appends an answer to the thread only once it is sent, so a reply whose draft is still pending approval in the outbox **counts as waiting**;
- a sent outbox reply (`kind = 'reply'`, `status = 'sent'`) for the conversation after their last message counts as answered (in case the thread append failed);
- `status = 'closed'` (opt-outs, "not interested", closed by hand) and inbound form leads (`intent = 'new_lead'`) don't count;
- `oldest_waiting_at` = the earliest unanswered message of the longest-waiting conversation.

`/api/sync/sellbird` accepts `inbox` **only when the token's client is internal** (read from `clients.internal` for the token's client, never from the body): it is validated (a 400 if bad) and upserted into `hq_inbox_snapshot` with `synced_at = now`. For any other client the field is ignored completely: no validation, no write, no error.

**Today → Needs you** (first section):

1. **Replies waiting** (primary), "oldest 2d", "synced 5h ago" (amber after 26 hours or if never synced).
2. **Calls today**, then **later this week** (Monday 00:00 to Monday 00:00, Ljubljana): JKM's synced meetings (internal client only) plus pipeline calls (`hq_prospects.call_at`), merged into one entry when a prospect links that meeting (synced time, the prospect's names). Cancelled and no-show meetings are left out, with their linked prospect call.
3. **Tasks due** today or overdue (overdue red).
4. **Overdue setup fees**: unpaid, due before today, with client and amount in its own currency.

When none of these has anything: one line, "Nothing needs you right now." (with the sync note, amber if stale).

## Routes (step 2)

All under `app/dashboard/layout.tsx` (header "JKM HQ", nav, client switcher). Every page and the layout call `requireDashboardUser()` first (`tests/dashboard-shell.test.ts`).

| Route | Content |
|---|---|
| `/dashboard` | Today: Needs you, Outreach (`?range=7` or `30`), Pipeline, Clients, Money, Tasks, Checklist. `?client=<slug>` redirects to the preview for a listed slug, otherwise to `/dashboard`. |
| `/dashboard/clients` | Client management (members, sync tokens, billing) |
| `/dashboard/clients/[slug]` | Portal preview. Only non-internal, active clients; `jkm` and unknown slugs are a 404. |
| `/dashboard/settings` | JKM sync token (status, create/rotate, shown once) and exchange rates. |
| `/dashboard/tasks` | To-do list |
| `/dashboard/checklist` | Business setup checklist |
| `/dashboard/pipeline` | Sales pipeline |
| `/dashboard/archive` | The old Tally leads view, unchanged |

## Syncing JKM's own Sellbird (step 3)

The Outreach section on `/dashboard` shows JKM's numbers from the existing sync (`scripts/sync_sellbird.py`, Python 3.11+, standard library only). Only counts, dates, company and contact names and meeting status are sent. It warns in amber when the last sync is more than 26 hours old, so run it at least daily.

Commands below are for PowerShell on the machine that runs JKM's Sellbird, from the root of this repo. Replace `C:\sellbird\data\sellbird.db` with the real path of JKM's Sellbird database, and `https://jkmgrowth.com` with the production origin (`SITE_URL`) **exactly**, with no `www` if the site redirects away from it: the script refuses redirects, so a redirecting URL fails.

**1. Tag the Sellbird database as JKM's** (once). The script refuses to send a database that isn't tagged with the same slug as `--client`:

```powershell
@'
import sqlite3
c = sqlite3.connect(r"C:\sellbird\data\sellbird.db")
c.execute("INSERT INTO settings (key, value, updated_at) VALUES ('jkm_client_slug', 'jkm', CURRENT_TIMESTAMP) "
          "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP")
c.commit()
print(c.execute("SELECT value FROM settings WHERE key = 'jkm_client_slug'").fetchone())
'@ | python -
```

It should print `('jkm',)`. (The same SQL is printed by the script if the tag is missing.)

**2. Create the token** on `/dashboard/settings` → JKM sync token → Create sync token. Copy it from the amber box; it is shown once.

**3. Set the token and the endpoint** for this PowerShell session:

```powershell
$env:JKM_SYNC_TOKEN_JKM = "<paste the token>"
$env:JKM_SYNC_URL = "https://jkmgrowth.com/api/sync/sellbird"
```

To keep them for future sessions (stored in your Windows user environment, readable by programs running as you): `setx JKM_SYNC_TOKEN_JKM "<token>"` and `setx JKM_SYNC_URL "https://jkmgrowth.com/api/sync/sellbird"`, then open a new terminal.

**4. Dry run** (reads the database read-only, prints the payload, sends nothing; needs no token or URL):

```powershell
python scripts\sync_sellbird.py --db C:\sellbird\data\sellbird.db --client jkm --dry-run
```

Check the summary at the end looks like JKM's numbers and that no email address or message text appears in the payload.

**5. Real run:**

```powershell
python scripts\sync_sellbird.py --db C:\sellbird\data\sellbird.db --client jkm
```

It prints `Synced jkm: N days, M meetings.` Then `/dashboard` shows the numbers with "Last synced just now", and Settings shows the token as last used just now.

If it answers 401, the token is wrong or was rotated: create a new one in Settings and repeat step 3. If it answers 404 on a preview URL, that is expected: previews never reach the database.

The full design and build order are in `reports/jkm-hq-design.md` (local, not tracked).
