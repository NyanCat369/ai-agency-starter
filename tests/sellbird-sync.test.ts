import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { MemoryRateLimitStore, type RateLimitStore } from "../lib/rate-limit.ts";
import { handleSellbirdSync, SYNC_BODY_LIMIT, type SyncDeps } from "../lib/sellbird-sync.ts";

const CLIENT_A = "ca000000-0000-4000-8000-0000000000ca";
const CLIENT_B = "cb000000-0000-4000-8000-0000000000cb";
const TOKEN_A = "a".repeat(43);
const NOW = new Date("2026-12-07T12:00:00Z");
const TODAY = "2026-12-07";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// ---------------------------------------------------------------------------
// A scripted stand-in for the service-role client
// ---------------------------------------------------------------------------
interface Query {
  table: string;
  op: "select" | "update" | "delete" | "upsert";
  payload?: unknown;
  options?: unknown;
  filters: [string, ...unknown[]][];
}
type Result = { data: unknown; error: unknown };

/** Knows one token (TOKEN_A -> CLIENT_A) and the given existing meetings; CLIENT_A is internal only if `internal`. */
function fakeDb(existingMeetings: { id: string; source_id: string }[] = [], fail?: string, internal = false) {
  const queries: Query[] = [];
  const handler = (q: Query): Result => {
    if (fail && q.table === fail && q.op !== "select") return { data: null, error: { code: "XX000", message: "boom" } };
    if (q.table === "client_sync_tokens" && q.op === "select") {
      const hash = q.filters.find((f) => f[0] === "eq" && f[1] === "token_hash")?.[2];
      return { data: hash === sha256(TOKEN_A) ? { client_id: CLIENT_A, token_hash: hash } : null, error: null };
    }
    if (q.table === "client_meetings" && q.op === "select") return { data: existingMeetings, error: null };
    if (q.table === "clients" && q.op === "select") return { data: { internal }, error: null };
    return { data: null, error: null };
  };
  const db = {
    from(table: string) {
      const q: Query = { table, op: "select", filters: [] };
      queries.push(q);
      const builder: Record<string, unknown> = {
        select: () => builder,
        update: (payload: unknown) => ((q.op = "update"), (q.payload = payload), builder),
        delete: () => ((q.op = "delete"), builder),
        upsert: (payload: unknown, options: unknown) => ((q.op = "upsert"), (q.payload = payload), (q.options = options), builder),
        eq: (col: string, value: unknown) => (q.filters.push(["eq", col, value]), builder),
        in: (col: string, value: unknown) => (q.filters.push(["in", col, value]), builder),
        or: (expr: string) => (q.filters.push(["or", expr]), builder),
        maybeSingle: async () => handler(q),
        then: (resolve: (v: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve().then(() => handler(q)).then(resolve, reject),
      };
      return builder;
    },
  };
  return { db, queries, writes: () => queries.filter((q) => q.op !== "select") };
}

function deps(fake: ReturnType<typeof fakeDb>, limiter: RateLimitStore = new MemoryRateLimitStore()): SyncDeps {
  return { db: () => fake.db as unknown as ReturnType<SyncDeps["db"]>, limiter, now: () => NOW };
}

const day = (d: string, over: Record<string, unknown> = {}) => ({
  day: d, sent: 10, replies: 2, positive_replies: 1, meetings_booked: 1, bounces: 3, opt_outs: 0, ...over,
});
const meeting = (id: string, over: Record<string, unknown> = {}) => ({
  source_id: id, company: "Acme IT", contact_name: "Pat Doe", meeting_at: "2026-12-10T14:00:00Z", status: "booked", ...over,
});
const validBody = () => ({ days: [day("2026-12-06"), day(TODAY)], meetings: [meeting("m1"), meeting("m2", { meeting_at: null })] });

function post(body: unknown, token: string | null = TOKEN_A, headers: Record<string, string> = {}) {
  return new Request("https://jkm.example/api/sync/sellbird", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token === null ? {} : { authorization: `Bearer ${token}` }), ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

let logged: string[] = [];
const originalError = console.error;
beforeEach(() => {
  logged = [];
  console.error = (...args: unknown[]) => void logged.push(args.map(String).join(" "));
});
afterEach(() => {
  console.error = originalError;
});

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------
test("missing, malformed and unknown tokens get a bare 401 and no writes", async () => {
  for (const [label, req] of [
    ["missing", post(validBody(), null)],
    ["not bearer", post(validBody(), null, { authorization: `Basic ${TOKEN_A}` })],
    ["too short", post(validBody(), "abc")],
    ["bad characters", post(validBody(), "a".repeat(40) + "%$!")],
    ["unknown", post(validBody(), "b".repeat(43))],
  ] as const) {
    const fake = fakeDb();
    const res = await handleSellbirdSync(req, deps(fake));
    assert.equal(res.status, 401, label);
    assert.equal(await res.text(), "", `${label}: no detail in the body`);
    assert.equal(res.headers.get("www-authenticate"), "Bearer");
    assert.deepEqual(fake.writes(), [], label);
  }
});

test("the token is looked up by its SHA-256 hash; the plain token never reaches the database", async () => {
  const fake = fakeDb();
  const res = await handleSellbirdSync(post(validBody()), deps(fake));
  assert.equal(res.status, 200);
  const lookup = fake.queries[0];
  assert.equal(lookup.table, "client_sync_tokens");
  assert.deepEqual(lookup.filters, [["eq", "token_hash", sha256(TOKEN_A)]]);
  assert.ok(!JSON.stringify(fake.queries).includes(TOKEN_A));
});

test("a valid token syncs and returns the counts", async () => {
  const fake = fakeDb();
  const res = await handleSellbirdSync(post(validBody()), deps(fake));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, days: 2, meetings: 2 });
  assert.equal(res.headers.get("cache-control"), "no-store");
});

// ---------------------------------------------------------------------------
// The client comes only from the token
// ---------------------------------------------------------------------------
test("client_id and client_slug in the body are ignored", async () => {
  const fake = fakeDb();
  const body = { ...validBody(), client_id: CLIENT_B, client_slug: "other-client" };
  body.days[0] = { ...body.days[0], client_id: CLIENT_B } as ReturnType<typeof day>;
  body.meetings[0] = { ...body.meetings[0], client_id: CLIENT_B } as ReturnType<typeof meeting>;
  const res = await handleSellbirdSync(post(body), deps(fake));
  assert.equal(res.status, 200);
  const sent = JSON.stringify(fake.queries);
  assert.ok(!sent.includes(CLIENT_B), "the other client's id reached the database");
  assert.ok(!sent.includes("other-client"));
  for (const q of fake.writes()) {
    const rows = Array.isArray(q.payload) ? q.payload : [];
    for (const row of rows) assert.equal((row as { client_id: string }).client_id, CLIENT_A);
    if (q.op !== "upsert") assert.ok(q.filters.some((f) => f[0] === "eq" && f[1] === "client_id" && f[2] === CLIENT_A), `${q.table} ${q.op} is not scoped`);
  }
});

// ---------------------------------------------------------------------------
// What gets written
// ---------------------------------------------------------------------------
test("stats upsert on (client_id, day) with delivered = max(0, sent - bounces) and synced_at", async () => {
  const fake = fakeDb();
  const body = { days: [day("2026-12-05"), day("2026-12-06", { sent: 2, bounces: 5 })], meetings: [] };
  await handleSellbirdSync(post(body), deps(fake));
  const upsert = fake.queries.find((q) => q.table === "campaign_stats_daily")!;
  assert.equal(upsert.op, "upsert");
  assert.deepEqual(upsert.options, { onConflict: "client_id,day" });
  const rows = upsert.payload as Record<string, unknown>[];
  assert.equal(rows[0].delivered, 7);
  assert.equal(rows[1].delivered, 0);
  assert.equal(rows[0].synced_at, NOW.toISOString());
});

test("meetings upsert on (client_id, source_id); ones missing from the window are deleted", async () => {
  const fake = fakeDb([
    { id: "row-1", source_id: "m1" },
    { id: "row-gone", source_id: "m-deleted-in-sellbird" },
  ]);
  await handleSellbirdSync(post(validBody()), deps(fake));
  const upsert = fake.queries.find((q) => q.table === "client_meetings" && q.op === "upsert")!;
  assert.deepEqual(upsert.options, { onConflict: "client_id,source_id" });
  const window = fake.queries.find((q) => q.table === "client_meetings" && q.op === "select")!;
  const cutoff = new Date(NOW.getTime() - 90 * 86400_000).toISOString();
  assert.deepEqual(window.filters, [
    ["eq", "client_id", CLIENT_A],
    ["or", `meeting_at.gte.${cutoff},and(meeting_at.is.null,created_at.gte.${cutoff})`],
  ]);
  const del = fake.queries.filter((q) => q.table === "client_meetings" && q.op === "delete");
  assert.equal(del.length, 1);
  assert.deepEqual(del[0].filters, [["eq", "client_id", CLIENT_A], ["in", "id", ["row-gone"]]]);
});

test("last_used_at is stamped on this client's token", async () => {
  const fake = fakeDb();
  await handleSellbirdSync(post(validBody()), deps(fake));
  const stamp = fake.queries.find((q) => q.table === "client_sync_tokens" && q.op === "update")!;
  assert.deepEqual(stamp.payload, { last_used_at: NOW.toISOString() });
  assert.deepEqual(stamp.filters, [["eq", "client_id", CLIENT_A]]);
});

test("a failed write is a 500, logged without the token", async () => {
  const fake = fakeDb([], "campaign_stats_daily");
  const res = await handleSellbirdSync(post(validBody()), deps(fake));
  assert.equal(res.status, 500);
  assert.ok(logged.length > 0);
  assert.ok(!logged.join("\n").includes(TOKEN_A));
  // Nothing after the failed step ran, so the token isn't marked as used.
  assert.ok(!fake.queries.some((q) => q.table === "client_sync_tokens" && q.op === "update"));
});

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
test("400 for bad payloads, with no writes", async () => {
  const many = (n: number, f: (i: number) => unknown) => Array.from({ length: n }, (_, i) => f(i));
  const cases: [string, unknown][] = [
    ["not JSON", "{days:"],
    ["negative count", { days: [day(TODAY, { sent: -1 })], meetings: [] }],
    ["fractional count", { days: [day(TODAY, { replies: 1.5 })], meetings: [] }],
    ["string count", { days: [day(TODAY, { sent: "10" })], meetings: [] }],
    ["future day", { days: [day("2026-12-08")], meetings: [] }],
    ["far future day", { days: [day("2099-01-01")], meetings: [] }],
    ["over 400 days old", { days: [day("2025-11-01")], meetings: [] }],
    ["not a real date", { days: [day("2026-02-30")], meetings: [] }],
    ["bad day format", { days: [day("07/12/2026")], meetings: [] }],
    ["duplicate day", { days: [day(TODAY), day(TODAY)], meetings: [] }],
    ["too many days", { days: many(401, () => day(TODAY)), meetings: [] }],
    ["too many meetings", { days: [], meetings: many(501, (i) => meeting(`m${i}`)) }],
    ["over-long company", { days: [], meetings: [meeting("m1", { company: "x".repeat(201) })] }],
    ["over-long contact", { days: [], meetings: [meeting("m1", { contact_name: "x".repeat(201) })] }],
    ["bad source_id", { days: [], meetings: [meeting("m1,m2)")] }],
    ["bad status", { days: [], meetings: [meeting("m1", { status: "won" })] }],
    ["bad meeting_at", { days: [], meetings: [meeting("m1", { meeting_at: "tomorrow" })] }],
    ["duplicate source_id", { days: [], meetings: [meeting("m1"), meeting("m1")] }],
    ["missing meetings", { days: [] }],
    ["array body", []],
  ];
  for (const [label, body] of cases) {
    const fake = fakeDb();
    const res = await handleSellbirdSync(post(body), deps(fake));
    assert.equal(res.status, 400, label);
    assert.deepEqual(fake.writes(), [], label);
  }
});

test("a body over 256 KB is refused with 413, declared or not", async () => {
  const big = JSON.stringify({ days: [], meetings: [], pad: "x".repeat(SYNC_BODY_LIMIT) });
  const declared = await handleSellbirdSync(post(big), deps(fakeDb()));
  assert.equal(declared.status, 413);

  // Streamed with no Content-Length.
  const stream = new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode(big));
      c.close();
    },
  });
  const req = new Request("https://jkm.example/api/sync/sellbird", {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN_A}` },
    body: stream,
    duplex: "half",
  } as RequestInit);
  const fake = fakeDb();
  const res = await handleSellbirdSync(req, deps(fake));
  assert.equal(res.status, 413);
  assert.deepEqual(fake.writes(), []);
});

test("the body isn't read before the token checks out", async () => {
  let read = false;
  const stream = new ReadableStream({
    pull(c) {
      read = true;
      c.close();
    },
  }, { highWaterMark: 0 });
  const req = new Request("https://jkm.example/api/sync/sellbird", {
    method: "POST",
    headers: { authorization: `Bearer ${"b".repeat(43)}` },
    body: stream,
    duplex: "half",
  } as RequestInit);
  const res = await handleSellbirdSync(req, deps(fakeDb()));
  assert.equal(res.status, 401);
  assert.equal(read, false);
});

// ---------------------------------------------------------------------------
// Rate limits
// ---------------------------------------------------------------------------
test("the per-token limit blocks after 20 syncs an hour", async () => {
  const limiter = new MemoryRateLimitStore(() => NOW.getTime());
  const statuses: number[] = [];
  for (let i = 0; i < 21; i++) {
    const res = await handleSellbirdSync(post(validBody(), TOKEN_A, { "x-forwarded-for": `10.0.0.${i}` }), deps(fakeDb(), limiter));
    statuses.push(res.status);
  }
  assert.deepEqual(statuses.slice(0, 20), Array(20).fill(200));
  assert.equal(statuses[20], 429);
});

test("the limiter fails closed: a store outage blocks every sync", async () => {
  const broken: RateLimitStore = { hit: async () => { throw new Error("redis down"); } };
  const fake = fakeDb();
  const res = await handleSellbirdSync(post(validBody()), deps(fake, broken));
  assert.equal(res.status, 429);
  assert.deepEqual(fake.writes(), []);
});

// ---------------------------------------------------------------------------
// The route itself
// ---------------------------------------------------------------------------
const MANAGED = ["VERCEL", "VERCEL_ENV", "NEXT_PUBLIC_VERCEL_ENV", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];
function withEnv(vars: Record<string, string>, fn: () => Promise<void>) {
  return async () => {
    const saved = Object.fromEntries(MANAGED.map((k) => [k, process.env[k]]));
    for (const k of MANAGED) delete process.env[k];
    Object.assign(process.env, vars);
    try {
      await fn();
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  };
}

test(
  "on a preview every method is a 404, with no network call",
  withEnv({ VERCEL: "1", VERCEL_ENV: "preview", SUPABASE_URL: "https://prod.example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role" }, async () => {
    const calls: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      throw new Error("network access is blocked in tests");
    }) as typeof fetch;
    try {
      const route = await import("../app/api/sync/sellbird/route.ts");
      for (const method of ["POST", "GET", "PUT", "PATCH", "DELETE"] as const) {
        const res = await (route[method] as (req: Request) => Response | Promise<Response>)(post(validBody()));
        assert.equal(res.status, 404, method);
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
    assert.deepEqual(calls, []);
  }),
);

test(
  "GET and other methods are 405 with Allow: POST",
  withEnv({}, async () => {
    const route = await import("../app/api/sync/sellbird/route.ts");
    for (const method of ["GET", "PUT", "PATCH", "DELETE"] as const) {
      const res = await (route[method] as (req: Request) => Response | Promise<Response>)(new Request("https://jkm.example/api/sync/sellbird", { method }));
      assert.equal(res.status, 405, method);
      assert.equal(res.headers.get("allow"), "POST");
    }
  }),
);

// ---------------------------------------------------------------------------
// The inbox snapshot: JKM's internal client only
// ---------------------------------------------------------------------------
const INBOX = { waiting: 3, oldest_waiting_at: "2026-12-05T09:30:00Z" };

test("inbox: the internal client's snapshot is upserted with synced_at = now", async () => {
  const fake = fakeDb([], undefined, true);
  const res = await handleSellbirdSync(post({ ...validBody(), inbox: INBOX }), deps(fake));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, days: 2, meetings: 2, inbox: true });
  const lookup = fake.queries.find((q) => q.table === "clients")!;
  assert.deepEqual(lookup.filters, [["eq", "id", CLIENT_A]], "the internal flag is read for the token's client");
  const upsert = fake.queries.find((q) => q.table === "hq_inbox_snapshot")!;
  assert.equal(upsert.op, "upsert");
  assert.deepEqual(upsert.payload, { client_id: CLIENT_A, waiting: 3, oldest_waiting_at: "2026-12-05T09:30:00Z", synced_at: NOW.toISOString() });
  assert.deepEqual(upsert.options, { onConflict: "client_id" });
});

test("inbox: zero waiting with no timestamp is a valid snapshot", async () => {
  const fake = fakeDb([], undefined, true);
  const res = await handleSellbirdSync(post({ ...validBody(), inbox: { waiting: 0, oldest_waiting_at: null } }), deps(fake));
  assert.equal(res.status, 200);
  assert.deepEqual((fake.queries.find((q) => q.table === "hq_inbox_snapshot")!.payload as Record<string, unknown>).waiting, 0);
});

test("inbox: a non-internal client's inbox is ignored completely, valid or not, with no error", async () => {
  for (const inbox of [INBOX, { waiting: -1 }, "garbage", { waiting: 1, oldest_waiting_at: null, text: "SECRET" }]) {
    const fake = fakeDb([], undefined, false);
    const res = await handleSellbirdSync(post({ ...validBody(), inbox }), deps(fake));
    assert.equal(res.status, 200, JSON.stringify(inbox));
    assert.deepEqual(await res.json(), { ok: true, days: 2, meetings: 2 }, JSON.stringify(inbox));
    assert.ok(!fake.queries.some((q) => q.table === "hq_inbox_snapshot"), JSON.stringify(inbox));
  }
});

test("inbox: without an inbox field nothing extra is read or written", async () => {
  const fake = fakeDb([], undefined, true);
  await handleSellbirdSync(post(validBody()), deps(fake));
  assert.ok(!fake.queries.some((q) => q.table === "clients" || q.table === "hq_inbox_snapshot"));
});

test("inbox: invalid values from the internal client are a 400, with no writes at all", async () => {
  const cases: [string, unknown][] = [
    ["negative", { waiting: -1, oldest_waiting_at: null }],
    ["fractional", { waiting: 1.5, oldest_waiting_at: null }],
    ["string count", { waiting: "3", oldest_waiting_at: null }],
    ["too large", { waiting: 1_000_001, oldest_waiting_at: null }],
    ["missing count", { oldest_waiting_at: null }],
    ["missing timestamp", { waiting: 1 }],
    ["bad timestamp", { waiting: 1, oldest_waiting_at: "yesterday" }],
    ["future timestamp", { waiting: 1, oldest_waiting_at: "2026-12-08T12:00:00Z" }],
    ["extra field (text)", { waiting: 1, oldest_waiting_at: null, preview: "SECRET REPLY" }],
    ["not an object", 3],
    ["null", null],
  ];
  for (const [label, inbox] of cases) {
    const fake = fakeDb([], undefined, true);
    const res = await handleSellbirdSync(post({ ...validBody(), inbox }), deps(fake));
    assert.equal(res.status, 400, label);
    assert.deepEqual(fake.writes(), [], label);
  }
});

test("inbox: a failed client lookup or snapshot write is a 500", async () => {
  const lookupFails = fakeDb([], undefined, true);
  const failingDb = {
    from(table: string) {
      if (table !== "clients") return lookupFails.db.from(table);
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: async () => ({ data: null, error: { code: "XX000", message: "boom" } }),
      };
      return builder;
    },
  };
  const res = await handleSellbirdSync(post({ ...validBody(), inbox: INBOX }), { db: () => failingDb as never, limiter: new MemoryRateLimitStore(), now: () => NOW });
  assert.equal(res.status, 500);
  assert.deepEqual(lookupFails.writes(), []);

  const writeFails = fakeDb([], "hq_inbox_snapshot", true);
  assert.equal((await handleSellbirdSync(post({ ...validBody(), inbox: INBOX }), deps(writeFails))).status, 500);
});
