import { afterEach, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { PREVIEW_DATABASE_ERROR, supabaseAccessBlocked } from "../lib/deployment-guard.ts";

// Stand-ins shaped like real production credentials: none is a real key, and
// every outbound request is trapped. The point is that a preview configured
// with production variables by mistake still never reaches Supabase or Redis.
const PRODUCTION_LIKE_ENV: Record<string, string> = {
  SUPABASE_URL: "https://example-project.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test_only_not_a_real_key",
  SUPABASE_ANON_KEY: "sb_publishable_test_only_not_a_real_key",
  UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "test-only-not-a-real-token",
  DASHBOARD_ALLOWED_EMAILS: "admin@example.com",
};

const DEPLOYMENT_VARS = ["VERCEL", "VERCEL_ENV", "NEXT_PUBLIC_VERCEL_ENV"];
const realFetch = globalThis.fetch;
let outbound: string[] = [];

function setEnv(vars: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

const asPreview = () => setEnv({ VERCEL: "1", VERCEL_ENV: "preview", NEXT_PUBLIC_VERCEL_ENV: "preview" });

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

before(() => setEnv(PRODUCTION_LIKE_ENV));

beforeEach(() => {
  outbound = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    outbound.push(String(input instanceof Request ? input.url : input));
    throw new Error("network access is blocked in tests");
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  setEnv(Object.fromEntries(DEPLOYMENT_VARS.map((key) => [key, undefined])));
});

test("Supabase access is blocked on previews and allowed in production and locally", () => {
  assert.equal(supabaseAccessBlocked({ VERCEL: "1", VERCEL_ENV: "preview" }), true);
  assert.equal(supabaseAccessBlocked({ VERCEL: "1" }), true);
  assert.equal(supabaseAccessBlocked({ VERCEL: "1", VERCEL_ENV: "production" }), false);
  assert.equal(supabaseAccessBlocked({ VERCEL_ENV: "development" }), false);
  assert.equal(supabaseAccessBlocked({}), false);
});

test("preview: service-role client refuses to be created", async () => {
  asPreview();
  const { getSupabaseAdmin } = await import("../lib/supabase.ts");
  assert.throws(() => getSupabaseAdmin(), { message: PREVIEW_DATABASE_ERROR });
  assert.deepEqual(outbound, []);
});

test("preview: auth config is withheld and the auth client refuses to be created", async () => {
  asPreview();
  const { createSupabaseAuthClient, getSupabaseAuthConfig } = await import("../lib/supabase-auth.ts");
  assert.equal(getSupabaseAuthConfig(), null);
  await assert.rejects(createSupabaseAuthClient(), { message: PREVIEW_DATABASE_ERROR });
  assert.deepEqual(outbound, []);
});

test("preview: requireDashboardUser and both dashboard loaders redirect to login without a query", async () => {
  asPreview();
  const { requireDashboardUser } = await import("../lib/supabase-auth.ts");
  const { getRecentLeads, getUpcomingMeetings } = await import("../lib/dashboard-data.ts");
  assert.equal(await redirectTarget(requireDashboardUser()), "/login?error=preview");
  assert.equal(await redirectTarget(getRecentLeads()), "/login?error=preview");
  assert.equal(await redirectTarget(getUpcomingMeetings()), "/login?error=preview");
  assert.deepEqual(outbound, []);
});

test("preview: direct /dashboard requests are turned away by the proxy, even with a session cookie", async () => {
  asPreview();
  const { NextRequest } = await import("next/server");
  const { proxy } = await import("../proxy.ts");
  for (const cookie of [undefined, "sb-example-project-auth-token=forged"]) {
    const req = new NextRequest("http://localhost/dashboard/leads", { headers: cookie ? { cookie } : {} });
    const res = await proxy(req);
    assert.equal(res.status, 307);
    const location = new URL(res.headers.get("location") ?? "");
    assert.equal(location.pathname, "/login");
    assert.equal(location.searchParams.get("error"), "preview");
  }
  assert.deepEqual(outbound, []);
});

test("preview: sign-in action rejects an allowlisted user before rate limiting or Supabase", async () => {
  asPreview();
  const { signIn } = await import("../app/login/actions.ts");
  const form = new FormData();
  form.set("email", "admin@example.com");
  form.set("password", "correct horse battery staple");
  assert.deepEqual(await signIn({}, form), { error: "preview" });
  assert.deepEqual(outbound, []);
});

test("preview: sign-out goes to login without calling Supabase", async () => {
  asPreview();
  const { signOut } = await import("../app/login/actions.ts");
  assert.equal(await redirectTarget(signOut()), "/login");
  assert.deepEqual(outbound, []);
});

test("preview: rate limiting stays in memory even when Redis is configured", async () => {
  asPreview();
  const { rateLimit } = await import("../lib/rate-limit.ts");
  const result = await rateLimit("login-ip", "203.0.113.7", { limit: 1, windowSeconds: 60 });
  assert.equal(result.ok, true);
  assert.equal((await rateLimit("login-ip", "203.0.113.7", { limit: 1, windowSeconds: 60 })).ok, false);
  assert.deepEqual(outbound, []);
});

test("control: in production the service-role client is created and queries go out", async () => {
  setEnv({ VERCEL: "1", VERCEL_ENV: "production", NEXT_PUBLIC_VERCEL_ENV: "production" });
  const { getSupabaseAdmin } = await import("../lib/supabase.ts");
  const { error } = await getSupabaseAdmin().from("leads").select("id").limit(1);
  assert.ok(error, "the trapped request should surface as a query error");
  assert.ok(outbound.some((url) => url.startsWith("https://example-project.supabase.co/")));
});

test("control: locally (no Vercel variables) the auth config is available", async () => {
  const { getSupabaseAuthConfig } = await import("../lib/supabase-auth.ts");
  assert.deepEqual(getSupabaseAuthConfig(), {
    url: "https://example-project.supabase.co",
    anonKey: "sb_publishable_test_only_not_a_real_key",
  });
});
