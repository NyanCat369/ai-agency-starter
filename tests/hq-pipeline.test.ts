// JKM HQ step 7: the sales pipeline. Call times in Ljubljana (incl. DST days),
// pipeline maths and ordering, prospect validation, "add from meeting" only for
// JKM's own synced calls, and the admin check before any database use.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatHqDateTime, ljubljanaToUtc, parseHqTime } from "../lib/hq-format.ts";
import { addProspectFromMeeting, deleteProspect, saveProspect, setProspectStage, type HqActionDeps } from "../lib/hq-actions.ts";
import { getPipeline, type HqDeps } from "../lib/hq-data.ts";
import {
  groupPipeline,
  nextActions,
  openPipelineEur,
  stageCounts,
  suggestCallHeld,
  unlinkedMeetings,
  type JkmMeeting,
  type Prospect,
} from "../lib/hq-pipeline.ts";

const CLIENT = "ca000000-0000-4000-8000-0000000000ca";
const JKM = "c0000000-0000-4000-8000-00000000004b";
const PROSPECT = "e0000000-0000-4000-8000-0000000000e0";
const MEETING = "f0000000-0000-4000-8000-0000000000f0";

// ---------------------------------------------------------------------------
// Call times
// ---------------------------------------------------------------------------
test("call times: 24-hour only", () => {
  assert.equal(parseHqTime("9:05"), "09:05");
  assert.equal(parseHqTime(" 14:30 "), "14:30");
  assert.equal(parseHqTime("00:00"), "00:00");
  for (const bad of ["24:00", "12:60", "2:30 PM", "2:30pm", "14.30", "1430", "", "9:5"]) assert.equal(parseHqTime(bad), null, bad);
});

test("call times: Ljubljana wall clock to UTC in winter, summer and at midnight", () => {
  assert.equal(ljubljanaToUtc("2026-12-09", "14:30"), "2026-12-09T13:30:00.000Z"); // CET, UTC+1
  assert.equal(ljubljanaToUtc("2026-07-05", "14:05"), "2026-07-05T12:05:00.000Z"); // CEST, UTC+2
  assert.equal(ljubljanaToUtc("2027-01-01", "00:00"), "2026-12-31T23:00:00.000Z");
  assert.equal(ljubljanaToUtc("2026-02-30", "10:00"), null);
  assert.equal(ljubljanaToUtc("2026-12-09", "25:00"), null);
});

test("call times: the spring-forward night has no 02:xx; the fall-back night uses the first 02:30", () => {
  // 29 Mar 2026: 02:00 CET jumps to 03:00 CEST.
  assert.equal(ljubljanaToUtc("2026-03-29", "01:59"), "2026-03-29T00:59:00.000Z");
  assert.equal(ljubljanaToUtc("2026-03-29", "02:30"), null);
  assert.equal(ljubljanaToUtc("2026-03-29", "03:00"), "2026-03-29T01:00:00.000Z");
  // 25 Oct 2026: 03:00 CEST goes back to 02:00 CET, so 02:30 happens twice.
  assert.equal(ljubljanaToUtc("2026-10-25", "02:30"), "2026-10-25T00:30:00.000Z");
  assert.equal(ljubljanaToUtc("2026-10-25", "03:30"), "2026-10-25T02:30:00.000Z");
  // Round trip: what is stored reads back as what was typed.
  for (const [day, time] of [["2026-03-29", "03:15"], ["2026-10-25", "01:45"], ["2026-12-31", "23:59"]]) {
    assert.ok(formatHqDateTime(ljubljanaToUtc(day, time) as string).endsWith(time), `${day} ${time}`);
  }
});

// ---------------------------------------------------------------------------
// Pure pipeline helpers
// ---------------------------------------------------------------------------
const prospect = (id: string, over: Partial<Prospect> = {}): Prospect => ({
  id,
  company: id,
  contactName: "",
  email: null,
  source: "outreach",
  stage: "replied",
  stageChangedAt: "2026-12-01T10:00:00Z",
  callAt: null,
  nextAction: "",
  nextActionOn: null,
  monthlyValue: null,
  setupValue: null,
  currency: "USD",
  lostReason: "",
  meetingId: null,
  clientId: null,
  notes: "",
  createdAt: "2026-12-01T10:00:00Z",
  meetingStatus: null,
  ...over,
});

test("grouping: open stages in pipeline order (empty ones too), won and lost most recent first", () => {
  const groups = groupPipeline([
    prospect("lost-old", { stage: "lost", stageChangedAt: "2026-10-01T10:00:00Z" }),
    prospect("proposal", { stage: "proposal_sent" }),
    prospect("replied-later", { nextActionOn: "2026-12-20" }),
    prospect("replied-sooner", { nextActionOn: "2026-12-10" }),
    prospect("replied-undated"),
    prospect("won", { stage: "won" }),
    prospect("lost-new", { stage: "lost", stageChangedAt: "2026-12-05T10:00:00Z" }),
  ]);
  assert.deepEqual(groups.open.map((g) => [g.stage, g.prospects.map((p) => p.id)]), [
    ["replied", ["replied-sooner", "replied-later", "replied-undated"]],
    ["call_booked", []],
    ["call_held", []],
    ["proposal_sent", ["proposal"]],
  ]);
  assert.deepEqual(groups.won.map((p) => p.id), ["won"]);
  assert.deepEqual(groups.lost.map((p) => p.id), ["lost-new", "lost-old"]);
});

test("stage counts cover every stage", () => {
  assert.deepEqual(stageCounts([prospect("a"), prospect("b"), prospect("c", { stage: "won" })]), {
    replied: 2,
    call_booked: 0,
    call_held: 0,
    proposal_sent: 0,
    won: 1,
    lost: 0,
  });
});

test("pipeline value: open stages only, mixed currencies, converted once per currency", () => {
  const rates = { USD: "0.923456", GBP: 1.17 };
  const all = [
    prospect("r", { stage: "replied", monthlyValue: "1000", currency: "USD" }),
    prospect("cb", { stage: "call_booked", monthlyValue: "1500.00", currency: "GBP" }),
    prospect("ch", { stage: "call_held", monthlyValue: "500", currency: "EUR" }),
    prospect("ps", { stage: "proposal_sent", monthlyValue: "1000", currency: "USD" }),
    prospect("won", { stage: "won", monthlyValue: "9999", currency: "EUR" }),
    prospect("lost", { stage: "lost", monthlyValue: "9999", currency: "EUR" }),
    prospect("no-value", { stage: "replied" }),
  ];
  // USD 2000 × 0.923456 = 1846.912 → 1846.91; GBP 1500 × 1.17 = 1755; EUR 500.
  assert.deepEqual(openPipelineEur(all, rates), { eurCents: 184691 + 175500 + 50000, missing: [] });
});

test("pipeline value: a missing rate is 'rate missing' (null), not a smaller number", () => {
  const all = [prospect("a", { monthlyValue: "1000", currency: "USD" }), prospect("b", { monthlyValue: "100", currency: "EUR" })];
  assert.deepEqual(openPipelineEur(all, { GBP: 1.17 }), { eurCents: null, missing: ["USD"] });
  // A missing rate for a currency only won/lost prospects use doesn't matter.
  assert.deepEqual(openPipelineEur([prospect("w", { stage: "won", monthlyValue: "1000", currency: "USD" })], {}), { eurCents: 0, missing: [] });
});

test("next actions: open prospects with a date, soonest first, overdue flagged, at most 5", () => {
  const list = nextActions(
    [
      prospect("later", { nextActionOn: "2026-12-20" }),
      prospect("overdue", { nextActionOn: "2026-12-01" }),
      prospect("today", { nextActionOn: "2026-12-09" }),
      prospect("undated"),
      prospect("won", { stage: "won", nextActionOn: "2026-11-01" }),
      ...["a", "b", "c", "d"].map((id) => prospect(id, { nextActionOn: "2026-12-30" })),
    ],
    "2026-12-09",
  );
  assert.deepEqual(list.map((p) => [p.id, p.overdue]), [
    ["overdue", true],
    ["today", false],
    ["later", false],
    ["a", false],
    ["b", false],
  ]);
});

test("'Mark call held?' is only suggested for call_booked with a held meeting", () => {
  assert.equal(suggestCallHeld(prospect("a", { stage: "call_booked", meetingStatus: "held" })), true);
  assert.equal(suggestCallHeld(prospect("b", { stage: "call_booked", meetingStatus: "booked" })), false);
  assert.equal(suggestCallHeld(prospect("c", { stage: "call_held", meetingStatus: "held" })), false);
  assert.equal(suggestCallHeld(prospect("d", { stage: "call_booked", meetingStatus: null })), false);
});

test("unlinked meetings: drops linked ones, soonest first, undated last", () => {
  const m = (id: string, meetingAt: string | null): JkmMeeting => ({ id, company: id, contactName: "", meetingAt, status: "booked" });
  assert.deepEqual(
    unlinkedMeetings([m("undated", null), m("later", "2026-12-20T10:00:00Z"), m("linked", "2026-12-10T10:00:00Z"), m("sooner", "2026-12-11T10:00:00Z")], ["linked"]).map((x) => x.id),
    ["sooner", "later", "undated"],
  );
});

// ---------------------------------------------------------------------------
// A scripted service-role client
// ---------------------------------------------------------------------------
interface Query {
  table: string;
  op: "select" | "insert" | "update" | "delete";
  columns?: string;
  payload?: unknown;
  filters: [string, ...unknown[]][];
}
type Result = { data: unknown; error: unknown };

function fakeDb(handler: (q: Query) => Result) {
  const queries: Query[] = [];
  const db = {
    from(table: string) {
      const q: Query = { table, op: "select", filters: [] };
      queries.push(q);
      const builder: Record<string, unknown> = {
        select: (columns: string) => (q.op === "select" && (q.columns = columns), builder),
        insert: (payload: unknown) => ((q.op = "insert"), (q.payload = payload), builder),
        update: (payload: unknown) => ((q.op = "update"), (q.payload = payload), builder),
        delete: () => ((q.op = "delete"), builder),
        eq: (col: string, value: unknown) => (q.filters.push(["eq", col, value]), builder),
        in: (col: string, value: unknown) => (q.filters.push(["in", col, value]), builder),
        not: (col: string, op: string, value: unknown) => (q.filters.push(["not", col, op, value]), builder),
        or: (expr: string) => (q.filters.push(["or", expr]), builder),
        order: () => builder,
        maybeSingle: async () => handler(q),
        then: (resolve: (v: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve().then(() => handler(q)).then(resolve, reject),
      };
      return builder;
    },
  };
  return { db, queries };
}

const none: Result = { data: null, error: null };
const denied = async () => {
  throw Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login?error=forbidden;307;" });
};

function deps(fake: ReturnType<typeof fakeDb>, extra: Partial<HqActionDeps> = {}) {
  let dbCalls = 0;
  const d: HqActionDeps = {
    requireAdmin: async () => ({ id: "admin" }),
    db: () => (dbCalls++, fake.db as unknown as ReturnType<HqActionDeps["db"]>),
    ...extra,
  };
  return { d, dbCalls: () => dbCalls };
}

const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};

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
// Admin check first
// ---------------------------------------------------------------------------
const NEW_PROSPECT = {
  id: "",
  company: " Acme IT ",
  contactName: "Jane Doe",
  email: " Jane@Acme.example ",
  source: "outreach",
  stage: "call_booked",
  callDate: "9.12.2026",
  callTime: "14:30",
  nextAction: "Send deck",
  nextActionOn: "10.12.2026",
  monthlyValue: "1500",
  setupValue: "",
  currency: "USD",
  notes: "",
  lostReason: "",
  clientId: "",
};

const OPERATIONS = [
  ["saveProspect", saveProspect, NEW_PROSPECT],
  ["setProspectStage", setProspectStage, { id: PROSPECT, stage: "call_held", lostReason: "", clientId: "" }],
  ["addProspectFromMeeting", addProspectFromMeeting, { meetingId: MEETING }],
  ["deleteProspect", deleteProspect, { id: PROSPECT }],
] as const;

test("every pipeline operation refuses a non-admin before creating the service-role client", async () => {
  for (const [name, op, values] of OPERATIONS) {
    const fake = fakeDb(() => {
      throw new Error("must not query");
    });
    const { d, dbCalls } = deps(fake, { requireAdmin: denied });
    await assert.rejects(op(d, form(values)), { message: "NEXT_REDIRECT" }, name);
    assert.equal(dbCalls(), 0, name);
    assert.deepEqual(fake.queries, [], name);
  }
});

test("each pipeline operation's first statement is the admin check, and the Server Actions are wired to it", () => {
  const source = readFileSync(new URL("../lib/hq-actions.ts", import.meta.url), "utf8");
  for (const [name] of OPERATIONS) {
    assert.match(source, new RegExp(`export async function ${name}\\(deps: HqActionDeps, form: FormData\\): Promise<HqActionState> \\{\\n  await deps\\.requireAdmin\\(\\);`), name);
  }
  const actions = readFileSync(new URL("../app/dashboard/pipeline/actions.ts", import.meta.url), "utf8");
  assert.match(actions, /^"use server";/);
  assert.match(actions, /const HQ: HqActionDeps = \{ requireAdmin: requireDashboardUser, db: getSupabaseAdmin \};/);
  for (const [name] of OPERATIONS) assert.ok(actions.includes(`${name}(HQ, form)`), name);
});

// ---------------------------------------------------------------------------
// saveProspect
// ---------------------------------------------------------------------------
test("save: a new prospect is inserted with the call time in UTC and normalised fields", async () => {
  const fake = fakeDb(() => none);
  assert.deepEqual(await saveProspect(deps(fake).d, form(NEW_PROSPECT)), { status: "ok", message: "Prospect added." });
  assert.deepEqual(fake.queries, [
    {
      table: "hq_prospects",
      op: "insert",
      payload: {
        company: "Acme IT",
        contact_name: "Jane Doe",
        email: "jane@acme.example",
        source: "outreach",
        stage: "call_booked",
        call_at: "2026-12-09T13:30:00.000Z",
        next_action: "Send deck",
        next_action_on: "2026-12-10",
        monthly_value: "1500",
        setup_value: null,
        currency: "USD",
        notes: "",
        lost_reason: "",
        client_id: null,
      },
      filters: [],
    },
  ]);
});

test("save: an existing prospect is updated by id, and a missing one is reported", async () => {
  const fake = fakeDb(() => ({ data: [{ id: PROSPECT }], error: null }));
  assert.equal((await saveProspect(deps(fake).d, form({ ...NEW_PROSPECT, id: PROSPECT, callDate: "", callTime: "" }))).status, "ok");
  assert.equal(fake.queries[0].op, "update");
  assert.deepEqual(fake.queries[0].filters, [["eq", "id", PROSPECT]]);
  assert.equal((fake.queries[0].payload as Record<string, unknown>).call_at, null);
  const gone = fakeDb(() => ({ data: [], error: null }));
  assert.equal(((await saveProspect(deps(gone).d, form({ ...NEW_PROSPECT, id: PROSPECT }))) as { message: string }).message, "That prospect no longer exists.");
});

test("save: invalid input is refused before any database use, and echoed back", async () => {
  const cases: [Record<string, string>, string][] = [
    [{ company: "" }, "Enter the company (1–200 characters)."],
    [{ company: "x".repeat(201) }, "Enter the company (1–200 characters)."],
    [{ email: "not-an-email" }, "Enter a valid email address, or leave it empty."],
    [{ email: "a@b" }, "Enter a valid email address, or leave it empty."],
    [{ monthlyValue: "-5" }, "Enter the monthly value as a number, e.g. 1500 or 1500.00."],
    [{ monthlyValue: "1.234" }, "Enter the monthly value as a number, e.g. 1500 or 1500.00."],
    [{ setupValue: "1,500" }, "Enter the setup value as a number, e.g. 500 or 500.00."],
    [{ currency: "CHF" }, "Choose a currency."],
    [{ source: "cold-call" }, "Choose a source."],
    [{ stage: "maybe" }, "Choose a stage."],
    [{ callDate: "9.12.2026", callTime: "" }, "Enter both the call date and the time (24-hour, e.g. 14:30), or neither."],
    [{ callDate: "", callTime: "14:30" }, "Enter both the call date and the time (24-hour, e.g. 14:30), or neither."],
    [{ callDate: "31.04.2026" }, "Enter the call date as day.month.year, e.g. 09.12.2026."],
    [{ callTime: "2:30 PM" }, "Enter the call time as 24-hour HH:MM, e.g. 14:30."],
    [{ callTime: "24:00" }, "Enter the call time as 24-hour HH:MM, e.g. 14:30."],
    [{ callDate: "29.03.2026", callTime: "02:30" }, "That time doesn't exist in Ljubljana: the clocks go forward an hour that night."],
    [{ nextActionOn: "12/10/2026" }, "Enter the next action date as day.month.year, e.g. 09.12.2026."],
    [{ stage: "lost", lostReason: "" }, "Give a reason when a prospect is lost."],
    [{ stage: "lost", lostReason: "   " }, "Give a reason when a prospect is lost."],
    [{ clientId: "not-a-uuid" }, "Choose a client from the list."],
  ];
  for (const [change, message] of cases) {
    const fake = fakeDb(() => none);
    const { d, dbCalls } = deps(fake);
    const values = { ...NEW_PROSPECT, ...change };
    assert.deepEqual(await saveProspect(d, form(values)), { status: "error", message, values }, JSON.stringify(change));
    assert.equal(dbCalls(), 0, JSON.stringify(change));
  }
});

test("save: the fall-back night's 02:30 is accepted (first occurrence)", async () => {
  const fake = fakeDb(() => none);
  await saveProspect(deps(fake).d, form({ ...NEW_PROSPECT, callDate: "25.10.2026", callTime: "02:30" }));
  assert.equal((fake.queries[0].payload as Record<string, unknown>).call_at, "2026-10-25T00:30:00.000Z");
});

test("save: the lost reason is required only for lost, and cleared otherwise", async () => {
  const lost = fakeDb(() => none);
  await saveProspect(deps(lost).d, form({ ...NEW_PROSPECT, stage: "lost", lostReason: " Went with an in-house hire " }));
  assert.equal((lost.queries[0].payload as Record<string, unknown>).lost_reason, "Went with an in-house hire");
  const open = fakeDb(() => none);
  await saveProspect(deps(open).d, form({ ...NEW_PROSPECT, stage: "replied", lostReason: "left over" }));
  assert.equal((open.queries[0].payload as Record<string, unknown>).lost_reason, "");
});

test("save: a won prospect may link to a paying client; the internal client is refused; others drop the link", async () => {
  const paying = fakeDb((q) => (q.table === "clients" ? { data: { id: CLIENT, internal: false }, error: null } : none));
  assert.equal((await saveProspect(deps(paying).d, form({ ...NEW_PROSPECT, stage: "won", clientId: CLIENT }))).status, "ok");
  assert.deepEqual(paying.queries[0].filters, [["eq", "id", CLIENT]]);
  assert.equal((paying.queries[1].payload as Record<string, unknown>).client_id, CLIENT);

  const internal = fakeDb((q) => (q.table === "clients" ? { data: { id: JKM, internal: true }, error: null } : none));
  const refused = await saveProspect(deps(internal).d, form({ ...NEW_PROSPECT, stage: "won", clientId: JKM }));
  assert.equal((refused as { message: string }).message, "A prospect can't become JKM's internal client.");
  assert.ok(!internal.queries.some((q) => q.op !== "select"));

  // Not won: the link is ignored, without even looking the client up.
  const open = fakeDb(() => none);
  await saveProspect(deps(open).d, form({ ...NEW_PROSPECT, stage: "proposal_sent", clientId: JKM }));
  assert.equal(open.queries.length, 1);
  assert.equal((open.queries[0].payload as Record<string, unknown>).client_id, null);
});

// ---------------------------------------------------------------------------
// setProspectStage
// ---------------------------------------------------------------------------
test("stage: quick change updates stage, lost reason and client link of that prospect only", async () => {
  const fake = fakeDb(() => ({ data: [{ id: PROSPECT }], error: null }));
  assert.deepEqual(await setProspectStage(deps(fake).d, form({ id: PROSPECT, stage: "call_held", lostReason: "x", clientId: CLIENT })), {
    status: "ok",
    message: "Moved to call held.",
  });
  assert.deepEqual(fake.queries, [
    { table: "hq_prospects", op: "update", payload: { stage: "call_held", lost_reason: "", client_id: null }, filters: [["eq", "id", PROSPECT]] },
  ]);
});

test("stage: lost needs a reason; won checks the client; bad input never reaches the database", async () => {
  for (const values of [
    { id: PROSPECT, stage: "lost", lostReason: "", clientId: "" },
    { id: PROSPECT, stage: "unknown", lostReason: "", clientId: "" },
    { id: "nope", stage: "replied", lostReason: "", clientId: "" },
  ]) {
    const { d, dbCalls } = deps(fakeDb(() => none));
    assert.equal((await setProspectStage(d, form(values))).status, "error", JSON.stringify(values));
    assert.equal(dbCalls(), 0, JSON.stringify(values));
  }
  const internal = fakeDb((q) => (q.table === "clients" ? { data: { id: JKM, internal: true }, error: null } : none));
  assert.equal((await setProspectStage(deps(internal).d, form({ id: PROSPECT, stage: "won", lostReason: "", clientId: JKM }))).status, "error");
  assert.ok(!internal.queries.some((q) => q.op === "update"));
  const lost = fakeDb(() => ({ data: [{ id: PROSPECT }], error: null }));
  await setProspectStage(deps(lost).d, form({ id: PROSPECT, stage: "lost", lostReason: "Too small", clientId: CLIENT }));
  assert.deepEqual(lost.queries[0].payload, { stage: "lost", lost_reason: "Too small", client_id: null });
});

// ---------------------------------------------------------------------------
// addProspectFromMeeting
// ---------------------------------------------------------------------------
const meetingRow = { id: MEETING, client_id: JKM, company: " Beta Ltd ", contact_name: "Bob B", meeting_at: "2026-12-11T09:00:00Z" };

test("from meeting: a JKM call becomes a call_booked prospect from the meeting's own data, linked by meeting_id", async () => {
  const fake = fakeDb((q) => {
    if (q.table === "client_meetings") return { data: meetingRow, error: null };
    if (q.table === "clients") return { data: { id: JKM, internal: true }, error: null };
    return none;
  });
  assert.deepEqual(await addProspectFromMeeting(deps(fake).d, form({ meetingId: MEETING, company: "Injected Corp" })), {
    status: "ok",
    message: "Added Beta Ltd to the pipeline.",
  });
  assert.deepEqual(fake.queries.map((q) => [q.table, q.op, q.filters]), [
    ["client_meetings", "select", [["eq", "id", MEETING]]],
    ["clients", "select", [["eq", "id", JKM]]],
    ["hq_prospects", "select", [["eq", "meeting_id", MEETING]]],
    ["hq_prospects", "insert", []],
  ]);
  assert.deepEqual(fake.queries[3].payload, {
    company: "Beta Ltd",
    contact_name: "Bob B",
    call_at: "2026-12-11T09:00:00Z",
    stage: "call_booked",
    source: "outreach",
    currency: "USD",
    meeting_id: MEETING,
  });
});

test("from meeting: a paying client's meeting is refused by the app before anything is written", async () => {
  for (const owner of [{ id: CLIENT, internal: false }, { id: CLIENT }, null]) {
    const fake = fakeDb((q) => {
      if (q.table === "client_meetings") return { data: { ...meetingRow, client_id: CLIENT }, error: null };
      if (q.table === "clients") return { data: owner, error: null };
      return none;
    });
    const result = await addProspectFromMeeting(deps(fake).d, form({ meetingId: MEETING }));
    assert.equal((result as { message: string }).message, "Only JKM's own synced calls can be added to the pipeline.", JSON.stringify(owner));
    assert.ok(!fake.queries.some((q) => q.op === "insert" || q.table === "hq_prospects"), JSON.stringify(owner));
  }
});

test("from meeting: a missing call, an already-linked call, or a race on the unique link are refused", async () => {
  const missing = fakeDb(() => none);
  assert.equal(((await addProspectFromMeeting(deps(missing).d, form({ meetingId: MEETING }))) as { message: string }).message, "That call is no longer in the sync.");

  const linked = fakeDb((q) => {
    if (q.table === "client_meetings") return { data: meetingRow, error: null };
    if (q.table === "clients") return { data: { id: JKM, internal: true }, error: null };
    return { data: { id: PROSPECT }, error: null };
  });
  assert.equal(((await addProspectFromMeeting(deps(linked).d, form({ meetingId: MEETING }))) as { message: string }).message, "That call is already in the pipeline.");
  assert.ok(!linked.queries.some((q) => q.op === "insert"));

  const race = fakeDb((q) => {
    if (q.table === "client_meetings") return { data: meetingRow, error: null };
    if (q.table === "clients") return { data: { id: JKM, internal: true }, error: null };
    return q.op === "insert" ? { data: null, error: { code: "23505", message: "duplicate" } } : none;
  });
  assert.equal(((await addProspectFromMeeting(deps(race).d, form({ meetingId: MEETING }))) as { message: string }).message, "That call is already in the pipeline.");

  const { d, dbCalls } = deps(fakeDb(() => none));
  assert.equal((await addProspectFromMeeting(d, form({ meetingId: "nope" }))).status, "error");
  assert.equal(dbCalls(), 0);
});

// ---------------------------------------------------------------------------
// deleteProspect
// ---------------------------------------------------------------------------
test("delete: removes that prospect only (its tasks stay; the database clears their link)", async () => {
  const fake = fakeDb(() => ({ data: [{ id: PROSPECT }], error: null }));
  assert.equal((await deleteProspect(deps(fake).d, form({ id: PROSPECT }))).status, "ok");
  assert.deepEqual(fake.queries, [{ table: "hq_prospects", op: "delete", filters: [["eq", "id", PROSPECT]] }]);
  assert.ok(!fake.queries.some((q) => q.table === "hq_tasks"));
  const migration = readFileSync(new URL("../supabase/migrations/003_jkm_hq_tables.sql", import.meta.url), "utf8");
  assert.match(migration, /prospect_id\s+uuid references public\.hq_prospects \(id\) on delete set null/);
});

// ---------------------------------------------------------------------------
// getPipeline
// ---------------------------------------------------------------------------
function loaderDeps(fake: ReturnType<typeof fakeDb>, extra: Partial<HqDeps> = {}) {
  let dbCalls = 0;
  const d: HqDeps = {
    requireAdmin: async () => ({ id: "admin" }),
    db: () => (dbCalls++, fake.db as unknown as ReturnType<HqDeps["db"]>),
    now: () => new Date("2026-12-09T10:00:00Z"),
    ...extra,
  };
  return { d, dbCalls: () => dbCalls };
}

const isInternalLookup = (q: Query) => q.table === "clients" && q.filters.some((f) => f[1] === "slug");

test("loader: the admin check runs before any database use", async () => {
  const fake = fakeDb(() => {
    throw new Error("must not query");
  });
  const { d, dbCalls } = loaderDeps(fake, { requireAdmin: denied });
  await assert.rejects(getPipeline(d), { message: "NEXT_REDIRECT" });
  assert.equal(dbCalls(), 0);
});

test("loader: meetings are read only for the internal client, and linked calls aren't offered again", async () => {
  const fake = fakeDb((q) => {
    if (isInternalLookup(q)) return { data: { id: JKM, internal: true }, error: null };
    if (q.table === "clients") return { data: [{ id: CLIENT, name: "Acme IT" }], error: null };
    if (q.table === "hq_prospects" && q.columns === "meeting_id") return { data: [{ meeting_id: "m-linked" }, { meeting_id: "m-old-lost" }], error: null };
    if (q.table === "hq_prospects")
      return {
        data: [
          { id: PROSPECT, company: "Beta Ltd", stage: "call_booked", stage_changed_at: "2026-12-01T10:00:00Z", meeting_id: "m-linked", currency: "GBP", monthly_value: 1500, created_at: "2026-12-01T10:00:00Z" },
        ],
        error: null,
      };
    if (q.table === "client_meetings" && q.columns === "id, status") return { data: [{ id: "m-linked", status: "held" }], error: null };
    return {
      data: [
        { id: "m-linked", company: "Beta Ltd", contact_name: "Bob", meeting_at: "2026-12-08T10:00:00Z", status: "held" },
        { id: "m-old-lost", company: "Gamma", contact_name: "", meeting_at: "2026-12-01T10:00:00Z", status: "held" },
        { id: "m-new", company: "Delta", contact_name: "Dee", meeting_at: "2026-12-12T09:00:00Z", status: "booked" },
      ],
      error: null,
    };
  });
  const data = await getPipeline(loaderDeps(fake).d);

  const meetingQueries = fake.queries.filter((q) => q.table === "client_meetings");
  assert.equal(meetingQueries.length, 2);
  for (const q of meetingQueries) assert.deepEqual(q.filters[0], ["eq", "client_id", JKM], "every meeting query is scoped to the internal client");
  assert.deepEqual(meetingQueries.find((q) => q.columns === "id, status")?.filters[1], ["in", "id", ["m-linked"]]);
  assert.deepEqual(fake.queries.find((q) => isInternalLookup(q))?.filters, [
    ["eq", "slug", "jkm"],
    ["eq", "internal", true],
  ]);

  assert.deepEqual(data.unlinked.map((m) => m.id), ["m-new"]);
  assert.equal(data.prospects[0].meetingStatus, "held");
  assert.equal(data.prospects[0].monthlyValue, "1500");
  assert.equal(suggestCallHeld(data.prospects[0]), true);
  assert.deepEqual(data.clients, [{ id: CLIENT, name: "Acme IT" }]);
  assert.equal(data.today, "2026-12-09");

  // Open prospects, plus won/lost from the last 90 days.
  const prospectQuery = fake.queries.find((q) => q.table === "hq_prospects" && q.columns !== "meeting_id");
  assert.deepEqual(prospectQuery?.filters, [["or", "stage.in.(replied,call_booked,call_held,proposal_sent),stage_changed_at.gte.2026-09-10T10:00:00.000Z"]]);
  assert.deepEqual(fake.queries.find((q) => q.table === "clients" && !isInternalLookup(q))?.filters, [["eq", "internal", false]]);
});

test("loader: without an internal client, no meetings are read at all", async () => {
  const fake = fakeDb((q) => (isInternalLookup(q) ? none : { data: [], error: null }));
  const data = await getPipeline(loaderDeps(fake).d);
  assert.deepEqual(data.unlinked, []);
  assert.ok(!fake.queries.some((q) => q.table === "client_meetings"));
});
