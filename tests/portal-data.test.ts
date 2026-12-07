import { test } from "node:test";
import assert from "node:assert/strict";
import type { PortalSessionClient } from "../lib/portal-auth.ts";
import {
  count,
  fillDays,
  formatPercent,
  loadPortalMeetings,
  loadPortalStats,
  niceMax,
  orderMeetings,
  parseRange,
  rate,
  relativeTime,
  summarise,
  utcDays,
  type DailyStat,
  type MeetingRow,
  type StatsRow,
} from "../lib/portal-data.ts";

const NOW = new Date("2026-12-07T15:00:00Z");
const CLIENT = "ca000000-0000-4000-8000-0000000000ca";

// ---------------------------------------------------------------------------
// Range and days
// ---------------------------------------------------------------------------
test("range accepts only 7 and 30, defaulting to 30", () => {
  assert.equal(parseRange("7"), 7);
  assert.equal(parseRange("30"), 30);
  assert.equal(parseRange(7), 7);
  for (const bad of [undefined, null, "", "14", "07", "7 ", "30d", "-7", "7.0", ["7"], ["7", "30"], {}, 90, NaN]) {
    assert.equal(parseRange(bad), 30, JSON.stringify(bad));
  }
});

test("utcDays returns N UTC calendar days ending today, oldest first", () => {
  assert.deepEqual(utcDays(7, NOW), ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]);
  const month = utcDays(30, NOW);
  assert.equal(month.length, 30);
  assert.equal(month[0], "2026-11-08");
  assert.equal(month[29], "2026-12-07");
});

test("utcDays uses the UTC date, not the server's local date", () => {
  // 23:30 in New York on 6 Dec is already 7 Dec in UTC.
  assert.equal(utcDays(7, new Date("2026-12-06T23:30:00-05:00")).at(-1), "2026-12-07");
  assert.equal(utcDays(7, new Date("2026-12-07T00:00:00Z")).at(-1), "2026-12-07");
  assert.equal(utcDays(7, new Date("2026-12-07T23:59:59.999Z")).at(-1), "2026-12-07");
});

test("utcDays crosses month, year and leap-day boundaries", () => {
  assert.deepEqual(utcDays(7, new Date("2027-01-02T12:00:00Z")), ["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.deepEqual(utcDays(7, new Date("2028-03-02T12:00:00Z")).slice(3, 5), ["2028-02-28", "2028-02-29"]);
});

// ---------------------------------------------------------------------------
// Zero-filling and maths
// ---------------------------------------------------------------------------
const row = (day: string, values: Partial<Omit<StatsRow, "day">> = {}): StatsRow => ({
  day,
  sent: 0,
  replies: 0,
  positive_replies: 0,
  meetings_booked: 0,
  bounces: 0,
  opt_outs: 0,
  ...values,
});

test("fillDays fills missing days with zeros, in day order", () => {
  const days = utcDays(7, NOW);
  const filled = fillDays([row("2026-12-03", { sent: 27, replies: 2 }), row("2026-12-07", { sent: 25 })], days);
  assert.deepEqual(filled.map((d) => d.day), days);
  assert.deepEqual(filled.map((d) => d.sent), [0, 0, 27, 0, 0, 0, 25]);
  assert.deepEqual(filled[0], { day: "2026-12-01", sent: 0, delivered: 0, replies: 0, positiveReplies: 0, meetingsBooked: 0, bounces: 0, optOuts: 0 });
});

test("fillDays with no rows gives a full range of zeros", () => {
  const filled = fillDays([], utcDays(30, NOW));
  assert.equal(filled.length, 30);
  assert.ok(filled.every((d) => d.sent === 0 && d.replies === 0 && d.delivered === 0));
});

test("fillDays ignores rows outside the range and accepts timestamp-style days", () => {
  const filled = fillDays([row("2026-11-30", { sent: 99 }), row("2026-12-08", { sent: 99 }), row("2026-12-02T00:00:00+00:00", { sent: 5 })], utcDays(7, NOW));
  assert.deepEqual(filled.map((d) => d.sent), [0, 5, 0, 0, 0, 0, 0]);
});

test("fillDays coerces counts and clamps delivered at zero", () => {
  const [d] = fillDays([row("2026-12-07", { sent: "30", bounces: "2", replies: null, positive_replies: -3, opt_outs: "x" })], ["2026-12-07"]);
  assert.equal(d.sent, 30);
  assert.equal(d.delivered, 28);
  assert.equal(d.replies, 0);
  assert.equal(d.positiveReplies, 0);
  assert.equal(d.optOuts, 0);
  const [bad] = fillDays([row("2026-12-07", { sent: 2, bounces: 5 })], ["2026-12-07"]);
  assert.equal(bad.delivered, 0);
});

test("count turns anything that isn't a positive finite number into 0", () => {
  assert.deepEqual([count(3), count("4"), count(2.9), count(0), count(-1), count(null), count(undefined), count("abc"), count(Infinity), count(NaN)], [3, 4, 2, 0, 0, 0, 0, 0, 0, 0]);
});

test("rate is 0 when the denominator is 0", () => {
  assert.equal(rate(5, 100), 0.05);
  assert.equal(rate(0, 0), 0);
  assert.equal(rate(3, 0), 0);
  assert.equal(rate(3, -1), 0);
});

const day = (values: Partial<DailyStat>): DailyStat => ({
  day: "2026-12-07",
  sent: 0,
  delivered: 0,
  replies: 0,
  positiveReplies: 0,
  meetingsBooked: 0,
  bounces: 0,
  optOuts: 0,
  ...values,
});

test("summarise totals every metric and computes rates against sent", () => {
  const totals = summarise([
    day({ sent: 30, replies: 2, positiveReplies: 1, meetingsBooked: 1, bounces: 1, optOuts: 0 }),
    day({ sent: 20, replies: 1, positiveReplies: 0, meetingsBooked: 0, bounces: 0, optOuts: 1 }),
    day({}),
  ]);
  assert.deepEqual(totals, {
    sent: 50,
    delivered: 49,
    replies: 3,
    replyRate: 0.06,
    positiveReplies: 1,
    meetingsBooked: 1,
    bounces: 1,
    bounceRate: 0.02,
    optOuts: 1,
  });
});

test("summarise: nothing sent means 0% rates, not NaN, and delivered never goes negative", () => {
  const empty = summarise([day({}), day({})]);
  assert.equal(empty.replyRate, 0);
  assert.equal(empty.bounceRate, 0);
  const oddData = summarise([day({ sent: 0, replies: 2, bounces: 3 })]);
  assert.equal(oddData.replyRate, 0);
  assert.equal(oddData.bounceRate, 0);
  assert.equal(oddData.delivered, 0);
  assert.deepEqual(summarise([]).sent, 0);
});

test("formatPercent shows one decimal place", () => {
  assert.equal(formatPercent(0.0483), "4.8%");
  assert.equal(formatPercent(0), "0.0%");
  assert.equal(formatPercent(1), "100.0%");
  assert.equal(formatPercent(NaN), "0.0%");
});

test("relativeTime reads naturally", () => {
  const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
  assert.equal(relativeTime(ago(10_000), NOW), "just now");
  assert.equal(relativeTime(ago(-30_000), NOW), "just now"); // slight clock skew
  assert.equal(relativeTime(ago(5 * 60_000), NOW), "5 minutes ago");
  assert.equal(relativeTime(ago(60 * 60_000), NOW), "1 hour ago");
  assert.equal(relativeTime(ago(3 * 3_600_000), NOW), "3 hours ago");
  assert.equal(relativeTime(ago(26 * 3_600_000), NOW), "yesterday");
  assert.equal(relativeTime(ago(12 * 86_400_000), NOW), "12 days ago");
  assert.equal(relativeTime("not a date", NOW), "unknown");
});

test("niceMax rounds axis maxima up to 1, 2, 5 or 10 times a power of ten", () => {
  assert.deepEqual([0, -3, 0.4, 1, 3, 7, 11, 27, 30, 51, 190, 1001].map(niceMax), [1, 1, 0.5, 1, 5, 10, 20, 50, 50, 100, 200, 2000]);
});

// ---------------------------------------------------------------------------
// Meeting order
// ---------------------------------------------------------------------------
const meeting = (id: string, meetingAt: string | null, extra: Partial<MeetingRow> = {}): MeetingRow => ({
  id,
  company: `Company ${id}`,
  contact_name: `Contact ${id}`,
  meeting_at: meetingAt,
  status: "booked",
  created_at: "2026-12-01T09:00:00Z",
  ...extra,
});

test("meetings: upcoming soonest first, then the last 30 days newest first, then undated", () => {
  const ordered = orderMeetings(
    [
      meeting("past-old", "2026-11-20T10:00:00Z"),
      meeting("undated-new", null, { created_at: "2026-12-06T09:00:00Z" }),
      meeting("upcoming-later", "2026-12-14T10:00:00Z"),
      meeting("past-recent", "2026-12-05T10:00:00Z"),
      meeting("undated-older", null, { created_at: "2026-11-20T09:00:00Z" }),
      meeting("upcoming-soon", "2026-12-08T10:00:00Z"),
      meeting("now", NOW.toISOString()),
    ],
    NOW,
  );
  assert.deepEqual(
    ordered.map((m) => `${m.when}:${m.id}`),
    [
      "upcoming:now",
      "upcoming:upcoming-soon",
      "upcoming:upcoming-later",
      "past:past-recent",
      "past:past-old",
      "undated:undated-new",
      "undated:undated-older",
    ],
  );
});

test("meetings: anything older than 30 days is left out, dated or undated", () => {
  const ordered = orderMeetings(
    [
      meeting("too-old", "2026-11-06T14:59:00Z"),
      meeting("just-in", "2026-11-07T15:00:00Z"),
      meeting("old-undated", null, { created_at: "2026-10-01T00:00:00Z" }),
      meeting("bad-date", "not a date", { created_at: "2026-10-01T00:00:00Z" }),
    ],
    NOW,
  );
  assert.deepEqual(ordered.map((m) => m.id), ["just-in"]);
});

test("meetings: at most 50, upcoming ones kept first", () => {
  const rows = [
    ...Array.from({ length: 40 }, (_, i) => meeting(`past-${i}`, new Date(NOW.getTime() - (i + 1) * 3_600_000).toISOString())),
    ...Array.from({ length: 20 }, (_, i) => meeting(`up-${i}`, new Date(NOW.getTime() + (i + 1) * 3_600_000).toISOString())),
  ];
  const ordered = orderMeetings(rows, NOW);
  assert.equal(ordered.length, 50);
  assert.ok(ordered.slice(0, 20).every((m) => m.when === "upcoming"));
  assert.equal(ordered[20].id, "past-0");
});

test("meetings: blank names show a dash and unknown statuses fall back to booked", () => {
  const [m] = orderMeetings([meeting("x", "2026-12-08T10:00:00Z", { company: "  ", contact_name: null, status: "weird" })], NOW);
  assert.equal(m.company, "—");
  assert.equal(m.contactName, "—");
  assert.equal(m.status, "booked");
  const [held] = orderMeetings([meeting("y", "2026-12-01T10:00:00Z", { status: "no_show" })], NOW);
  assert.equal(held.status, "no_show");
});

// ---------------------------------------------------------------------------
// Loaders: always filter by the member's client id (RLS is the backstop)
// ---------------------------------------------------------------------------
type Call = [string, ...unknown[]];

function fakeSession(results: Record<string, { data: unknown; error: unknown }[]>) {
  const queries: { table: string; calls: Call[] }[] = [];
  const client = {
    from(table: string) {
      const query = { table, calls: [] as Call[] };
      queries.push(query);
      // Results are handed out in the order queries are built, not awaited.
      const next = results[table].shift() ?? { data: null, error: null };
      const result = () => next;
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "gte", "lte", "order", "limit", "or"]) {
        builder[method] = (...args: unknown[]) => (query.calls.push([method, ...args]), builder);
      }
      builder.maybeSingle = async () => (query.calls.push(["maybeSingle"]), result());
      builder.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject);
      return builder;
    },
  };
  return { client: client as unknown as PortalSessionClient, queries };
}

test("loadPortalStats filters by client and range, zero-fills, and reports the latest sync", async () => {
  const { client, queries } = fakeSession({
    campaign_stats_daily: [
      { data: [row("2026-12-02", { sent: 30, replies: 3, bounces: 1 }), row("2026-12-07", { sent: 20, replies: 1 })], error: null },
      { data: { synced_at: "2026-12-07T12:00:00Z" }, error: null },
    ],
  });
  const stats = await loadPortalStats(client, CLIENT, 7, NOW);
  assert.equal(stats.from, "2026-12-01");
  assert.equal(stats.to, "2026-12-07");
  assert.equal(stats.days.length, 7);
  assert.deepEqual(stats.days.map((d) => d.sent), [0, 30, 0, 0, 0, 0, 20]);
  assert.equal(stats.totals.sent, 50);
  assert.equal(stats.totals.delivered, 49);
  assert.equal(stats.totals.replyRate, 0.08);
  assert.equal(stats.lastSyncedAt, "2026-12-07T12:00:00Z");

  assert.equal(queries.length, 2);
  for (const q of queries) {
    assert.equal(q.table, "campaign_stats_daily");
    assert.deepEqual(q.calls.find((c) => c[0] === "eq"), ["eq", "client_id", CLIENT]);
  }
  assert.deepEqual(queries[0].calls.filter((c) => c[0] === "gte" || c[0] === "lte"), [
    ["gte", "day", "2026-12-01"],
    ["lte", "day", "2026-12-07"],
  ]);
});

test("loadPortalStats with no data returns zeros and no sync time", async () => {
  const { client } = fakeSession({ campaign_stats_daily: [{ data: [], error: null }, { data: null, error: null }] });
  const stats = await loadPortalStats(client, CLIENT, 30, NOW);
  assert.equal(stats.days.length, 30);
  assert.equal(stats.totals.sent, 0);
  assert.equal(stats.totals.replyRate, 0);
  assert.equal(stats.lastSyncedAt, null);
});

test("loadPortalStats throws on a query error instead of showing zeros", async () => {
  const { client } = fakeSession({ campaign_stats_daily: [{ data: null, error: { message: "boom" } }, { data: null, error: null }] });
  await assert.rejects(loadPortalStats(client, CLIENT, 7, NOW), { message: "portal stats lookup failed" });
});

test("loadPortalMeetings filters by client and the 30-day window, then orders", async () => {
  const { client, queries } = fakeSession({
    client_meetings: [{ data: [meeting("past", "2026-12-01T10:00:00Z"), meeting("up", "2026-12-09T10:00:00Z")], error: null }],
  });
  const meetings = await loadPortalMeetings(client, CLIENT, NOW);
  assert.deepEqual(meetings.map((m) => m.id), ["up", "past"]);
  const calls = queries[0].calls;
  assert.equal(queries[0].table, "client_meetings");
  assert.deepEqual(calls.find((c) => c[0] === "eq"), ["eq", "client_id", CLIENT]);
  assert.deepEqual(calls.find((c) => c[0] === "or"), ["or", "meeting_at.gte.2026-11-07T15:00:00.000Z,meeting_at.is.null"]);
});

test("loadPortalMeetings throws on a query error", async () => {
  const { client } = fakeSession({ client_meetings: [{ data: null, error: { message: "boom" } }] });
  await assert.rejects(loadPortalMeetings(client, CLIENT, NOW), { message: "portal meetings lookup failed" });
});

test("the public loaders take no client id: it always comes from requirePortalUser", async () => {
  const source = (await import("node:fs")).readFileSync(new URL("../lib/portal-data.ts", import.meta.url), "utf8");
  assert.match(source, /export async function getPortalStats\(range: PortalRange\)/);
  assert.match(source, /export async function getPortalMeetings\(\)/);
  assert.equal((source.match(/const \{ clientId \} = await requirePortalUser\(\);/g) ?? []).length, 2);
});
