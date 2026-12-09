// JKM HQ step 3: the Outreach section reads JKM's own numbers (the internal
// client) with the admin check first, and the sync token status loader does too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getInternalSyncStatus, getOutreachStats, syncFreshness, SYNC_STALE_HOURS, type HqDeps } from "../lib/hq-data.ts";

const JKM = "c0000000-0000-4000-8000-00000000004b";
const NOW = new Date("2026-12-09T12:00:00Z");

interface Query {
  table: string;
  columns: string;
  filters: [string, unknown][];
}
type Result = { data: unknown; error: unknown };

/** A read-only stand-in for the service-role client that records every query. */
function fakeDb(handler: (q: Query) => Result) {
  const queries: Query[] = [];
  const db = {
    from(table: string) {
      const q: Query = { table, columns: "", filters: [] };
      queries.push(q);
      const builder: Record<string, unknown> = {
        select: (columns: string) => ((q.columns = columns), builder),
        eq: (col: string, value: unknown) => (q.filters.push([col, value]), builder),
        gte: (col: string, value: unknown) => (q.filters.push([`${col}>=`, value]), builder),
        lte: (col: string, value: unknown) => (q.filters.push([`${col}<=`, value]), builder),
        order: () => builder,
        limit: () => builder,
        maybeSingle: async () => handler(q),
        then: (resolve: (v: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve().then(() => handler(q)).then(resolve, reject),
      };
      return builder;
    },
  };
  return { db, queries };
}

const internalRow = (q: Query): Result | null =>
  q.table === "clients" ? { data: { id: JKM, internal: true }, error: null } : null;

function deps(fake: ReturnType<typeof fakeDb>, extra: Partial<HqDeps> = {}) {
  let dbCalls = 0;
  const d: HqDeps = {
    requireAdmin: async () => ({ id: "admin" }),
    db: () => (dbCalls++, fake.db as unknown as ReturnType<HqDeps["db"]>),
    now: () => NOW,
    ...extra,
  };
  return { d, dbCalls: () => dbCalls };
}

const denied = async () => {
  throw Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login?error=forbidden;307;" });
};

// ---------------------------------------------------------------------------
// Outreach
// ---------------------------------------------------------------------------
test("outreach: a non-admin is refused before the service-role client is created", async () => {
  const fake = fakeDb(() => {
    throw new Error("must not query");
  });
  const { d, dbCalls } = deps(fake, { requireAdmin: denied });
  await assert.rejects(getOutreachStats(30, d), { message: "NEXT_REDIRECT" });
  assert.equal(dbCalls(), 0);
  assert.deepEqual(fake.queries, []);
});

test("outreach: reads campaign stats for the internal jkm client's id only", async () => {
  const fake = fakeDb(
    (q) =>
      internalRow(q) ??
      (q.columns === "synced_at"
        ? { data: { synced_at: "2026-12-09T06:00:00Z" }, error: null }
        : {
            data: [
              { day: "2026-12-08", sent: 40, replies: 4, positive_replies: 2, meetings_booked: 1, bounces: 2, opt_outs: 0 },
              { day: "2026-12-09", sent: 10, replies: 1, positive_replies: 1, meetings_booked: 0, bounces: 0, opt_outs: 0 },
            ],
            error: null,
          }),
  );
  const stats = await getOutreachStats(7, deps(fake).d);
  assert.ok(stats);
  assert.equal(stats.totals.positiveReplies, 3);
  assert.equal(stats.totals.sent, 50);
  assert.equal(stats.totals.meetingsBooked, 1);
  assert.equal(stats.totals.bounceRate, 2 / 50);
  assert.equal(stats.days.length, 7);
  assert.equal(stats.lastSyncedAt, "2026-12-09T06:00:00Z");

  assert.deepEqual(fake.queries[0], { table: "clients", columns: "id, internal", filters: [["slug", "jkm"], ["internal", true]] });
  const statsQueries = fake.queries.filter((q) => q.table === "campaign_stats_daily");
  assert.equal(statsQueries.length, 2);
  for (const q of statsQueries) assert.deepEqual(q.filters[0], ["client_id", JKM]);
  assert.deepEqual(new Set(fake.queries.map((q) => q.table)), new Set(["clients", "campaign_stats_daily"]));
});

test("outreach: no internal client (or one not marked internal) means null and no stats read", async () => {
  for (const data of [null, { id: JKM, internal: false }, { id: JKM }, { id: "not-a-uuid", internal: true }]) {
    const fake = fakeDb((q) => (q.table === "clients" ? { data, error: null } : { data: [], error: null }));
    assert.equal(await getOutreachStats(30, deps(fake).d), null, JSON.stringify(data));
    assert.ok(!fake.queries.some((q) => q.table === "campaign_stats_daily"), JSON.stringify(data));
  }
});

test("outreach: a failed internal client lookup throws instead of showing empty numbers", async () => {
  const fake = fakeDb(() => ({ data: null, error: { message: "boom" } }));
  await assert.rejects(getOutreachStats(30, deps(fake).d), /internal client lookup failed/);
});

test("outreach: by default it is gated by requireDashboardUser and uses the service-role client", () => {
  const source = readFileSync(new URL("../lib/hq-data.ts", import.meta.url), "utf8");
  assert.match(source, /const HQ: HqDeps = \{ requireAdmin: requireDashboardUser, db: getSupabaseAdmin \};/);
  assert.match(source, /export async function getOutreachStats\(range: PortalRange, deps: HqDeps = HQ\): Promise<PortalStats \| null> \{\n  await deps\.requireAdmin\(\);\n  const db = deps\.db\(\);/);
  assert.match(source, /export async function getInternalSyncStatus\(deps: HqDeps = HQ\): Promise<InternalSyncStatus \| null> \{\n  await deps\.requireAdmin\(\);\n  const db = deps\.db\(\);/);
});

test("outreach: the Today page loads it through getOutreachStats with the parsed range", () => {
  const source = readFileSync(new URL("../app/dashboard/page.tsx", import.meta.url), "utf8");
  assert.match(source, /const range = parseRange\(searchParams\.range\);\n  const \[outreach, billing, fx, tasks, checklist, pipeline, needs\] = await Promise\.all\(\[\n    getOutreachStats\(range\),/);
  // "Needs you" is the first section, and no placeholders are left.
  assert.ok(source.indexOf("<NeedsYouSection") > 0 && source.indexOf("<NeedsYouSection") < source.indexOf("<OutreachSection"));
  assert.doesNotMatch(source, /Placeholder|Coming in step/);
  assert.match(source, /export const metadata: Metadata = \{\n  title: "Today",/);
});

// ---------------------------------------------------------------------------
// Sync freshness
// ---------------------------------------------------------------------------
test("freshness: never, fresh up to 26 hours, stale after", () => {
  assert.equal(SYNC_STALE_HOURS, 26);
  const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
  assert.equal(syncFreshness(null, NOW), "never");
  assert.equal(syncFreshness(hoursAgo(1), NOW), "fresh");
  assert.equal(syncFreshness(hoursAgo(26), NOW), "fresh");
  assert.equal(syncFreshness(hoursAgo(26.02), NOW), "stale");
  assert.equal(syncFreshness(hoursAgo(24 * 9), NOW), "stale");
  assert.equal(syncFreshness("not a date", NOW), "stale");
});

// ---------------------------------------------------------------------------
// Sync token status (Settings)
// ---------------------------------------------------------------------------
test("token status: a non-admin is refused before the service-role client is created", async () => {
  const fake = fakeDb(() => {
    throw new Error("must not query");
  });
  const { d, dbCalls } = deps(fake, { requireAdmin: denied });
  await assert.rejects(getInternalSyncStatus(d), { message: "NEXT_REDIRECT" });
  assert.equal(dbCalls(), 0);
});

test("token status: reads only the jkm token row, never the hash", async () => {
  const fake = fakeDb((q) => internalRow(q) ?? { data: { created_at: "2026-12-01T10:00:00Z", last_used_at: "2026-12-09T06:00:00Z" }, error: null });
  assert.deepEqual(await getInternalSyncStatus(deps(fake).d), {
    hasToken: true,
    tokenCreatedAt: "2026-12-01T10:00:00Z",
    lastUsedAt: "2026-12-09T06:00:00Z",
  });
  const tokenQuery = fake.queries.find((q) => q.table === "client_sync_tokens");
  assert.deepEqual(tokenQuery, { table: "client_sync_tokens", columns: "created_at, last_used_at", filters: [["client_id", JKM]] });
});

test("token status: no token row yet", async () => {
  const fake = fakeDb((q) => internalRow(q) ?? { data: null, error: null });
  assert.deepEqual(await getInternalSyncStatus(deps(fake).d), { hasToken: false, tokenCreatedAt: null, lastUsedAt: null });
});

// ---------------------------------------------------------------------------
// Nav (browser check fix)
// ---------------------------------------------------------------------------
test("nav: scrolls horizontally only, never vertically, with the scrollbar hidden", () => {
  const source = readFileSync(new URL("../app/dashboard/nav.tsx", import.meta.url), "utf8");
  const navClass = /<nav[\s\S]*?className="([^"]+)"/.exec(source)?.[1] ?? "";
  const classes = navClass.split(/\s+/);
  assert.ok(classes.includes("overflow-x-auto"), navClass);
  assert.ok(classes.includes("overflow-y-hidden"), navClass);
  for (const bad of ["overflow-auto", "overflow-scroll", "overflow-y-auto", "overflow-y-scroll"]) {
    assert.ok(!classes.includes(bad), `nav has ${bad}`);
  }
  assert.ok(classes.includes("[scrollbar-width:none]"), navClass);
  assert.ok(classes.includes("[&::-webkit-scrollbar]:hidden"), navClass);
});
