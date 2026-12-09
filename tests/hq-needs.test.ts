// JKM HQ step 8: "Needs you". Calls this week (merged and deduplicated),
// Ljubljana week boundaries, overdue setup fees, and that the inbox snapshot
// and meetings are only ever read for JKM's internal client.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getNeedsYou, type HqDeps } from "../lib/hq-data.ts";
import { hqToday } from "../lib/hq-format.ts";
import { hqWeek, mergeCalls, overdueSetupFees, shortAge, splitCalls, type WeekMeeting, type WeekProspectCall } from "../lib/hq-needs.ts";
import type { BillingAccount } from "../lib/hq-money.ts";

const JKM = "c0000000-0000-4000-8000-00000000004b";

// ---------------------------------------------------------------------------
// Week boundaries (Monday 00:00 to Monday 00:00, Ljubljana)
// ---------------------------------------------------------------------------
test("week: Sunday 23:30 in Ljubljana is still this week; Monday 00:30 starts the next", () => {
  // Sunday 13 Dec 2026, 23:30 CET = 22:30 UTC.
  const sunday = hqWeek(new Date("2026-12-13T22:30:00Z"));
  assert.deepEqual(sunday, { monday: "2026-12-07", nextMonday: "2026-12-14", start: "2026-12-06T23:00:00.000Z", end: "2026-12-13T23:00:00.000Z" });
  // Monday 14 Dec 2026, 00:30 CET = Sunday 23:30 UTC: already the next week.
  const monday = hqWeek(new Date("2026-12-13T23:30:00Z"));
  assert.equal(monday.monday, "2026-12-14");
  assert.equal(monday.start, "2026-12-13T23:00:00.000Z");
});

test("week: across the spring-forward and fall-back weekends", () => {
  // Week of Mon 23 Mar 2026 (CET) to Mon 30 Mar 2026 (CEST): 167 hours.
  const spring = hqWeek(new Date("2026-03-26T12:00:00Z"));
  assert.equal(spring.start, "2026-03-22T23:00:00.000Z");
  assert.equal(spring.end, "2026-03-29T22:00:00.000Z");
  // Week of Mon 19 Oct 2026 (CEST) to Mon 26 Oct 2026 (CET): 169 hours.
  const autumn = hqWeek(new Date("2026-10-21T12:00:00Z"));
  assert.equal(autumn.start, "2026-10-18T22:00:00.000Z");
  assert.equal(autumn.end, "2026-10-25T23:00:00.000Z");
});

// ---------------------------------------------------------------------------
// Calls: merge and dedupe
// ---------------------------------------------------------------------------
const WEEK = hqWeek(new Date("2026-12-09T10:00:00Z")); // Wed 9 Dec; week 7–13 Dec
const meeting = (id: string, meetingAt: string, over: Partial<WeekMeeting> = {}): WeekMeeting => ({ id, company: `${id} Co`, contactName: `${id} person`, meetingAt, status: "booked", ...over });
const call = (id: string, callAt: string, meetingId: string | null = null, over: Partial<WeekProspectCall> = {}): WeekProspectCall => ({
  id,
  company: `${id} Ltd`,
  contactName: `${id} contact`,
  callAt,
  meetingId,
  ...over,
});

test("calls: a prospect linking a synced meeting is one entry, with the synced time and the prospect's names", () => {
  const calls = mergeCalls(
    [meeting("m1", "2026-12-09T13:30:00Z")],
    [call("p1", "2026-12-09T12:00:00Z", "m1", { company: "Acme IT (edited)", contactName: "Jane" })],
    WEEK,
  );
  assert.deepEqual(calls, [
    { key: "m1", at: "2026-12-09T13:30:00Z", day: "2026-12-09", company: "Acme IT (edited)", contactName: "Jane", meetingId: "m1", prospectId: "p1" },
  ]);
});

test("calls: unlinked meetings and prospect-only calls each appear once, sorted by time", () => {
  const calls = mergeCalls(
    [meeting("m1", "2026-12-10T09:00:00Z"), meeting("m2", "2026-12-09T08:00:00Z")],
    [call("p1", "2026-12-09T15:00:00Z"), call("p2", "2026-12-11T10:00:00Z", "m1")],
    WEEK,
  );
  assert.deepEqual(calls.map((c) => [c.key, c.prospectId]), [
    ["m2", null],
    ["p1", "p1"],
    ["m1", "p2"],
  ]);
});

test("calls: a cancelled or no-show meeting disappears, and takes its linked prospect call with it", () => {
  const calls = mergeCalls(
    [meeting("m1", "2026-12-09T13:30:00Z", { status: "cancelled" }), meeting("m2", "2026-12-09T14:30:00Z", { status: "no_show" })],
    [call("p1", "2026-12-09T13:30:00Z", "m1")],
    WEEK,
  );
  assert.deepEqual(calls, []);
});

test("calls: outside this Ljubljana week is left out, at both edges", () => {
  const calls = mergeCalls(
    [
      meeting("before", "2026-12-06T22:59:00Z"), // Sun 6 Dec 23:59 Ljubljana: last week
      meeting("first", "2026-12-06T23:00:00Z"), // Mon 7 Dec 00:00 Ljubljana
      meeting("last", "2026-12-13T22:30:00Z"), // Sun 13 Dec 23:30 Ljubljana
      meeting("after", "2026-12-13T23:30:00Z"), // Mon 14 Dec 00:30 Ljubljana: next week
    ],
    [call("p-after", "2026-12-13T23:00:00Z")],
    WEEK,
  );
  assert.deepEqual(calls.map((c) => [c.key, c.day]), [
    ["first", "2026-12-07"],
    ["last", "2026-12-13"],
  ]);
});

test("calls: today and later this week use the Ljubljana date (23:30 UTC is tomorrow)", () => {
  const today = hqToday(new Date("2026-12-09T10:00:00Z"));
  const calls = mergeCalls(
    [meeting("past", "2026-12-08T10:00:00Z"), meeting("today", "2026-12-09T22:59:00Z"), meeting("tomorrow", "2026-12-09T23:30:00Z")],
    [],
    WEEK,
  );
  const split = splitCalls(calls, today);
  assert.deepEqual(split.today.map((c) => c.key), ["today"]);
  assert.deepEqual(split.later.map((c) => [c.key, c.day]), [["tomorrow", "2026-12-10"]]);
});

// ---------------------------------------------------------------------------
// Overdue setup fees
// ---------------------------------------------------------------------------
const account = (over: Partial<BillingAccount>): BillingAccount => ({
  monthlyFee: "1000",
  currency: "GBP",
  setupFee: "500",
  setupFeeDueOn: null,
  setupFeePaidOn: null,
  status: "active",
  endsOn: null,
  ...over,
});

test("overdue setup fees: unpaid and due before today only, oldest first", () => {
  const rows = [
    { client: { id: "a", name: "Due yesterday" }, account: account({ setupFeeDueOn: "2026-12-08" }) },
    { client: { id: "b", name: "Due today" }, account: account({ setupFeeDueOn: "2026-12-09" }) },
    { client: { id: "c", name: "Paid" }, account: account({ setupFeeDueOn: "2026-11-01", setupFeePaidOn: "2026-11-02" }) },
    { client: { id: "d", name: "No fee" }, account: account({ setupFee: "0", setupFeeDueOn: "2026-11-01" }) },
    { client: { id: "e", name: "No due date" }, account: account({}) },
    { client: { id: "f", name: "No billing" }, account: null },
    { client: { id: "g", name: "Long overdue" }, account: account({ setupFee: "1250.50", currency: "USD", setupFeeDueOn: "2026-10-15", status: "ended" }) },
  ];
  assert.deepEqual(overdueSetupFees(rows, "2026-12-09"), [
    { clientId: "g", clientName: "Long overdue", cents: 125050, currency: "USD", dueOn: "2026-10-15" },
    { clientId: "a", clientName: "Due yesterday", cents: 50000, currency: "GBP", dueOn: "2026-12-08" },
  ]);
});

test("short ages", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  assert.equal(shortAge("2026-12-09T11:15:00Z", now), "45m");
  assert.equal(shortAge("2026-12-09T07:00:00Z", now), "5h");
  assert.equal(shortAge("2026-12-07T10:00:00Z", now), "2d");
  assert.equal(shortAge("2026-12-09T12:05:00Z", now), "0m");
});

// ---------------------------------------------------------------------------
// The loader: admin first; snapshot and meetings only for the internal client
// ---------------------------------------------------------------------------
interface Query {
  table: string;
  columns: string;
  filters: [string, string, unknown][];
}
type Result = { data: unknown; error: unknown };

function fakeDb(handler: (q: Query) => Result) {
  const queries: Query[] = [];
  const db = {
    from(table: string) {
      const q: Query = { table, columns: "", filters: [] };
      queries.push(q);
      const builder: Record<string, unknown> = {
        select: (columns: string) => ((q.columns = columns), builder),
        eq: (col: string, value: unknown) => (q.filters.push(["eq", col, value]), builder),
        gte: (col: string, value: unknown) => (q.filters.push(["gte", col, value]), builder),
        lt: (col: string, value: unknown) => (q.filters.push(["lt", col, value]), builder),
        maybeSingle: async () => handler(q),
        then: (resolve: (v: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve().then(() => handler(q)).then(resolve, reject),
      };
      return builder;
    },
  };
  return { db, queries };
}

function deps(fake: ReturnType<typeof fakeDb>, extra: Partial<HqDeps> = {}) {
  let dbCalls = 0;
  const d: HqDeps = {
    requireAdmin: async () => ({ id: "admin" }),
    db: () => (dbCalls++, fake.db as unknown as ReturnType<HqDeps["db"]>),
    now: () => new Date("2026-12-09T10:00:00Z"),
    ...extra,
  };
  return { d, dbCalls: () => dbCalls };
}

test("loader: the admin check runs before any database use", async () => {
  const fake = fakeDb(() => {
    throw new Error("must not query");
  });
  const { d, dbCalls } = deps(fake, {
    requireAdmin: async () => {
      throw Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login?error=forbidden;307;" });
    },
  });
  await assert.rejects(getNeedsYou(d), { message: "NEXT_REDIRECT" });
  assert.equal(dbCalls(), 0);
});

test("loader: the snapshot and every meetings query are filtered by the internal client's id", async () => {
  const fake = fakeDb((q) => {
    if (q.table === "clients") return { data: { id: JKM, internal: true }, error: null };
    if (q.table === "hq_inbox_snapshot") return { data: { waiting: 4, oldest_waiting_at: "2026-12-07T08:00:00Z", synced_at: "2026-12-09T06:00:00Z" }, error: null };
    if (q.table === "client_meetings") return { data: [{ id: "m1", company: "Beta", contact_name: "Bob", meeting_at: "2026-12-09T13:30:00Z", status: "booked" }], error: null };
    return { data: [{ id: "p1", company: "Beta Ltd", contact_name: "Bob B", call_at: "2026-12-09T13:00:00Z", meeting_id: "m1" }], error: null };
  });
  const data = await getNeedsYou(deps(fake).d);

  assert.deepEqual(fake.queries.find((q) => q.table === "clients")?.filters, [
    ["eq", "slug", "jkm"],
    ["eq", "internal", true],
  ]);
  for (const table of ["hq_inbox_snapshot", "client_meetings"]) {
    const qs = fake.queries.filter((q) => q.table === table);
    assert.equal(qs.length, 1, table);
    assert.deepEqual(qs[0].filters[0], ["eq", "client_id", JKM], `${table} is scoped to the internal client`);
  }
  const week = hqWeek(new Date("2026-12-09T10:00:00Z"));
  assert.deepEqual(fake.queries.find((q) => q.table === "client_meetings")?.filters.slice(1), [
    ["gte", "meeting_at", week.start],
    ["lt", "meeting_at", week.end],
  ]);
  assert.deepEqual(fake.queries.find((q) => q.table === "hq_prospects")?.filters, [
    ["gte", "call_at", week.start],
    ["lt", "call_at", week.end],
  ]);

  assert.deepEqual(data.inbox, { waiting: 4, oldestWaitingAt: "2026-12-07T08:00:00Z", syncedAt: "2026-12-09T06:00:00Z" });
  assert.equal(data.today, "2026-12-09");
  assert.deepEqual(data.calls.map((c) => [c.key, c.company, c.at]), [["m1", "Beta Ltd", "2026-12-09T13:30:00Z"]]);
});

test("loader: without an internal client there is no snapshot and no meetings query at all", async () => {
  const fake = fakeDb((q) => (q.table === "clients" ? { data: null, error: null } : { data: [], error: null }));
  const data = await getNeedsYou(deps(fake).d);
  assert.equal(data.inbox, null);
  assert.deepEqual(data.calls, []);
  assert.ok(!fake.queries.some((q) => q.table === "hq_inbox_snapshot" || q.table === "client_meetings"));
});

test("loader: no snapshot synced yet gives a null inbox", async () => {
  const fake = fakeDb((q) => {
    if (q.table === "clients") return { data: { id: JKM, internal: true }, error: null };
    if (q.table === "hq_inbox_snapshot") return { data: null, error: null };
    return { data: [], error: null };
  });
  assert.equal((await getNeedsYou(deps(fake).d)).inbox, null);
});
