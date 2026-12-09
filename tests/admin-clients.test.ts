import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  addClientMember,
  createClientRecord,
  generateSyncToken,
  hashSyncToken,
  removeClientMember,
  rotateInternalSyncToken,
  rotateSyncToken,
  setClientActive,
  type AdminDeps,
} from "../lib/admin-clients.ts";
import { loadActiveClients, loadClientsForAdmin, resolveSelectedClient } from "../lib/admin-portal-data.ts";

const CLIENT_A = "ca000000-0000-4000-8000-0000000000ca";
const CLIENT_B = "cb000000-0000-4000-8000-0000000000cb";
const JKM = "c0000000-0000-4000-8000-00000000004b";
const USER = "a0000000-0000-4000-8000-00000000000a";
const NEW_USER = "b0000000-0000-4000-8000-00000000000b";
const ADMINS = ["admin@jkm.example"];

// ---------------------------------------------------------------------------
// A scripted stand-in for the service-role client
// ---------------------------------------------------------------------------
interface Query {
  table: string;
  op: "select" | "insert" | "update" | "delete" | "upsert";
  payload?: unknown;
  options?: unknown;
  filters: [string, unknown][];
}
type Result = { data: unknown; error: unknown };
type Handler = (q: Query) => Result;

function fakeDb(handler: Handler, auth: Partial<Record<"createUser" | "listUsers" | "deleteUser", (...args: unknown[]) => Result>> = {}) {
  const queries: Query[] = [];
  const authCalls: [string, ...unknown[]][] = [];
  const db = {
    from(table: string) {
      const q: Query = { table, op: "select", filters: [] };
      queries.push(q);
      const builder: Record<string, unknown> = {
        select: () => builder,
        insert: (payload: unknown) => ((q.op = "insert"), (q.payload = payload), builder),
        update: (payload: unknown) => ((q.op = "update"), (q.payload = payload), builder),
        delete: () => ((q.op = "delete"), builder),
        upsert: (payload: unknown, options: unknown) => ((q.op = "upsert"), (q.payload = payload), (q.options = options), builder),
        eq: (col: string, value: unknown) => (q.filters.push([col, value]), builder),
        order: () => builder,
        limit: () => builder,
        maybeSingle: async () => handler(q),
        then: (resolve: (v: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve().then(() => handler(q)).then(resolve, reject),
      };
      return builder;
    },
    auth: {
      admin: Object.fromEntries(
        (["createUser", "listUsers", "deleteUser"] as const).map((name) => [
          name,
          async (...args: unknown[]) => {
            authCalls.push([name, ...args]);
            const fn = auth[name];
            if (!fn) throw new Error(`unexpected auth.admin.${name}`);
            return fn(...args);
          },
        ]),
      ),
    },
  };
  return { db, queries, authCalls };
}

const none: Result = { data: null, error: null };

function deps(fake: ReturnType<typeof fakeDb>, extra: Partial<AdminDeps> = {}) {
  let dbCalls = 0;
  const d: AdminDeps = {
    requireAdmin: async () => ({ id: "admin" }),
    db: () => (dbCalls++, fake.db as unknown as ReturnType<AdminDeps["db"]>),
    allowed: ADMINS,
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
// Every operation refuses a non-admin before touching the service-role client
// ---------------------------------------------------------------------------
const OPERATIONS = [
  ["createClientRecord", createClientRecord, { name: "Acme IT", slug: "acme-it" }],
  ["setClientActive", setClientActive, { clientId: CLIENT_A, active: "false" }],
  ["addClientMember", addClientMember, { clientId: CLIENT_A, email: "it@acme.example" }],
  ["removeClientMember", removeClientMember, { clientId: CLIENT_A, userId: USER }],
  ["rotateSyncToken", rotateSyncToken, { clientId: CLIENT_A }],
] as const;

test("every operation refuses a non-admin before creating the service-role client", async () => {
  for (const [name, op, values] of OPERATIONS) {
    const fake = fakeDb(() => {
      throw new Error("must not query");
    });
    const { d, dbCalls } = deps(fake, {
      requireAdmin: async () => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login?error=forbidden;307;" });
      },
    });
    await assert.rejects(op(d, form(values)), { message: "NEXT_REDIRECT" }, name);
    assert.equal(dbCalls(), 0, name);
    assert.deepEqual(fake.queries, [], name);
    assert.deepEqual(fake.authCalls, [], name);
  }
});

test("each operation's first statement is the admin check", () => {
  const source = readFileSync(new URL("../lib/admin-clients.ts", import.meta.url), "utf8");
  for (const [name] of OPERATIONS) {
    assert.match(source, new RegExp(`export async function ${name}\\(deps: AdminDeps, form: FormData\\): Promise<AdminActionState> \\{\\n  await deps\\.requireAdmin\\(\\);`), name);
  }
});

test("the Server Actions use requireDashboardUser and the service-role client, nothing else", () => {
  const source = readFileSync(new URL("../app/dashboard/clients/actions.ts", import.meta.url), "utf8");
  assert.match(source, /^"use server";/);
  assert.match(source, /const ADMIN: AdminDeps = \{ requireAdmin: requireDashboardUser, db: getSupabaseAdmin \};/);
  const exported = [...source.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]);
  assert.deepEqual(exported, ["createClientAction", "setClientActiveAction", "addMemberAction", "removeMemberAction", "rotateSyncTokenAction", "saveClientAccountAction"]);
  assert.equal((source.match(/\(ADMIN, form\)/g) ?? []).length, 5);
  assert.match(source, /const HQ: HqActionDeps = \{ requireAdmin: requireDashboardUser, db: getSupabaseAdmin \};/);
  assert.equal((source.match(/\(HQ, form\)/g) ?? []).length, 1);
});

// ---------------------------------------------------------------------------
// Input validation: bad input is rejected before the service-role client is used
// ---------------------------------------------------------------------------
test("input validation rejects bad values without touching the database", async () => {
  const cases: [string, (d: AdminDeps, f: FormData) => Promise<unknown>, Record<string, string>][] = [
    ...["Acme", "a", "a".repeat(41), "acme it", "acme_it", "../acme", "acmé", "", " "].map(
      (slug) => ["createClientRecord", createClientRecord, { name: "Acme", slug }] as [string, typeof createClientRecord, Record<string, string>],
    ),
    ["createClientRecord", createClientRecord, { name: "  ", slug: "acme" }],
    ["createClientRecord", createClientRecord, { name: "x".repeat(121), slug: "acme" }],
    ["setClientActive", setClientActive, { clientId: "not-a-uuid", active: "true" }],
    ["setClientActive", setClientActive, { clientId: CLIENT_A, active: "yes" }],
    ["addClientMember", addClientMember, { clientId: CLIENT_A, email: "not-an-email" }],
    ["addClientMember", addClientMember, { clientId: "1; drop table clients", email: "it@acme.example" }],
    ["removeClientMember", removeClientMember, { clientId: CLIENT_A, userId: "someone" }],
    ["rotateSyncToken", rotateSyncToken, { clientId: "" }],
  ];
  for (const [name, op, values] of cases) {
    const fake = fakeDb(() => {
      throw new Error("must not query");
    });
    const { d, dbCalls } = deps(fake);
    const result = (await op(d, form(values))) as { status: string };
    assert.equal(result.status, "error", `${name} ${JSON.stringify(values)}`);
    assert.equal(dbCalls(), 0, `${name} ${JSON.stringify(values)}`);
  }
});

test("missing form fields are rejected too", async () => {
  const fake = fakeDb(() => none);
  const { d, dbCalls } = deps(fake);
  for (const [, op] of OPERATIONS) {
    assert.equal(((await op(d, new FormData())) as { status: string }).status, "error");
  }
  assert.equal(dbCalls(), 0);
});

// ---------------------------------------------------------------------------
// Create client
// ---------------------------------------------------------------------------
test("create client: inserts the trimmed name and slug", async () => {
  const fake = fakeDb(() => none);
  const result = await createClientRecord(deps(fake).d, form({ name: "  Acme IT Ltd ", slug: "acme-it" }));
  assert.deepEqual(result, { status: "ok", message: "Created Acme IT Ltd." });
  const insert = fake.queries.find((q) => q.op === "insert");
  assert.deepEqual(insert?.payload, { name: "Acme IT Ltd", slug: "acme-it" });
});

test("create client: a slug that is already used is refused", async () => {
  const fake = fakeDb((q) => (q.op === "select" ? { data: { id: CLIENT_B }, error: null } : none));
  const result = await createClientRecord(deps(fake).d, form({ name: "Acme", slug: "acme-it" }));
  assert.deepEqual(result, { status: "error", message: 'The slug "acme-it" is already used by another client.' });
  assert.ok(!fake.queries.some((q) => q.op === "insert"));
});

test("create client: a unique-violation race on insert is reported as a used slug", async () => {
  const fake = fakeDb((q) => (q.op === "insert" ? { data: null, error: { code: "23505", message: "duplicate key" } } : none));
  const result = await createClientRecord(deps(fake).d, form({ name: "Acme", slug: "acme-it" }));
  assert.equal(result.status, "error");
  assert.match((result as { message: string }).message, /already used/);
});

test("create client: the internal slug jkm is reserved, before any database use", async () => {
  const fake = fakeDb(() => none);
  const { d, dbCalls } = deps(fake);
  const result = await createClientRecord(d, form({ name: "JKM", slug: "jkm" }));
  assert.deepEqual(result, { status: "error", message: 'The slug "jkm" is reserved.' });
  assert.equal(dbCalls(), 0);
  assert.deepEqual(fake.queries, []);
});

test("create client: slugs that merely contain jkm are still allowed", async () => {
  const fake = fakeDb(() => none);
  const result = await createClientRecord(deps(fake).d, form({ name: "JKM Labs", slug: "jkm-labs" }));
  assert.equal(result.status, "ok");
});

// ---------------------------------------------------------------------------
// Activate / deactivate
// ---------------------------------------------------------------------------
test("set active: updates the right client and reports a missing one", async () => {
  const fake = fakeDb(() => ({ data: [{ id: CLIENT_A }], error: null }));
  assert.equal((await setClientActive(deps(fake).d, form({ clientId: CLIENT_A, active: "false" }))).status, "ok");
  assert.deepEqual(fake.queries[0], { table: "clients", op: "update", payload: { active: false }, filters: [["id", CLIENT_A]] });

  const missing = fakeDb(() => ({ data: [], error: null }));
  assert.deepEqual(await setClientActive(deps(missing).d, form({ clientId: CLIENT_A, active: "true" })), {
    status: "error",
    message: "That client no longer exists.",
  });
});

// ---------------------------------------------------------------------------
// Add member
// ---------------------------------------------------------------------------
const clientFound = (q: Query) => q.table === "clients" && q.op === "select";

test("add member: admin emails are refused before anything else", async () => {
  const fake = fakeDb(() => none);
  const { d, dbCalls } = deps(fake);
  for (const email of ["admin@jkm.example", "  ADMIN@jkm.example "]) {
    const result = await addClientMember(d, form({ clientId: CLIENT_A, email }));
    assert.equal(result.status, "error");
    assert.match((result as { message: string }).message, /admin/);
  }
  assert.equal(dbCalls(), 0);
  assert.deepEqual(fake.authCalls, []);
});

test("add member: a new address is created with email_confirm and added", async () => {
  const fake = fakeDb((q) => (clientFound(q) ? { data: { id: CLIENT_A }, error: null } : none), {
    createUser: () => ({ data: { user: { id: NEW_USER } }, error: null }),
  });
  const result = await addClientMember(deps(fake).d, form({ clientId: CLIENT_A, email: " New@Client.example " }));
  assert.equal(result.status, "ok");
  assert.deepEqual(fake.authCalls, [["createUser", { email: "new@client.example", email_confirm: true }]]);
  assert.deepEqual(fake.queries.find((q) => q.op === "insert")?.payload, { client_id: CLIENT_A, user_id: NEW_USER });
});

test("add member: an existing user who belongs to another client is refused", async () => {
  const fake = fakeDb(
    (q) => {
      if (clientFound(q)) return { data: { id: CLIENT_A }, error: null };
      if (q.table === "client_members" && q.op === "select") return { data: { client_id: CLIENT_B }, error: null };
      return none;
    },
    {
      createUser: () => ({ data: { user: null }, error: { code: "email_exists", status: 422 } }),
      listUsers: () => ({ data: { users: [{ id: USER, email: "it@acme.example" }] }, error: null }),
    },
  );
  const result = await addClientMember(deps(fake).d, form({ clientId: CLIENT_A, email: "it@acme.example" }));
  assert.deepEqual(result, { status: "error", message: "it@acme.example is already a member of another client. Remove them there first." });
  assert.ok(!fake.queries.some((q) => q.op === "insert"));
  assert.ok(!fake.authCalls.some(([name]) => name === "deleteUser"), "an existing user must never be deleted");
});

test("add member: an existing member of the same client gets a clear message", async () => {
  const fake = fakeDb(
    (q) => {
      if (clientFound(q)) return { data: { id: CLIENT_A }, error: null };
      if (q.table === "client_members") return { data: { client_id: CLIENT_A }, error: null };
      return none;
    },
    {
      createUser: () => ({ data: { user: null }, error: { code: "email_exists" } }),
      listUsers: () => ({ data: { users: [{ id: USER, email: "it@acme.example" }] }, error: null }),
    },
  );
  const result = await addClientMember(deps(fake).d, form({ clientId: CLIENT_A, email: "it@acme.example" }));
  assert.deepEqual(result, { status: "error", message: "it@acme.example is already a member of this client." });
});

test("add member: an existing user with an admins row is refused", async () => {
  const fake = fakeDb(
    (q) => {
      if (clientFound(q)) return { data: { id: CLIENT_A }, error: null };
      if (q.table === "admins") return { data: { user_id: USER }, error: null };
      return none;
    },
    {
      createUser: () => ({ data: { user: null }, error: { code: "email_exists" } }),
      listUsers: () => ({ data: { users: [{ id: USER, email: "boss@jkm.example" }] }, error: null }),
    },
  );
  const result = await addClientMember(deps(fake).d, form({ clientId: CLIENT_A, email: "boss@jkm.example" }));
  assert.equal(result.status, "error");
  assert.ok(!fake.queries.some((q) => q.op === "insert"));
});

test("add member: an existing user with no membership is added without creating anyone", async () => {
  const fake = fakeDb((q) => (clientFound(q) ? { data: { id: CLIENT_A }, error: null } : none), {
    createUser: () => ({ data: { user: null }, error: { code: "email_exists" } }),
    listUsers: () => ({ data: { users: [{ id: "other", email: "x@y.example" }, { id: USER, email: "IT@acme.example" }] }, error: null }),
  });
  const result = await addClientMember(deps(fake).d, form({ clientId: CLIENT_A, email: "it@acme.example" }));
  assert.equal(result.status, "ok");
  assert.deepEqual(fake.queries.find((q) => q.op === "insert")?.payload, { client_id: CLIENT_A, user_id: USER });
});

test("add member: if the membership insert fails, the newly created user is deleted", async () => {
  const fake = fakeDb(
    (q) => {
      if (clientFound(q)) return { data: { id: CLIENT_A }, error: null };
      if (q.op === "insert") return { data: null, error: { code: "23503", message: "fk violation" } };
      return none;
    },
    {
      createUser: () => ({ data: { user: { id: NEW_USER } }, error: null }),
      deleteUser: () => ({ data: { user: null }, error: null }),
    },
  );
  const result = await addClientMember(deps(fake).d, form({ clientId: CLIENT_A, email: "new@client.example" }));
  assert.equal(result.status, "error");
  assert.deepEqual(fake.authCalls.map(([name, ...args]) => [name, ...args]), [
    ["createUser", { email: "new@client.example", email_confirm: true }],
    ["deleteUser", NEW_USER],
  ]);
});

test("add member: if the insert fails for an existing user, that user is NOT deleted", async () => {
  const fake = fakeDb(
    (q) => {
      if (clientFound(q)) return { data: { id: CLIENT_A }, error: null };
      if (q.op === "insert") return { data: null, error: { code: "XX000", message: "boom" } };
      return none;
    },
    {
      createUser: () => ({ data: { user: null }, error: { code: "email_exists" } }),
      listUsers: () => ({ data: { users: [{ id: USER, email: "it@acme.example" }] }, error: null }),
    },
  );
  assert.equal((await addClientMember(deps(fake).d, form({ clientId: CLIENT_A, email: "it@acme.example" }))).status, "error");
  assert.ok(!fake.authCalls.some(([name]) => name === "deleteUser"));
});

test("add member: an unknown client is refused before any user is created", async () => {
  const fake = fakeDb(() => none);
  const result = await addClientMember(deps(fake).d, form({ clientId: CLIENT_A, email: "new@client.example" }));
  assert.deepEqual(result, { status: "error", message: "That client no longer exists." });
  assert.deepEqual(fake.authCalls, []);
});

test("add member: logs carry no email addresses", async () => {
  const fake = fakeDb((q) => (clientFound(q) ? { data: { id: CLIENT_A }, error: null } : none), {
    createUser: () => ({ data: { user: null }, error: { code: "unexpected_failure", status: 500, message: "db down" } }),
  });
  await addClientMember(deps(fake).d, form({ clientId: CLIENT_A, email: "private@client.example" }));
  assert.ok(logged.length > 0);
  for (const line of logged) assert.doesNotMatch(line, /@/);
});

// ---------------------------------------------------------------------------
// Remove member
// ---------------------------------------------------------------------------
test("remove member: deletes only that client's membership row", async () => {
  const fake = fakeDb(() => ({ data: [{ user_id: USER }], error: null }));
  const result = await removeClientMember(deps(fake).d, form({ clientId: CLIENT_A, userId: USER }));
  assert.equal(result.status, "ok");
  assert.deepEqual(fake.queries, [
    { table: "client_members", op: "delete", filters: [["client_id", CLIENT_A], ["user_id", USER]] },
  ]);
  assert.deepEqual(fake.authCalls, []);
});

test("remove member: someone who isn't a member gets a clear error", async () => {
  const fake = fakeDb(() => ({ data: [], error: null }));
  assert.deepEqual(await removeClientMember(deps(fake).d, form({ clientId: CLIENT_A, userId: USER })), {
    status: "error",
    message: "That person is not a member of this client.",
  });
});

test("add member: JKM's internal client is refused before any user is created", async () => {
  const fake = fakeDb((q) => (clientFound(q) ? { data: { id: JKM, internal: true }, error: null } : none));
  const result = await addClientMember(deps(fake).d, form({ clientId: JKM, email: "someone@client.example" }));
  assert.deepEqual(result, { status: "error", message: "JKM's internal client can't have portal members." });
  assert.deepEqual(fake.authCalls, []);
  assert.ok(!fake.queries.some((q) => q.table === "client_members"));
  assert.deepEqual(fake.queries[0], { table: "clients", op: "select", filters: [["id", JKM]] });
});

// ---------------------------------------------------------------------------
// Sync tokens
// ---------------------------------------------------------------------------
test("rotate token: only the SHA-256 hash is stored; the plain token is returned once", async () => {
  const fake = fakeDb((q) => (clientFound(q) ? { data: { id: CLIENT_A }, error: null } : none));
  const token = "test-token-0123456789abcdefghijklmnopqrstuvw";
  const result = await rotateSyncToken(deps(fake, { newToken: () => token }).d, form({ clientId: CLIENT_A }));
  assert.equal(result.status, "ok");
  assert.equal((result as { token?: string }).token, token);

  const upsert = fake.queries.find((q) => q.op === "upsert");
  assert.ok(upsert);
  assert.equal(upsert.table, "client_sync_tokens");
  assert.deepEqual(upsert.options, { onConflict: "client_id" });
  const payload = upsert.payload as Record<string, unknown>;
  assert.equal(payload.client_id, CLIENT_A);
  assert.equal(payload.token_hash, createHash("sha256").update(token).digest("hex"));
  assert.equal(payload.last_used_at, null);
  assert.ok(!JSON.stringify(fake.queries).includes(token), "the plain token must never be sent to the database");
});

test("rotate token: an unknown client gets no token", async () => {
  const fake = fakeDb(() => none);
  const result = await rotateSyncToken(deps(fake).d, form({ clientId: CLIENT_A }));
  assert.deepEqual(result, { status: "error", message: "That client no longer exists." });
  assert.ok(!fake.queries.some((q) => q.op === "upsert"));
});

test("rotate token: JKM's internal client gets no token here", async () => {
  const fake = fakeDb((q) => (clientFound(q) ? { data: { id: JKM, internal: true }, error: null } : none));
  const result = await rotateSyncToken(deps(fake, { newToken: () => "never-used-token-0123456789abcdefghijklmn" }).d, form({ clientId: JKM }));
  assert.deepEqual(result, { status: "error", message: "JKM's internal sync token can't be rotated here." });
  assert.ok(!fake.queries.some((q) => q.op === "upsert"));
});

// ---------------------------------------------------------------------------
// JKM's internal sync token (Settings)
// ---------------------------------------------------------------------------
test("internal token: a non-admin is refused before the service-role client is created", async () => {
  const fake = fakeDb(() => {
    throw new Error("must not query");
  });
  const { d, dbCalls } = deps(fake, {
    requireAdmin: async () => {
      throw Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login?error=forbidden;307;" });
    },
  });
  await assert.rejects(rotateInternalSyncToken(d), { message: "NEXT_REDIRECT" });
  assert.equal(dbCalls(), 0);
  assert.deepEqual(fake.queries, []);
});

test("internal token: its first statement is the admin check", () => {
  const source = readFileSync(new URL("../lib/admin-clients.ts", import.meta.url), "utf8");
  assert.match(source, /export async function rotateInternalSyncToken\(deps: AdminDeps\): Promise<AdminActionState> \{\n  await deps\.requireAdmin\(\);/);
});

test("internal token: looks up only the internal jkm client and stores only the hash", async () => {
  const fake = fakeDb((q) => (clientFound(q) ? { data: { id: JKM, internal: true }, error: null } : none));
  const token = "internal-token-0123456789abcdefghijklmnopq";
  const result = await rotateInternalSyncToken(deps(fake, { newToken: () => token }).d);
  assert.equal(result.status, "ok");
  assert.equal((result as { token?: string }).token, token);

  assert.deepEqual(fake.queries[0], { table: "clients", op: "select", filters: [["slug", "jkm"], ["internal", true]] });
  const upsert = fake.queries.find((q) => q.op === "upsert");
  assert.equal(upsert?.table, "client_sync_tokens");
  const payload = upsert?.payload as Record<string, unknown>;
  assert.equal(payload.client_id, JKM);
  assert.equal(payload.token_hash, createHash("sha256").update(token).digest("hex"));
  assert.equal(payload.last_used_at, null);
  assert.ok(!JSON.stringify(fake.queries).includes(token), "the plain token must never be sent to the database");
});

test("internal token: a client that is not internal gets no token", async () => {
  for (const row of [{ id: CLIENT_A, internal: false }, { id: CLIENT_A }, null, { id: "not-a-uuid", internal: true }]) {
    const fake = fakeDb((q) => (clientFound(q) ? { data: row, error: null } : none));
    const result = await rotateInternalSyncToken(deps(fake, { newToken: () => "never-used-token-0123456789abcdefghijklmn" }).d);
    assert.deepEqual(result, { status: "error", message: "There is no internal JKM client. Run migration 002 first." }, JSON.stringify(row));
    assert.ok(!fake.queries.some((q) => q.op === "upsert"), JSON.stringify(row));
  }
});

test("internal token: a failed lookup stores nothing", async () => {
  const fake = fakeDb((q) => (clientFound(q) ? { data: null, error: { message: "boom" } } : none));
  const result = await rotateInternalSyncToken(deps(fake).d);
  assert.equal(result.status, "error");
  assert.ok(!fake.queries.some((q) => q.op === "upsert"));
});

test("internal token: the client page's rotateSyncToken still refuses the internal client", async () => {
  const fake = fakeDb((q) => (clientFound(q) ? { data: { id: JKM, internal: true }, error: null } : none));
  assert.equal((await rotateSyncToken(deps(fake).d, form({ clientId: JKM }))).status, "error");
  assert.ok(!fake.queries.some((q) => q.op === "upsert"));
});

test("internal token: the Settings action uses requireDashboardUser and the service-role client", () => {
  const source = readFileSync(new URL("../app/dashboard/settings/actions.ts", import.meta.url), "utf8");
  assert.match(source, /^"use server";/);
  assert.match(source, /const ADMIN: AdminDeps = \{ requireAdmin: requireDashboardUser, db: getSupabaseAdmin \};/);
  assert.match(source, /rotateInternalSyncToken\(ADMIN\)/);
});

test("generated tokens are 32 random bytes, base64url, and differ each time", () => {
  const a = generateSyncToken();
  const b = generateSyncToken();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(Buffer.from(a, "base64url").length, 32);
  assert.notEqual(a, b);
  assert.match(hashSyncToken(a), /^[0-9a-f]{64}$/);
});

// ---------------------------------------------------------------------------
// Client switcher
// ---------------------------------------------------------------------------
test("the ?client= switcher accepts only a well-formed slug of a listed client", () => {
  const clients = [
    { id: CLIENT_A, slug: "acme-it", name: "Acme IT" },
    { id: CLIENT_B, slug: "test-msp", name: "Test MSP" },
  ];
  assert.equal(resolveSelectedClient("acme-it", clients)?.id, CLIENT_A);
  assert.equal(resolveSelectedClient("test-msp", clients)?.id, CLIENT_B);
  for (const bad of [undefined, "", "unknown-msp", "ACME-IT", "acme-it ", ["acme-it"], CLIENT_A, "acme-it&range=7", "../acme-it"]) {
    assert.equal(resolveSelectedClient(bad, clients), null, JSON.stringify(bad));
  }
});

test("the ?client= switcher never selects JKM's internal client, even if it is listed", () => {
  const clients = [
    { id: JKM, slug: "jkm", name: "JKM Growth" },
    { id: CLIENT_A, slug: "jkm-labs", name: "JKM Labs", internal: true },
    { id: CLIENT_B, slug: "test-msp", name: "Test MSP", internal: false },
  ];
  assert.equal(resolveSelectedClient("jkm", clients), null);
  assert.equal(resolveSelectedClient("jkm-labs", clients), null);
  assert.equal(resolveSelectedClient("test-msp", clients)?.id, CLIENT_B);
});

// ---------------------------------------------------------------------------
// Admin lists leave out the internal client
// ---------------------------------------------------------------------------
test("the switcher list asks only for active, non-internal clients", async () => {
  const fake = fakeDb(() => ({ data: [{ id: CLIENT_A, slug: "acme-it", name: "Acme IT" }], error: null }));
  assert.deepEqual(await loadActiveClients(fake.db as never), [{ id: CLIENT_A, slug: "acme-it", name: "Acme IT" }]);
  assert.deepEqual(fake.queries, [{ table: "clients", op: "select", filters: [["active", true], ["internal", false]] }]);
});

test("the client admin list asks only for non-internal clients", async () => {
  const fake = fakeDb(
    (q) => {
      if (q.table === "clients") return { data: [{ id: CLIENT_A, slug: "acme-it", name: "Acme IT", active: true, created_at: "2026-12-01T00:00:00Z" }], error: null };
      if (q.table === "client_members") return { data: [{ client_id: CLIENT_A, user_id: USER }], error: null };
      if (q.table === "client_sync_tokens") return { data: [], error: null };
      return none;
    },
    { listUsers: () => ({ data: { users: [{ id: USER, email: "it@acme.example" }] }, error: null }) },
  );
  const rows = await loadClientsForAdmin(fake.db as never);
  assert.deepEqual(rows.map((r) => r.slug), ["acme-it"]);
  assert.deepEqual(rows[0].members, [{ userId: USER, email: "it@acme.example" }]);
  assert.deepEqual(fake.queries.find((q) => q.table === "clients")?.filters, [["internal", false]]);
});

test("the admin list loaders are only reached through requireDashboardUser", () => {
  const source = readFileSync(new URL("../lib/admin-portal-data.ts", import.meta.url), "utf8");
  assert.match(source, /export async function getActiveClients\(\): Promise<ClientOption\[\]> \{\n  await requireDashboardUser\(\);\n  return loadActiveClients\(getSupabaseAdmin\(\)\);/);
  assert.match(source, /export async function getClientsForAdmin\(\): Promise<AdminClientSummary\[\]> \{\n  await requireDashboardUser\(\);\n  return loadClientsForAdmin\(getSupabaseAdmin\(\)\);/);
});

// ---------------------------------------------------------------------------
// The real actions and loaders are gated by requireDashboardUser
// ---------------------------------------------------------------------------
const ENV_KEYS = ["VERCEL", "VERCEL_ENV", "NEXT_PUBLIC_VERCEL_ENV", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SERVICE_ROLE_KEY"];

async function redirectTarget(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    const digest = String((err as { digest?: string }).digest ?? "");
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw err;
  }
  throw new Error("expected a redirect");
}

test("the real Server Actions and admin loaders redirect before any Supabase use when not signed in", async () => {
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  const realFetch = globalThis.fetch;
  const outbound: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    outbound.push(String(input));
    throw new Error("network access is blocked in tests");
  }) as typeof fetch;
  try {
    // A service-role key is present, but nothing may use it without a dashboard session.
    for (const k of ENV_KEYS) delete process.env[k];
    Object.assign(process.env, { SUPABASE_URL: "https://example-project.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test_only_not_a_real_key" });
    const actions = await import("../app/dashboard/clients/actions.ts");
    const settings = await import("../app/dashboard/settings/actions.ts");
    const loaders = await import("../lib/admin-portal-data.ts");
    const hq = await import("../lib/hq-data.ts");
    const tasks = await import("../app/dashboard/tasks/actions.ts");
    const checklist = await import("../app/dashboard/checklist/actions.ts");
    const pipeline = await import("../app/dashboard/pipeline/actions.ts");
    const calls: [string, Promise<unknown>][] = [
      ["createClientAction", actions.createClientAction({ status: "idle" }, form({ name: "Acme", slug: "acme" }))],
      ["setClientActiveAction", actions.setClientActiveAction({ status: "idle" }, form({ clientId: CLIENT_A, active: "false" }))],
      ["addMemberAction", actions.addMemberAction({ status: "idle" }, form({ clientId: CLIENT_A, email: "x@y.example" }))],
      ["removeMemberAction", actions.removeMemberAction({ status: "idle" }, form({ clientId: CLIENT_A, userId: USER }))],
      ["rotateSyncTokenAction", actions.rotateSyncTokenAction({ status: "idle" }, form({ clientId: CLIENT_A }))],
      ["rotateInternalSyncTokenAction", settings.rotateInternalSyncTokenAction()],
      ["getOutreachStats", hq.getOutreachStats(30)],
      ["getInternalSyncStatus", hq.getInternalSyncStatus()],
      ["saveFxRatesAction", settings.saveFxRatesAction({ status: "idle" }, form({ usd: "0.92", gbp: "1.17" }))],
      ["saveClientAccountAction", actions.saveClientAccountAction({ status: "idle" }, form({ clientId: CLIENT_A, monthlyFee: "1", currency: "EUR", status: "active" }))],
      ["getFxRates", hq.getFxRates()],
      ["getBillingOverview", hq.getBillingOverview()],
      ["getTasks", hq.getTasks()],
      ["getChecklist", hq.getChecklist()],
      ["getPipeline", hq.getPipeline()],
      ["getNeedsYou", hq.getNeedsYou()],
      ["saveProspectAction", pipeline.saveProspectAction({ status: "idle" }, form({ company: "Acme", source: "outreach", stage: "replied", currency: "USD" }))],
      ["setProspectStageAction", pipeline.setProspectStageAction({ status: "idle" }, form({ id: CLIENT_A, stage: "call_held" }))],
      ["addProspectFromMeetingAction", pipeline.addProspectFromMeetingAction({ status: "idle" }, form({ meetingId: CLIENT_A }))],
      ["deleteProspectAction", pipeline.deleteProspectAction({ status: "idle" }, form({ id: CLIENT_A }))],
      ["addTaskAction", tasks.addTaskAction({ status: "idle" }, form({ title: "x" }))],
      ["updateTaskAction", tasks.updateTaskAction({ status: "idle" }, form({ id: CLIENT_A, title: "x" }))],
      ["setTaskDoneAction", tasks.setTaskDoneAction({ status: "idle" }, form({ id: CLIENT_A, done: "true" }))],
      ["deleteTaskAction", tasks.deleteTaskAction({ status: "idle" }, form({ id: CLIENT_A }))],
      ["saveChecklistItemAction", checklist.saveChecklistItemAction({ status: "idle" }, form({ key: "domain" }))],
      ["getActiveClients", loaders.getActiveClients()],
      ["getClientsForAdmin", loaders.getClientsForAdmin()],
      ["getClientStatsForAdmin", loaders.getClientStatsForAdmin(CLIENT_A, 30)],
      ["getClientMeetingsForAdmin", loaders.getClientMeetingsForAdmin(CLIENT_A)],
    ];
    for (const [name, call] of calls) assert.equal(await redirectTarget(call), "/login?error=config", name);

    Object.assign(process.env, { VERCEL: "1", VERCEL_ENV: "preview", NEXT_PUBLIC_VERCEL_ENV: "preview", SUPABASE_ANON_KEY: "sb_publishable_test_only_not_a_real_key" });
    assert.equal(await redirectTarget(actions.addMemberAction({ status: "idle" }, form({ clientId: CLIENT_A, email: "x@y.example" }))), "/login?error=preview");
    assert.equal(await redirectTarget(loaders.getActiveClients()), "/login?error=preview");
    assert.deepEqual(outbound, []);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
