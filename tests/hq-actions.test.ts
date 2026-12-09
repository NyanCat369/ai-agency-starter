import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  addTask,
  deleteTask,
  saveChecklistItem,
  saveClientAccount,
  saveFxRates,
  setTaskDone,
  updateTask,
  type HqActionDeps,
} from "../lib/hq-actions.ts";
import { getBillingOverview, getChecklist, getFxRates, getTasks, parseFxRows, type HqDeps } from "../lib/hq-data.ts";

const CLIENT = "ca000000-0000-4000-8000-0000000000ca";
const JKM = "c0000000-0000-4000-8000-00000000004b";
const TASK = "7a000000-0000-4000-8000-0000000000a7";
const PROSPECT = "e0000000-0000-4000-8000-0000000000e0";

interface Query {
  table: string;
  op: "select" | "upsert" | "insert" | "update" | "delete";
  payload?: unknown;
  options?: unknown;
  filters: [string, unknown][];
}
type Result = { data: unknown; error: unknown };

/** A scripted stand-in for the service-role client that records every query. */
function fakeDb(handler: (q: Query) => Result) {
  const queries: Query[] = [];
  const db = {
    from(table: string) {
      const q: Query = { table, op: "select", filters: [] };
      queries.push(q);
      const builder: Record<string, unknown> = {
        select: () => builder,
        upsert: (payload: unknown, options: unknown) => ((q.op = "upsert"), (q.payload = payload), (q.options = options), builder),
        insert: (payload: unknown) => ((q.op = "insert"), (q.payload = payload), builder),
        update: (payload: unknown) => ((q.op = "update"), (q.payload = payload), builder),
        delete: () => ((q.op = "delete"), builder),
        eq: (col: string, value: unknown) => (q.filters.push([col, value]), builder),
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
const payingClient = (q: Query): Result => (q.table === "clients" ? { data: { id: CLIENT, internal: false }, error: null } : none);

function deps(fake: ReturnType<typeof fakeDb>, extra: Partial<HqActionDeps> = {}) {
  let dbCalls = 0;
  const d: HqActionDeps = {
    requireAdmin: async () => ({ id: "admin" }),
    db: () => (dbCalls++, fake.db as unknown as ReturnType<HqActionDeps["db"]>),
    ...extra,
  };
  return { d, dbCalls: () => dbCalls };
}

const denied = async () => {
  throw Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login?error=forbidden;307;" });
};

const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};

const BILLING = {
  clientId: CLIENT,
  plan: " Growth ",
  monthlyFee: "1500.00",
  currency: "GBP",
  setupFee: "500",
  setupFeeDueOn: "2026-12-15",
  setupFeePaidOn: "",
  startDate: "2026-12-01",
  minTermEnd: "2027-06-01",
  status: "active",
  endsOn: "",
  notes: "Paid by card",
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
const OPERATIONS = [
  ["saveFxRates", saveFxRates, { usd: "0.92", gbp: "1.17" }],
  ["saveClientAccount", saveClientAccount, BILLING],
  ["addTask", addTask, { title: "Call Acme", dueOn: "", clientId: "", prospectId: "" }],
  ["updateTask", updateTask, { id: TASK, title: "Call Acme", dueOn: "" }],
  ["setTaskDone", setTaskDone, { id: TASK, done: "true" }],
  ["deleteTask", deleteTask, { id: TASK }],
  ["saveChecklistItem", saveChecklistItem, { key: "domain", doneOn: "", note: "" }],
] as const;

test("every HQ operation refuses a non-admin before creating the service-role client", async () => {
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

test("each HQ operation's first statement is the admin check", () => {
  const source = readFileSync(new URL("../lib/hq-actions.ts", import.meta.url), "utf8");
  for (const [name] of OPERATIONS) {
    assert.match(source, new RegExp(`export async function ${name}\\(deps: HqActionDeps, form: FormData\\): Promise<HqActionState> \\{\\n  await deps\\.requireAdmin\\(\\);`), name);
  }
});

test("the Server Actions use requireDashboardUser and the service-role client", () => {
  for (const [file, call] of [
    ["../app/dashboard/settings/actions.ts", "saveFxRates(HQ, form)"],
    ["../app/dashboard/clients/actions.ts", "saveClientAccount(HQ, form)"],
    ["../app/dashboard/tasks/actions.ts", "addTask(HQ, form)"],
    ["../app/dashboard/tasks/actions.ts", "updateTask(HQ, form)"],
    ["../app/dashboard/tasks/actions.ts", "setTaskDone(HQ, form)"],
    ["../app/dashboard/tasks/actions.ts", "deleteTask(HQ, form)"],
    ["../app/dashboard/checklist/actions.ts", "saveChecklistItem(HQ, form)"],
  ]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(source, /^"use server";/, file);
    assert.match(source, /const HQ: HqActionDeps = \{ requireAdmin: requireDashboardUser, db: getSupabaseAdmin \};/, file);
    assert.ok(source.includes(call), `${file} calls ${call}`);
  }
});

// ---------------------------------------------------------------------------
// Exchange rates
// ---------------------------------------------------------------------------
test("rates: saves USD and GBP as exact strings; EUR is never written", async () => {
  const fake = fakeDb(() => none);
  const result = await saveFxRates(deps(fake).d, form({ usd: " 0.923456 ", gbp: "1.17", eur: "5" }));
  assert.deepEqual(result, { status: "ok", message: "Rates saved." });
  assert.equal(fake.queries.length, 1);
  assert.deepEqual(fake.queries[0], {
    table: "hq_fx_rates",
    op: "upsert",
    payload: [
      { currency: "USD", eur_per_unit: "0.923456" },
      { currency: "GBP", eur_per_unit: "1.17" },
    ],
    options: { onConflict: "currency" },
    filters: [],
  });
});

test("rates: zero, negative, too precise or malformed values are refused before any database use", async () => {
  for (const bad of ["0", "0.000000", "-0.9", "1.1234567", "abc", "", "1e3", "1,17", "1234567"]) {
    const fake = fakeDb(() => none);
    const { d, dbCalls } = deps(fake);
    const result = await saveFxRates(d, form({ usd: bad, gbp: "1.17" }));
    assert.equal(result.status, "error", bad);
    assert.deepEqual((result as { values?: Record<string, string> }).values, { usd: bad, gbp: "1.17" }, bad);
    assert.equal(dbCalls(), 0, bad);
  }
});

test("rates: a database error is reported without saving silently", async () => {
  const fake = fakeDb(() => ({ data: null, error: { code: "42501", message: "denied" } }));
  const result = await saveFxRates(deps(fake).d, form({ usd: "0.92", gbp: "1.17" }));
  assert.equal(result.status, "error");
  assert.equal(logged.length, 1);
});

// ---------------------------------------------------------------------------
// Client billing
// ---------------------------------------------------------------------------
test("billing: saves the validated row for a paying client", async () => {
  const fake = fakeDb(payingClient);
  const result = await saveClientAccount(deps(fake).d, form(BILLING));
  assert.deepEqual(result, { status: "ok", message: "Billing saved." });
  assert.deepEqual(fake.queries[0], { table: "clients", op: "select", filters: [["id", CLIENT]] });
  assert.deepEqual(fake.queries[1], {
    table: "hq_client_accounts",
    op: "upsert",
    payload: {
      client_id: CLIENT,
      plan: "Growth",
      monthly_fee: "1500.00",
      currency: "GBP",
      setup_fee: "500",
      setup_fee_due_on: "2026-12-15",
      setup_fee_paid_on: null,
      start_date: "2026-12-01",
      min_term_end: "2027-06-01",
      status: "active",
      ends_on: null,
      notes: "Paid by card",
    },
    options: { onConflict: "client_id" },
    filters: [],
  });
});

test("billing: an empty minimum term end defaults to start + 3 months", async () => {
  for (const [start, expected] of [
    ["2026-12-01", "2027-03-01"],
    ["2026-11-30", "2027-02-28"],
  ]) {
    const fake = fakeDb(payingClient);
    await saveClientAccount(deps(fake).d, form({ ...BILLING, startDate: start, minTermEnd: "" }));
    assert.equal((fake.queries[1].payload as Record<string, unknown>).min_term_end, expected, start);
  }
  // No start date, no default.
  const fake = fakeDb(payingClient);
  await saveClientAccount(deps(fake).d, form({ ...BILLING, startDate: "", minTermEnd: "" }));
  assert.equal((fake.queries[1].payload as Record<string, unknown>).min_term_end, null);
});

test("billing: an empty setup fee is 0", async () => {
  const fake = fakeDb(payingClient);
  await saveClientAccount(deps(fake).d, form({ ...BILLING, setupFee: "" }));
  assert.equal((fake.queries[1].payload as Record<string, unknown>).setup_fee, "0");
});

test("billing: JKM's internal client is refused before anything is written", async () => {
  const fake = fakeDb((q) => (q.table === "clients" ? { data: { id: JKM, internal: true }, error: null } : none));
  const result = await saveClientAccount(deps(fake).d, form({ ...BILLING, clientId: JKM }));
  assert.equal(result.status, "error");
  assert.equal((result as { message: string }).message, "JKM's internal client can't have a billing record.");
  assert.ok(!fake.queries.some((q) => q.op === "upsert"));
});

test("billing: a client row without a readable internal flag is refused too", async () => {
  const fake = fakeDb((q) => (q.table === "clients" ? { data: { id: CLIENT }, error: null } : none));
  assert.equal((await saveClientAccount(deps(fake).d, form(BILLING))).status, "error");
  assert.ok(!fake.queries.some((q) => q.op === "upsert"));
});

test("billing: an unknown client, or a failed lookup, writes nothing", async () => {
  const missing = fakeDb(() => none);
  assert.deepEqual(await saveClientAccount(deps(missing).d, form(BILLING)), {
    status: "error",
    message: "That client no longer exists.",
    values: BILLING,
  });
  const broken = fakeDb(() => ({ data: null, error: { message: "boom" } }));
  assert.equal((await saveClientAccount(deps(broken).d, form(BILLING))).status, "error");
  assert.ok(![...missing.queries, ...broken.queries].some((q) => q.op === "upsert"));
});

test("billing: invalid input is refused before any database use, and echoed back", async () => {
  const cases: Record<string, string>[] = [
    { clientId: "not-a-uuid" },
    { clientId: "" },
    { monthlyFee: "-5" },
    { monthlyFee: "1.234" },
    { monthlyFee: "123456789" },
    { monthlyFee: "" },
    { monthlyFee: "1,500" },
    { setupFee: "-1" },
    { currency: "CHF" },
    { currency: "eur" },
    { status: "deleted" },
    { setupFeeDueOn: "2026-02-30" },
    { startDate: "01/12/2026" },
    { endsOn: "2026-13-01" },
    { plan: "x".repeat(121) },
    { notes: "x".repeat(4001) },
    { minTermEnd: "2026-11-30" }, // before the start date
    { endsOn: "2026-11-01" }, // before the start date
  ];
  for (const change of cases) {
    const fake = fakeDb(payingClient);
    const { d, dbCalls } = deps(fake);
    const values = { ...BILLING, ...change };
    const result = await saveClientAccount(d, form(values));
    assert.equal(result.status, "error", JSON.stringify(change));
    assert.deepEqual((result as { values?: unknown }).values, values, JSON.stringify(change));
    assert.equal(dbCalls(), 0, JSON.stringify(change));
  }
});

test("billing: date-order errors say what is wrong", async () => {
  const fake = fakeDb(payingClient);
  const term = await saveClientAccount(deps(fake).d, form({ ...BILLING, minTermEnd: "2026-11-30" }));
  assert.equal((term as { message: string }).message, "The minimum term can't end before the start date.");
  const ends = await saveClientAccount(deps(fake).d, form({ ...BILLING, endsOn: "2026-11-01" }));
  assert.equal((ends as { message: string }).message, "The end date can't be before the start date.");
});

test("billing: missing fields are refused too", async () => {
  const fake = fakeDb(payingClient);
  const { d, dbCalls } = deps(fake);
  assert.equal((await saveClientAccount(d, new FormData())).status, "error");
  assert.equal(dbCalls(), 0);
});

// ---------------------------------------------------------------------------
// Loaders
// ---------------------------------------------------------------------------
function loaderDeps(fake: ReturnType<typeof fakeDb>, extra: Partial<HqDeps> = {}) {
  let dbCalls = 0;
  const d: HqDeps = {
    requireAdmin: async () => ({ id: "admin" }),
    db: () => (dbCalls++, fake.db as unknown as ReturnType<HqDeps["db"]>),
    ...extra,
  };
  return { d, dbCalls: () => dbCalls };
}

test("loaders: billing and rates check the admin before any database use", async () => {
  for (const [name, load] of [
    ["getBillingOverview", getBillingOverview],
    ["getFxRates", getFxRates],
  ] as const) {
    const fake = fakeDb(() => {
      throw new Error("must not query");
    });
    const { d, dbCalls } = loaderDeps(fake, { requireAdmin: denied });
    await assert.rejects(load(d), { message: "NEXT_REDIRECT" }, name);
    assert.equal(dbCalls(), 0, name);
  }
});

test("loaders: the billing overview leaves out the internal client and joins accounts by client", async () => {
  const fake = fakeDb((q) =>
    q.table === "clients"
      ? { data: [{ id: CLIENT, slug: "acme-it", name: "Acme IT", active: true }], error: null }
      : {
          data: [
            { client_id: CLIENT, plan: "Growth", monthly_fee: 1500, currency: "GBP", setup_fee: 0, setup_fee_due_on: null, setup_fee_paid_on: null, start_date: "2026-12-01", min_term_end: "2027-03-01", status: "active", ends_on: null, notes: "" },
            { client_id: JKM, plan: "x", monthly_fee: 1, currency: "EUR", setup_fee: 0, status: "active" },
          ],
          error: null,
        },
  );
  const rows = await getBillingOverview(loaderDeps(fake).d);
  assert.deepEqual(fake.queries.find((q) => q.table === "clients")?.filters, [["internal", false]]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].client.slug, "acme-it");
  assert.equal(rows[0].account?.monthlyFee, "1500");
  assert.equal(rows[0].account?.currency, "GBP");
  assert.equal(rows[0].account?.setupFeeDueOn, null);
});

test("loaders: rates keep what is stored, and the oldest update is null while one is missing", () => {
  const both = parseFxRows([
    { currency: "EUR", eur_per_unit: 1, updated_at: "2026-01-01T00:00:00Z" },
    { currency: "USD", eur_per_unit: 0.923456, updated_at: "2026-12-01T10:00:00Z" },
    { currency: "GBP", eur_per_unit: "1.17", updated_at: "2026-11-20T10:00:00Z" },
  ]);
  assert.deepEqual(both.rates, { USD: 0.923456, GBP: "1.17", EUR: 1 });
  assert.equal(both.oldestUpdate, "2026-11-20T10:00:00Z");
  assert.deepEqual(both.editable.map((e) => e.currency), ["USD", "GBP"]);

  const onlyEur = parseFxRows([{ currency: "EUR", eur_per_unit: 1, updated_at: "2026-01-01T00:00:00Z" }]);
  assert.deepEqual(onlyEur.rates, { EUR: 1 });
  assert.equal(onlyEur.oldestUpdate, null);
  assert.deepEqual(onlyEur.editable, [
    { currency: "USD", eurPerUnit: "", updatedAt: null },
    { currency: "GBP", eurPerUnit: "", updatedAt: null },
  ]);
});

test("billing: dates can be typed day first", async () => {
  const fake = fakeDb(payingClient);
  await saveClientAccount(deps(fake).d, form({ ...BILLING, startDate: "1.12.2026", minTermEnd: "", setupFeeDueOn: "15.12.2026" }));
  const payload = fake.queries[1].payload as Record<string, unknown>;
  assert.equal(payload.start_date, "2026-12-01");
  assert.equal(payload.min_term_end, "2027-03-01");
  assert.equal(payload.setup_fee_due_on, "2026-12-15");
});

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------
const TASK_FORM = { title: "  Send proposal  ", dueOn: "9.12.2026", clientId: "", prospectId: "" };

test("tasks: adds a task with a trimmed title and a day-first due date", async () => {
  const fake = fakeDb(() => none);
  assert.deepEqual(await addTask(deps(fake).d, form(TASK_FORM)), { status: "ok", message: "Task added." });
  assert.deepEqual(fake.queries, [
    { table: "hq_tasks", op: "insert", payload: { title: "Send proposal", due_on: "2026-12-09", client_id: null, prospect_id: null }, filters: [] },
  ]);
});

test("tasks: a client link is checked, and JKM's internal client is refused before anything is written", async () => {
  const paying = fakeDb(payingClient);
  assert.equal((await addTask(deps(paying).d, form({ ...TASK_FORM, clientId: CLIENT }))).status, "ok");
  assert.deepEqual(paying.queries[0], { table: "clients", op: "select", filters: [["id", CLIENT]] });
  assert.equal((paying.queries[1].payload as Record<string, unknown>).client_id, CLIENT);

  for (const row of [{ id: JKM, internal: true }, { id: JKM }]) {
    const fake = fakeDb((q) => (q.table === "clients" ? { data: row, error: null } : none));
    const result = await addTask(deps(fake).d, form({ ...TASK_FORM, clientId: JKM }));
    assert.equal(result.status, "error", JSON.stringify(row));
    assert.equal((result as { message: string }).message, "A task can't be linked to JKM's internal client.");
    assert.ok(!fake.queries.some((q) => q.op === "insert"), JSON.stringify(row));
  }

  const missing = fakeDb(() => none);
  assert.equal(((await addTask(deps(missing).d, form({ ...TASK_FORM, clientId: CLIENT }))) as { message: string }).message, "That client no longer exists.");
  assert.ok(!missing.queries.some((q) => q.op === "insert"));
});

test("tasks: a prospect link is checked", async () => {
  const found = fakeDb((q) => (q.table === "hq_prospects" ? { data: { id: PROSPECT }, error: null } : none));
  assert.equal((await addTask(deps(found).d, form({ ...TASK_FORM, prospectId: PROSPECT }))).status, "ok");
  assert.deepEqual(found.queries[0], { table: "hq_prospects", op: "select", filters: [["id", PROSPECT]] });
  assert.equal((found.queries[1].payload as Record<string, unknown>).prospect_id, PROSPECT);

  const missing = fakeDb(() => none);
  assert.equal(((await addTask(deps(missing).d, form({ ...TASK_FORM, prospectId: PROSPECT }))) as { message: string }).message, "That prospect no longer exists.");
  assert.ok(!missing.queries.some((q) => q.op === "insert"));
});

test("tasks: a client AND a prospect is refused before any database use", async () => {
  const fake = fakeDb(payingClient);
  const { d, dbCalls } = deps(fake);
  const values = { ...TASK_FORM, clientId: CLIENT, prospectId: PROSPECT };
  assert.deepEqual(await addTask(d, form(values)), { status: "error", message: "Link the task to a client or a prospect, not both.", values });
  assert.equal(dbCalls(), 0);
});

test("tasks: invalid input is refused before any database use, and echoed back", async () => {
  const cases: Record<string, string>[] = [
    { title: "" },
    { title: "   " },
    { title: "x".repeat(201) },
    { dueOn: "30.02.2026" },
    { dueOn: "12/09/2026" },
    { dueOn: "2026-02-30" },
    { dueOn: "9.12.26" },
    { clientId: "not-a-uuid" },
    { prospectId: "42" },
  ];
  for (const change of cases) {
    const fake = fakeDb(payingClient);
    const { d, dbCalls } = deps(fake);
    const values = { ...TASK_FORM, ...change };
    const result = await addTask(d, form(values));
    assert.equal(result.status, "error", JSON.stringify(change));
    assert.deepEqual((result as { values?: unknown }).values, values, JSON.stringify(change));
    assert.equal(dbCalls(), 0, JSON.stringify(change));
  }
  // 200 characters is fine.
  assert.equal((await addTask(deps(fakeDb(() => none)).d, form({ ...TASK_FORM, title: "x".repeat(200) }))).status, "ok");
});

test("tasks: edit saves the title and due date of that task only", async () => {
  const fake = fakeDb(() => ({ data: [{ id: TASK }], error: null }));
  assert.equal((await updateTask(deps(fake).d, form({ id: TASK, title: "New title", dueOn: "" }))).status, "ok");
  assert.deepEqual(fake.queries, [{ table: "hq_tasks", op: "update", payload: { title: "New title", due_on: null }, filters: [["id", TASK]] }]);

  const gone = fakeDb(() => ({ data: [], error: null }));
  assert.equal(((await updateTask(deps(gone).d, form({ id: TASK, title: "x", dueOn: "" }))) as { message: string }).message, "That task no longer exists.");

  const { d, dbCalls } = deps(fakeDb(() => none));
  assert.equal((await updateTask(d, form({ id: "nope", title: "x", dueOn: "" }))).status, "error");
  assert.equal((await updateTask(d, form({ id: TASK, title: "", dueOn: "" }))).status, "error");
  assert.equal(dbCalls(), 0);
});

test("tasks: done stamps the time, undo clears it", async () => {
  const now = new Date("2026-12-09T13:30:00Z");
  const fake = fakeDb(() => ({ data: [{ id: TASK }], error: null }));
  assert.deepEqual(await setTaskDone(deps(fake, { now: () => now }).d, form({ id: TASK, done: "true" })), { status: "ok", message: "Task done." });
  assert.deepEqual(await setTaskDone(deps(fake, { now: () => now }).d, form({ id: TASK, done: "false" })), { status: "ok", message: "Task reopened." });
  assert.deepEqual(
    fake.queries.map((q) => [q.op, q.payload, q.filters]),
    [
      ["update", { done_at: "2026-12-09T13:30:00.000Z" }, [["id", TASK]]],
      ["update", { done_at: null }, [["id", TASK]]],
    ],
  );
  const { d, dbCalls } = deps(fakeDb(() => none));
  assert.equal((await setTaskDone(d, form({ id: TASK, done: "yes" }))).status, "error");
  assert.equal(dbCalls(), 0);
});

test("tasks: delete removes that task only, and says if it was already gone", async () => {
  const fake = fakeDb(() => ({ data: [{ id: TASK }], error: null }));
  assert.equal((await deleteTask(deps(fake).d, form({ id: TASK }))).status, "ok");
  assert.deepEqual(fake.queries, [{ table: "hq_tasks", op: "delete", filters: [["id", TASK]] }]);
  const gone = fakeDb(() => ({ data: [], error: null }));
  assert.equal(((await deleteTask(deps(gone).d, form({ id: TASK }))) as { message: string }).message, "That task no longer exists.");
  const { d, dbCalls } = deps(fakeDb(() => none));
  assert.equal((await deleteTask(d, form({ id: "*" }))).status, "error");
  assert.equal(dbCalls(), 0);
});

// ---------------------------------------------------------------------------
// Checklist
// ---------------------------------------------------------------------------
test("checklist: saves done-on (day first) and the note for that key; empty means open", async () => {
  const fake = fakeDb(() => ({ data: [{ key: "domain" }], error: null }));
  assert.equal((await saveChecklistItem(deps(fake).d, form({ key: "domain", doneOn: "1.11.2026", note: " jkmgrowth.com " }))).status, "ok");
  assert.equal((await saveChecklistItem(deps(fake).d, form({ key: "domain", doneOn: "", note: "" }))).status, "ok");
  assert.deepEqual(
    fake.queries.map((q) => [q.table, q.op, q.payload, q.filters]),
    [
      ["hq_checklist", "update", { done_on: "2026-11-01", note: "jkmgrowth.com" }, [["key", "domain"]]],
      ["hq_checklist", "update", { done_on: null, note: "" }, [["key", "domain"]]],
    ],
  );
});

test("checklist: invalid input is refused before any database use; unknown keys aren't created", async () => {
  for (const values of [
    { key: "domain", doneOn: "31.04.2026", note: "" },
    { key: "domain", doneOn: "", note: "x".repeat(501) },
    { key: "Domain!", doneOn: "", note: "" },
    { key: "", doneOn: "", note: "" },
  ]) {
    const { d, dbCalls } = deps(fakeDb(() => none));
    const result = await saveChecklistItem(d, form(values));
    assert.equal(result.status, "error", JSON.stringify(values));
    assert.equal(dbCalls(), 0, JSON.stringify(values));
  }
  assert.equal((await saveChecklistItem(deps(fakeDb(() => ({ data: [{ key: "domain" }], error: null }))).d, form({ key: "domain", doneOn: "", note: "x".repeat(500) }))).status, "ok");
  const unknown = fakeDb(() => ({ data: [], error: null }));
  assert.equal(((await saveChecklistItem(deps(unknown).d, form({ key: "new_item", doneOn: "", note: "" }))) as { message: string }).message, "That checklist item no longer exists.");
  assert.ok(!unknown.queries.some((q) => q.op === "insert" || q.op === "upsert"));
});

// ---------------------------------------------------------------------------
// Task and checklist loaders
// ---------------------------------------------------------------------------
test("loaders: tasks and checklist check the admin before any database use", async () => {
  for (const [name, load] of [
    ["getTasks", getTasks],
    ["getChecklist", getChecklist],
  ] as const) {
    const fake = fakeDb(() => {
      throw new Error("must not query");
    });
    const { d, dbCalls } = loaderDeps(fake, { requireAdmin: denied });
    await assert.rejects(load(d), { message: "NEXT_REDIRECT" }, name);
    assert.equal(dbCalls(), 0, name);
  }
});

test("loaders: tasks are open or done in the last 30 days, sorted, with non-internal link names", async () => {
  const now = new Date("2026-12-08T23:30:00Z"); // 9 Dec in Ljubljana
  const fake = fakeDb((q) => {
    if (q.table === "hq_tasks")
      return {
        data: [
          { id: "t1", title: "Later", due_on: "2026-12-20", done_at: null, client_id: CLIENT, prospect_id: null, created_at: "2026-12-01T10:00:00Z" },
          { id: "t2", title: "Late", due_on: "2026-12-08", done_at: null, client_id: null, prospect_id: PROSPECT, created_at: "2026-12-01T10:00:00Z" },
          { id: "t3", title: "Done", due_on: null, done_at: "2026-12-05T10:00:00Z", client_id: JKM, prospect_id: null, created_at: "2026-12-01T10:00:00Z" },
        ],
        error: null,
      };
    if (q.table === "clients") return { data: [{ id: CLIENT, name: "Acme IT" }], error: null };
    return {
      data: [
        { id: PROSPECT, company: "Beta Ltd", stage: "replied" },
        { id: "lost-prospect", company: "Gamma GmbH", stage: "lost" },
      ],
      error: null,
    };
  });
  const lists = await getTasks(loaderDeps(fake, { now: () => now }).d);
  assert.equal(lists.today, "2026-12-09");
  assert.deepEqual(lists.open.map((t) => [t.id, t.bucket, t.linkKind, t.linkName]), [
    ["t2", "overdue", "prospect", "Beta Ltd"],
    ["t1", "upcoming", "client", "Acme IT"],
  ]);
  // A link to a client not in the non-internal list shows no name.
  assert.deepEqual(lists.done.map((t) => [t.id, t.linkName]), [["t3", null]]);
  assert.deepEqual(lists.clients, [{ id: CLIENT, name: "Acme IT" }]);
  // Only open prospects can be picked for new tasks.
  assert.deepEqual(lists.prospects, [{ id: PROSPECT, name: "Beta Ltd" }]);
  assert.deepEqual(fake.queries.find((q) => q.table === "hq_tasks")?.filters, [["or", "done_at.is.null,done_at.gte.2026-11-08T23:30:00.000Z"]]);
  assert.deepEqual(fake.queries.find((q) => q.table === "clients")?.filters, [["internal", false]]);
});

test("loaders: the checklist keeps the stored rows", async () => {
  const fake = fakeDb(() => ({ data: [{ key: "domain", label: "Domain", sort: 10, done_on: "2026-11-01", note: "x" }], error: null }));
  assert.deepEqual(await getChecklist(loaderDeps(fake).d), [{ key: "domain", label: "Domain", sort: 10, doneOn: "2026-11-01", note: "x" }]);
});
