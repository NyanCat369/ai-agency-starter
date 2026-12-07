import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MemoryRateLimitStore, type RateLimitStore } from "../lib/rate-limit.ts";
import {
  confirmPortalLink,
  PORTAL_LINK_SENT_MESSAGE,
  portalSiteUrl,
  requestPortalLink,
  supabaseSessionCookieNames,
  type PortalLinkDeps,
} from "../lib/portal-login.ts";

const SITE = "https://portal.example";
const ADMINS = ["admin@jkm.example"];
const EXISTING = "it@client-a.example";
const SENT = { status: "sent", message: PORTAL_LINK_SENT_MESSAGE };

/** A fake signInWithOtp that behaves like Supabase with shouldCreateUser: false. */
function fakeOtp(mode: "normal" | "throws" = "normal") {
  const calls: { email: string; redirectTo: string }[] = [];
  const sendOtp: PortalLinkDeps["sendOtp"] = async (email, redirectTo) => {
    calls.push({ email, redirectTo });
    if (mode === "throws") throw new Error("fetch failed");
    return email === EXISTING
      ? { error: null }
      : { error: { name: "AuthApiError", status: 422, code: "otp_disabled", message: "Signups not allowed for otp" } };
  };
  return { sendOtp, calls };
}

let logged: string[] = [];
const originalError = console.error;
const realFetch = globalThis.fetch;
let outbound: string[] = [];
const ENV_KEYS = ["VERCEL", "VERCEL_ENV", "NEXT_PUBLIC_VERCEL_ENV", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY", "SITE_URL"];
let savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  logged = [];
  console.error = (...args: unknown[]) => void logged.push(args.map(String).join(" "));
  outbound = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    outbound.push(String(input instanceof Request ? input.url : input));
    throw new Error("network access is blocked in tests");
  }) as typeof fetch;
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
});

afterEach(() => {
  console.error = originalError;
  globalThis.fetch = realFetch;
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

const deps = (otp: ReturnType<typeof fakeOtp>, store: RateLimitStore = new MemoryRateLimitStore(), ip = "203.0.113.7") => ({
  ip,
  siteUrl: SITE,
  sendOtp: otp.sendOtp,
  allowed: ADMINS,
  store,
});

// ---------------------------------------------------------------------------
// requestPortalLink
// ---------------------------------------------------------------------------
test("existing, unknown and admin addresses all get the identical response", async () => {
  const otp = fakeOtp();
  const results = [
    await requestPortalLink(EXISTING, deps(otp)),
    await requestPortalLink("nobody@unknown.example", deps(otp)),
    await requestPortalLink("admin@jkm.example", deps(otp)),
    await requestPortalLink(" ADMIN@JKM.example ", deps(otp)),
  ];
  for (const result of results) assert.deepEqual(result, SENT);
  assert.equal(PORTAL_LINK_SENT_MESSAGE, "If that address has access, a sign-in link is on its way.");
});

test("admin addresses never trigger an OTP call", async () => {
  const otp = fakeOtp();
  await requestPortalLink("admin@jkm.example", deps(otp));
  await requestPortalLink("Admin@JKM.Example", deps(otp));
  assert.deepEqual(otp.calls, []);
});

test("other addresses are sent to Supabase, lower-cased, with the fixed confirm URL", async () => {
  const otp = fakeOtp();
  await requestPortalLink(" IT@Client-A.example ", deps(otp));
  assert.deepEqual(otp.calls, [{ email: EXISTING, redirectTo: "https://portal.example/auth/confirm?next=/portal" }]);
});

test("Supabase errors and exceptions are hidden from the user and logged without the address", async () => {
  const unknown = await requestPortalLink("nobody@unknown.example", deps(fakeOtp()));
  const thrown = await requestPortalLink(EXISTING, deps(fakeOtp("throws")));
  assert.deepEqual(unknown, SENT);
  assert.deepEqual(thrown, SENT);
  assert.equal(logged.length, 2);
  assert.match(logged[0], /otp_disabled/);
  assert.match(logged[1], /fetch failed/);
  for (const line of logged) assert.doesNotMatch(line, /@/);
});

test("invalid email addresses are rejected before rate limiting or Supabase", async () => {
  const otp = fakeOtp();
  const store = new MemoryRateLimitStore();
  for (const bad of ["", "not-an-email", "a@b", `${"a".repeat(320)}@x.example`, null, undefined, 42]) {
    assert.deepEqual(await requestPortalLink(bad, deps(otp, store)), { status: "error", error: "invalid_email" }, String(bad));
  }
  assert.deepEqual(otp.calls, []);
});

test("rate limit: 3 links per address per hour, the same for known and unknown addresses", async () => {
  for (const email of [EXISTING, "nobody@unknown.example"]) {
    const otp = fakeOtp();
    const store = new MemoryRateLimitStore();
    for (let i = 0; i < 3; i++) assert.deepEqual(await requestPortalLink(email, deps(otp, store, `198.51.100.${i}`)), SENT);
    assert.deepEqual(await requestPortalLink(email, deps(otp, store, "198.51.100.99")), { status: "error", error: "rate_limited" });
    assert.equal(otp.calls.length, 3, email);
  }
});

test("rate limit: 10 requests per IP per 15 minutes across different addresses", async () => {
  const otp = fakeOtp();
  const store = new MemoryRateLimitStore();
  for (let i = 0; i < 10; i++) assert.deepEqual(await requestPortalLink(`user${i}@client.example`, deps(otp, store)), SENT);
  assert.deepEqual(await requestPortalLink("user10@client.example", deps(otp, store)), { status: "error", error: "rate_limited" });
  assert.equal(otp.calls.length, 10);
});

test("rate limit: admin addresses are counted too, so they can't be used to probe", async () => {
  const otp = fakeOtp();
  const store = new MemoryRateLimitStore();
  for (let i = 0; i < 3; i++) await requestPortalLink("admin@jkm.example", deps(otp, store, `198.51.100.${i}`));
  assert.deepEqual(await requestPortalLink("admin@jkm.example", deps(otp, store)), { status: "error", error: "rate_limited" });
});

test("rate limit fails closed: a broken limiter store blocks and sends nothing", async () => {
  const otp = fakeOtp();
  const broken: RateLimitStore = { hit: async () => Promise.reject(new Error("redis down")) };
  assert.deepEqual(await requestPortalLink(EXISTING, deps(otp, broken)), { status: "error", error: "rate_limited" });
  assert.deepEqual(otp.calls, []);
});

test("the action asks Supabase never to create users", () => {
  const source = readFileSync(new URL("../app/portal/login/actions.ts", import.meta.url), "utf8");
  assert.match(source, /signInWithOtp\(\{ email, options: \{ shouldCreateUser: false, emailRedirectTo \} \}\)/);
});

// ---------------------------------------------------------------------------
// The real Server Action: preview and config guards come before anything else
// ---------------------------------------------------------------------------
test("preview: requestMagicLink refuses before rate limiting or Supabase", async () => {
  Object.assign(process.env, {
    VERCEL: "1",
    VERCEL_ENV: "preview",
    NEXT_PUBLIC_VERCEL_ENV: "preview",
    SUPABASE_URL: "https://example-project.supabase.co",
    SUPABASE_ANON_KEY: "sb_publishable_test_only_not_a_real_key",
    SITE_URL: SITE,
  });
  const { requestMagicLink } = await import("../app/portal/login/actions.ts");
  const form = new FormData();
  form.set("email", EXISTING);
  assert.deepEqual(await requestMagicLink({ status: "idle" }, form), { status: "error", error: "preview" });
  assert.deepEqual(outbound, []);
});

test("missing SITE_URL or Supabase config: requestMagicLink reports config and sends nothing", async () => {
  const { requestMagicLink } = await import("../app/portal/login/actions.ts");
  const form = new FormData();
  form.set("email", EXISTING);
  for (const env of [
    { SUPABASE_URL: "https://example-project.supabase.co", SUPABASE_ANON_KEY: "sb_publishable_test_only_not_a_real_key" },
    { SITE_URL: SITE },
  ]) {
    for (const k of ENV_KEYS) delete process.env[k];
    Object.assign(process.env, env);
    assert.deepEqual(await requestMagicLink({ status: "idle" }, form), { status: "error", error: "config" });
  }
  assert.deepEqual(outbound, []);
});

test("SITE_URL must be a bare https origin (http only for localhost)", () => {
  assert.equal(portalSiteUrl("https://jkmgrowth.com"), "https://jkmgrowth.com");
  assert.equal(portalSiteUrl("https://jkmgrowth.com/"), "https://jkmgrowth.com");
  assert.equal(portalSiteUrl("http://localhost:3000"), "http://localhost:3000");
  for (const bad of [undefined, "", "jkmgrowth.com", "http://jkmgrowth.com", "https://jkmgrowth.com/app", "https://jkmgrowth.com?x=1", "https://user:pw@jkmgrowth.com", "javascript:alert(1)"]) {
    assert.equal(portalSiteUrl(bad), null, String(bad));
  }
});

// ---------------------------------------------------------------------------
// confirmPortalLink and /auth/confirm
// ---------------------------------------------------------------------------
const TOKEN = "pkce_0123456789abcdef0123456789abcdef";
const params = (query: string) => new URLSearchParams(query);

test("confirm: missing, malformed or wrong-type tokens fail without calling Supabase", async () => {
  let calls = 0;
  const verify = async () => (calls++, { error: null });
  for (const query of [
    "",
    "type=email",
    `token_hash=${TOKEN}`,
    `token_hash=${TOKEN}&type=signup`,
    `token_hash=${TOKEN}&type=magiclink`,
    "token_hash=short&type=email",
    "token_hash=abc%20def%3Cscript%3E123&type=email",
    `token_hash=${"a".repeat(600)}&type=email`,
  ]) {
    assert.equal(await confirmPortalLink(params(query), verify), "/portal/login?error=link_expired", query);
  }
  assert.equal(calls, 0);
});

test("confirm: a rejected or failing verification goes to link_expired", async () => {
  const rejected = async () => ({ error: { name: "AuthApiError", status: 403, code: "otp_expired", message: "Token has expired or is invalid" } });
  const thrown = async (): Promise<{ error: unknown }> => {
    throw new Error("fetch failed");
  };
  assert.equal(await confirmPortalLink(params(`token_hash=${TOKEN}&type=email&next=/portal`), rejected), "/portal/login?error=link_expired");
  assert.equal(await confirmPortalLink(params(`token_hash=${TOKEN}&type=email&next=/portal`), thrown), "/portal/login?error=link_expired");
});

test("confirm: verifies with the token hash, then redirects only to safe /portal paths", async () => {
  const seen: string[] = [];
  const ok = async (tokenHash: string) => (seen.push(tokenHash), { error: null });
  const cases: [string, string][] = [
    ["", "/portal"],
    ["&next=/portal", "/portal"],
    ["&next=/portal/meetings", "/portal/meetings"],
    ["&next=https://evil.example", "/portal"],
    ["&next=//evil.example", "/portal"],
    ["&next=%2F%2Fevil.example", "/portal"],
    ["&next=/%5Cevil.example", "/portal"],
    ["&next=/dashboard", "/portal"],
    ["&next=/portal/login", "/portal"],
    ["&next=/portal/../dashboard", "/portal"],
  ];
  for (const [next, expected] of cases) {
    assert.equal(await confirmPortalLink(params(`token_hash=${TOKEN}&type=email${next}`), ok), expected, next);
  }
  assert.ok(seen.every((t) => t === TOKEN));
});

test("/auth/confirm exports GET only", async () => {
  const route = await import("../app/auth/confirm/route.ts");
  const methods = Object.keys(route).filter((k) => /^[A-Z]+$/.test(k));
  assert.deepEqual(methods, ["GET"]);
});

async function confirmResponse(query: string) {
  const { NextRequest } = await import("next/server");
  const { GET } = await import("../app/auth/confirm/route.ts");
  return GET(new NextRequest(`http://localhost/auth/confirm${query}`));
}

function assertPrivateRedirect(res: Response, expected: string) {
  assert.equal(res.status, 303);
  const location = new URL(res.headers.get("location") ?? "");
  assert.equal(location.origin, "http://localhost");
  assert.equal(location.pathname + location.search, expected);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
}

test("/auth/confirm on a preview redirects to login without calling Supabase", async () => {
  Object.assign(process.env, {
    VERCEL: "1",
    VERCEL_ENV: "preview",
    NEXT_PUBLIC_VERCEL_ENV: "preview",
    SUPABASE_URL: "https://example-project.supabase.co",
    SUPABASE_ANON_KEY: "sb_publishable_test_only_not_a_real_key",
  });
  assertPrivateRedirect(await confirmResponse(`?token_hash=${TOKEN}&type=email`), "/portal/login?error=preview");
  assert.deepEqual(outbound, []);
});

test("/auth/confirm without config, or without a valid token, fails safely and privately", async () => {
  for (const k of ENV_KEYS) delete process.env[k];
  assertPrivateRedirect(await confirmResponse(`?token_hash=${TOKEN}&type=email`), "/portal/login?error=config");

  Object.assign(process.env, { SUPABASE_URL: "https://example-project.supabase.co", SUPABASE_ANON_KEY: "sb_publishable_test_only_not_a_real_key" });
  assertPrivateRedirect(await confirmResponse("?type=email&next=//evil.example"), "/portal/login?error=link_expired");
  assert.deepEqual(outbound, []);
});

test("/auth/confirm with a well-formed token but no request context still fails closed", async () => {
  // cookies() is unavailable outside a real request, so creating the session
  // client throws; the route must turn that into link_expired, not a 500.
  Object.assign(process.env, { SUPABASE_URL: "https://example-project.supabase.co", SUPABASE_ANON_KEY: "sb_publishable_test_only_not_a_real_key" });
  assertPrivateRedirect(await confirmResponse(`?token_hash=${TOKEN}&type=email&next=/portal`), "/portal/login?error=link_expired");
});

// ---------------------------------------------------------------------------
// Stale session cookies
// ---------------------------------------------------------------------------
test("only Supabase session cookies are selected for clearing", () => {
  assert.deepEqual(
    supabaseSessionCookieNames([
      "sb-abcdefgh-auth-token",
      "sb-abcdefgh-auth-token.0",
      "sb-abcdefgh-auth-token.1",
      "sb-abcdefgh-auth-token-code-verifier",
      "sb-example-project-auth-token",
      "theme",
      "sb-abcdefgh-other",
      "__Host-session",
      "xsb-abcdefgh-auth-token",
    ]),
    [
      "sb-abcdefgh-auth-token",
      "sb-abcdefgh-auth-token.0",
      "sb-abcdefgh-auth-token.1",
      "sb-abcdefgh-auth-token-code-verifier",
      "sb-example-project-auth-token",
    ],
  );
});
