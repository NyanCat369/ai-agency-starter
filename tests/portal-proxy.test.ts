// The proxy guards /dashboard (session + allowlist, unchanged) and /portal
// (session only; membership is checked on the server). /portal/login stays
// public and never calls Supabase. No real Supabase project is contacted:
// fetch is replaced, and answers /auth/v1/user only for the fake token below.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { config, proxy } from "../proxy.ts";

const SUPABASE_URL = "https://example-project.supabase.co";
const ADMIN = { id: "ad000000-0000-4000-8000-0000000000ad", email: "admin@jkm.example" };
const MEMBER = { id: "a0000000-0000-4000-8000-00000000000a", email: "it@client-a.example" };
const ENV_KEYS = ["VERCEL", "VERCEL_ENV", "NEXT_PUBLIC_VERCEL_ENV", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY", "DASHBOARD_ALLOWED_EMAILS"];

const realFetch = globalThis.fetch;
let savedEnv: Record<string, string | undefined> = {};
let outbound: string[] = [];

/** A cookie in @supabase/ssr's format holding a session for `user`. */
function sessionCookie(user: { id: string; email: string }): string {
  const now = Math.floor(Date.now() / 1000);
  const session = {
    access_token: `fake-access-token-${user.id}`,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: "fake-refresh-token",
    user: { id: user.id, email: user.email, aud: "authenticated", role: "authenticated" },
  };
  return `sb-example-project-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
}

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, {
    SUPABASE_URL,
    SUPABASE_ANON_KEY: "sb_publishable_test_only_not_a_real_key",
    DASHBOARD_ALLOWED_EMAILS: ADMIN.email,
  });
  outbound = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    outbound.push(url);
    const auth = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("authorization") ?? "";
    const user = [ADMIN, MEMBER].find((u) => auth === `Bearer fake-access-token-${u.id}`);
    if (url === `${SUPABASE_URL}/auth/v1/user` && user) {
      return new Response(JSON.stringify({ ...user, aud: "authenticated", role: "authenticated" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ code: 401, error_code: "bad_jwt", msg: "invalid JWT" }), {
      status: 401,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

const call = (path: string, cookie?: string) =>
  proxy(new NextRequest(`http://localhost${path}`, { headers: cookie ? { cookie } : {} }));

function redirectsTo(res: Response, expected: string) {
  assert.equal(res.status, 307);
  const location = new URL(res.headers.get("location") ?? "");
  assert.equal(location.pathname + location.search, expected);
}

function passesThroughPrivately(res: Response) {
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("location"), null);
  assert.equal(res.headers.get("x-middleware-next"), "1");
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
}

test("matcher covers /dashboard and /portal only", () => {
  assert.deepEqual(config.matcher, ["/dashboard/:path*", "/portal/:path*"]);
});

// ---------------------------------------------------------------------------
// /dashboard: unchanged behaviour
// ---------------------------------------------------------------------------
test("dashboard: no session goes to /login with next", async () => {
  redirectsTo(await call("/dashboard/leads"), "/login?next=%2Fdashboard%2Fleads");
});

test("dashboard: a signed-in non-allowlisted user (a portal member) is forbidden", async () => {
  redirectsTo(await call("/dashboard", sessionCookie(MEMBER)), "/login?error=forbidden&next=%2Fdashboard");
});

test("dashboard: an allowlisted admin passes, with private headers", async () => {
  passesThroughPrivately(await call("/dashboard", sessionCookie(ADMIN)));
  assert.ok(outbound.includes(`${SUPABASE_URL}/auth/v1/user`), "the session should be verified with Supabase Auth");
});

test("dashboard: a forged session cookie is rejected", async () => {
  redirectsTo(await call("/dashboard", "sb-example-project-auth-token=forged"), "/login?next=%2Fdashboard");
});

test("dashboard: preview and missing config redirect as before", async () => {
  Object.assign(process.env, { VERCEL: "1", VERCEL_ENV: "preview", NEXT_PUBLIC_VERCEL_ENV: "preview" });
  redirectsTo(await call("/dashboard", sessionCookie(ADMIN)), "/login?error=preview&next=%2Fdashboard");
  for (const k of ENV_KEYS) delete process.env[k];
  redirectsTo(await call("/dashboard"), "/login?error=config&next=%2Fdashboard");
  assert.deepEqual(outbound, []);
});

// ---------------------------------------------------------------------------
// /portal
// ---------------------------------------------------------------------------
test("portal: /portal/login is public, private and makes no Supabase call, even on a preview", async () => {
  passesThroughPrivately(await call("/portal/login"));
  passesThroughPrivately(await call("/portal/login?error=no_access", "sb-example-project-auth-token=stale"));
  Object.assign(process.env, { VERCEL: "1", VERCEL_ENV: "preview", NEXT_PUBLIC_VERCEL_ENV: "preview" });
  passesThroughPrivately(await call("/portal/login?error=preview"));
  assert.deepEqual(outbound, []);
});

test("portal: no session goes to /portal/login, privately", async () => {
  for (const path of ["/portal", "/portal/meetings"]) {
    const res = await call(path);
    redirectsTo(res, "/portal/login");
    assert.equal(res.headers.get("cache-control"), "private, no-store");
  }
});

test("portal: a forged session cookie goes to /portal/login", async () => {
  redirectsTo(await call("/portal", "sb-example-project-auth-token=forged"), "/portal/login");
});

test("portal: any verified session passes (membership is checked by requirePortalUser)", async () => {
  passesThroughPrivately(await call("/portal", sessionCookie(MEMBER)));
  passesThroughPrivately(await call("/portal/meetings", sessionCookie(MEMBER)));
});

test("portal: preview and missing config redirect to the portal login", async () => {
  Object.assign(process.env, { VERCEL: "1", VERCEL_ENV: "preview", NEXT_PUBLIC_VERCEL_ENV: "preview" });
  redirectsTo(await call("/portal", sessionCookie(MEMBER)), "/portal/login?error=preview");
  for (const k of ENV_KEYS) delete process.env[k];
  redirectsTo(await call("/portal"), "/portal/login?error=config");
  assert.deepEqual(outbound, []);
});

test("portal: lookalike paths are not treated as the public login page", async () => {
  for (const path of ["/portal/loginx", "/portal/login-help", "/portal/x/login"]) {
    redirectsTo(await call(path), "/portal/login");
  }
});
