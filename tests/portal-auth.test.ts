import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  requirePortalUser,
  resolvePortalUser,
  safePortalRedirect,
  type PortalSessionClient,
} from "../lib/portal-auth.ts";

const ADMINS = ["admin@jkm.example"];
const MEMBER = { id: "a0000000-0000-4000-8000-00000000000a", email: "it@client-a.example" };
const CLIENT_A = { id: "ca000000-0000-4000-8000-0000000000ca", name: "Client A IT", slug: "client-a", active: true, internal: false };

interface FakeOptions {
  user?: { id: string; email?: string } | null;
  userError?: boolean;
  membership?: { client_id: string } | null;
  membershipError?: boolean;
  client?: typeof CLIENT_A | null;
  clientError?: boolean;
}

/** A stand-in for the cookie session client that records what was asked of it. */
function fakeSession(opts: FakeOptions) {
  const calls = { signOut: 0, queries: [] as { table: string; columns: string; filters: [string, unknown][] }[] };
  const results: Record<string, { data: unknown; error: unknown }> = {
    client_members: { data: opts.membership ?? null, error: opts.membershipError ? { message: "boom" } : null },
    clients: { data: opts.client ?? null, error: opts.clientError ? { message: "boom" } : null },
  };
  const client = {
    auth: {
      getUser: async () => ({
        data: { user: opts.user ?? null },
        error: opts.userError ? { message: "invalid JWT" } : null,
      }),
      signOut: async () => {
        calls.signOut++;
        return { error: null };
      },
    },
    from: (table: string) => {
      const query = { table, columns: "", filters: [] as [string, unknown][] };
      calls.queries.push(query);
      const builder = {
        select: (columns: string) => ((query.columns = columns), builder),
        eq: (column: string, value: unknown) => (query.filters.push([column, value]), builder),
        maybeSingle: async () => results[table],
      };
      return builder;
    },
  };
  return { client: client as unknown as PortalSessionClient, calls };
}

/** Next.js redirect() throws; returns the target it was redirecting to. */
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

test("no signed-in user redirects to the portal login without querying data", async () => {
  const { client, calls } = fakeSession({ user: null });
  assert.equal(await redirectTarget(resolvePortalUser(client, ADMINS)), "/portal/login");
  assert.deepEqual(calls.queries, []);
  assert.equal(calls.signOut, 0);
});

test("an invalid session (getUser error) redirects to the portal login", async () => {
  const { client, calls } = fakeSession({ user: MEMBER, userError: true });
  assert.equal(await redirectTarget(resolvePortalUser(client, ADMINS)), "/portal/login");
  assert.deepEqual(calls.queries, []);
});

test("a user with no membership is signed out and sent to login with no_access", async () => {
  const { client, calls } = fakeSession({ user: MEMBER, membership: null });
  assert.equal(await redirectTarget(resolvePortalUser(client, ADMINS)), "/portal/login?error=no_access");
  assert.equal(calls.signOut, 1);
  assert.deepEqual(
    calls.queries.map((q) => q.table),
    ["client_members"],
  );
});

test("a membership whose client row is not visible is treated as no access", async () => {
  const { client, calls } = fakeSession({ user: MEMBER, membership: { client_id: CLIENT_A.id }, client: null });
  assert.equal(await redirectTarget(resolvePortalUser(client, ADMINS)), "/portal/login?error=no_access");
  assert.equal(calls.signOut, 1);
});

test("an inactive client is signed out and sent to login with no_access", async () => {
  const { client, calls } = fakeSession({
    user: MEMBER,
    membership: { client_id: CLIENT_A.id },
    client: { ...CLIENT_A, active: false },
  });
  assert.equal(await redirectTarget(resolvePortalUser(client, ADMINS)), "/portal/login?error=no_access");
  assert.equal(calls.signOut, 1);
});

test("JKM's internal client is signed out and sent to login with no_access", async () => {
  const { client, calls } = fakeSession({
    user: MEMBER,
    membership: { client_id: CLIENT_A.id },
    client: { ...CLIENT_A, slug: "jkm", internal: true },
  });
  assert.equal(await redirectTarget(resolvePortalUser(client, ADMINS)), "/portal/login?error=no_access");
  assert.equal(calls.signOut, 1);
});

test("a client row without a readable internal flag is treated as no access", async () => {
  const { client, calls } = fakeSession({
    user: MEMBER,
    membership: { client_id: CLIENT_A.id },
    client: { ...CLIENT_A, internal: undefined } as unknown as typeof CLIENT_A,
  });
  assert.equal(await redirectTarget(resolvePortalUser(client, ADMINS)), "/portal/login?error=no_access");
  assert.equal(calls.signOut, 1);
});

test("an allowlisted admin email goes to /dashboard and is not signed out", async () => {
  const { client, calls } = fakeSession({ user: { id: "ad000000-0000-4000-8000-0000000000ad", email: "Admin@JKM.example" } });
  assert.equal(await redirectTarget(resolvePortalUser(client, ADMINS)), "/dashboard");
  assert.equal(calls.signOut, 0);
  assert.deepEqual(calls.queries, []);
});

test("a valid member gets their own client, looked up by their own user id", async () => {
  const { client, calls } = fakeSession({ user: MEMBER, membership: { client_id: CLIENT_A.id }, client: CLIENT_A });
  assert.deepEqual(await resolvePortalUser(client, ADMINS), {
    userId: MEMBER.id,
    email: MEMBER.email,
    clientId: CLIENT_A.id,
    clientName: CLIENT_A.name,
    clientSlug: CLIENT_A.slug,
  });
  assert.equal(calls.signOut, 0);
  assert.deepEqual(calls.queries, [
    { table: "client_members", columns: "client_id", filters: [["user_id", MEMBER.id]] },
    { table: "clients", columns: "id, name, slug, active, internal", filters: [["id", CLIENT_A.id]] },
  ]);
});

test("an empty admin allowlist does not let a member through to /dashboard", async () => {
  const { client } = fakeSession({ user: MEMBER, membership: { client_id: CLIENT_A.id }, client: CLIENT_A });
  assert.equal((await resolvePortalUser(client, [])).clientId, CLIENT_A.id);
});

test("a failed lookup throws instead of signing the member out", async () => {
  const membersDown = fakeSession({ user: MEMBER, membershipError: true });
  await assert.rejects(resolvePortalUser(membersDown.client, ADMINS), { message: "portal membership lookup failed" });
  assert.equal(membersDown.calls.signOut, 0);

  const clientsDown = fakeSession({ user: MEMBER, membership: { client_id: CLIENT_A.id }, clientError: true });
  await assert.rejects(resolvePortalUser(clientsDown.client, ADMINS), { message: "portal client lookup failed" });
  assert.equal(clientsDown.calls.signOut, 0);
});

test("requirePortalUser takes no arguments, so a client id can't be passed in", () => {
  assert.equal(requirePortalUser.length, 0);
});

test("post-login redirect accepts only /portal paths", () => {
  const cases: [string | null | undefined, string][] = [
    // allowed
    ["/portal", "/portal"],
    ["/portal/meetings", "/portal/meetings"],
    ["/portal/reports/2026-12", "/portal/reports/2026-12"],
    // defaults
    [undefined, "/portal"],
    [null, "/portal"],
    ["", "/portal"],
    // the login page itself
    ["/portal/login", "/portal"],
    ["/portal/login/callback", "/portal"],
    // other sites and protocols
    ["https://evil.example/portal", "/portal"],
    ["//evil.example/portal", "/portal"],
    ["/\\evil.example", "/portal"],
    ["/portal\\..\\..\\evil", "/portal"],
    ["javascript:alert(1)", "/portal"],
    ["/portal/@evil.example", "/portal"],
    // lookalikes and traversal
    ["/portalx", "/portal"],
    ["/portal-admin", "/portal"],
    ["/portal//evil.example", "/portal"],
    ["/portal/../dashboard", "/portal"],
    ["/portal/%2e%2e/dashboard", "/portal"],
    ["/portal/%2F%2Fevil.example", "/portal"],
    ["/%2Fevil.example", "/portal"],
    ["/dashboard", "/portal"],
    // query strings, fragments, whitespace and control characters
    ["/portal?next=https://evil.example", "/portal"],
    ["/portal#x", "/portal"],
    [" /portal", "/portal"],
    ["/portal/\nSet-Cookie:x", "/portal"],
    ["/portal/" + "a".repeat(300), "/portal"],
  ];
  for (const [input, expected] of cases) {
    assert.equal(safePortalRedirect(input), expected, JSON.stringify(input));
  }
});

// ---------------------------------------------------------------------------
// requirePortalUser respects the deployment guard and config, like the dashboard.
// ---------------------------------------------------------------------------
const realFetch = globalThis.fetch;
const ENV_KEYS = ["VERCEL", "VERCEL_ENV", "NEXT_PUBLIC_VERCEL_ENV", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY"];
let savedEnv: Record<string, string | undefined> = {};
let outbound: string[] = [];

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  outbound = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    outbound.push(String(input instanceof Request ? input.url : input));
    throw new Error("network access is blocked in tests");
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

test("preview deployments redirect to login before any Supabase call", async () => {
  Object.assign(process.env, {
    VERCEL: "1",
    VERCEL_ENV: "preview",
    NEXT_PUBLIC_VERCEL_ENV: "preview",
    SUPABASE_URL: "https://example-project.supabase.co",
    SUPABASE_ANON_KEY: "sb_publishable_test_only_not_a_real_key",
  });
  assert.equal(await redirectTarget(requirePortalUser()), "/portal/login?error=preview");
  assert.deepEqual(outbound, []);
});

test("missing Supabase config redirects to login with error=config", async () => {
  for (const k of ENV_KEYS) delete process.env[k];
  assert.equal(await redirectTarget(requirePortalUser()), "/portal/login?error=config");
  assert.deepEqual(outbound, []);
});
