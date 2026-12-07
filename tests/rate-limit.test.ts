import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MemoryRateLimitStore,
  UpstashRateLimitStore,
  clientIpFromHeaders,
  hashIdentifier,
  rateLimit,
  rateLimitAll,
  RATE_LIMITS,
  type RateLimitStore,
} from "../lib/rate-limit.ts";

const rule = { limit: 2, windowSeconds: 60 };

test("allows up to the limit, then blocks", async () => {
  const store = new MemoryRateLimitStore();
  assert.equal((await rateLimit("t", "a@example.com", rule, store)).ok, true);
  assert.equal((await rateLimit("t", "a@example.com", rule, store)).ok, true);
  const third = await rateLimit("t", "a@example.com", rule, store);
  assert.equal(third.ok, false);
  assert.ok(third.retryAfterSeconds > 0 && third.retryAfterSeconds <= 60);
});

test("identifiers are case-insensitive and isolated from each other", async () => {
  const store = new MemoryRateLimitStore();
  await rateLimit("t", "A@Example.com", rule, store);
  await rateLimit("t", "a@example.com", rule, store);
  assert.equal((await rateLimit("t", "a@example.com", rule, store)).ok, false);
  assert.equal((await rateLimit("t", "b@example.com", rule, store)).ok, true);
  assert.equal((await rateLimit("other", "a@example.com", rule, store)).ok, true);
});

test("window resets after it expires", async () => {
  let now = 1_000_000;
  const store = new MemoryRateLimitStore(() => now);
  await rateLimit("t", "x", rule, store);
  await rateLimit("t", "x", rule, store);
  assert.equal((await rateLimit("t", "x", rule, store)).ok, false);
  now += 61_000;
  assert.equal((await rateLimit("t", "x", rule, store)).ok, true);
});

test("store failures allow the request instead of dropping a lead", async () => {
  const broken: RateLimitStore = { hit: async () => Promise.reject(new Error("down")) };
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal((await rateLimit("t", "x", rule, broken)).ok, true);
  } finally {
    console.error = originalError;
  }
});

test("rateLimitAll blocks if any check fails and skips empty identifiers", async () => {
  const store = new MemoryRateLimitStore();
  const checks = [
    { name: "ip", identifier: "1.2.3.4", rule: { limit: 10, windowSeconds: 60 } },
    { name: "email", identifier: "a@example.com", rule: { limit: 1, windowSeconds: 60 } },
    { name: "none", identifier: undefined, rule: { limit: 0, windowSeconds: 60 } },
  ];
  assert.equal((await rateLimitAll(checks, store)).ok, true);
  assert.equal((await rateLimitAll(checks, store)).ok, false);
});

test("Upstash store sends one pipelined request with a hashed key and parses replies", async () => {
  let captured: { url: string; init: RequestInit } | null = null;
  const fakeFetch = (async (url: string, init: RequestInit) => {
    captured = { url, init };
    return new Response(JSON.stringify([{ result: "OK" }, { result: 3 }, { result: 42 }]), { status: 200 });
  }) as unknown as typeof fetch;
  const store = new UpstashRateLimitStore("https://example.upstash.io/", "token-123", fakeFetch);

  const result = await rateLimit("lead-form-email", "a@example.com", { limit: 3, windowSeconds: 3600 }, store);
  assert.deepEqual(result, { ok: true, count: 3, retryAfterSeconds: 42 });

  assert.ok(captured);
  const { url, init } = captured as { url: string; init: RequestInit };
  assert.equal(url, "https://example.upstash.io/pipeline");
  assert.equal((init.headers as Record<string, string>).Authorization, "Bearer token-123");
  const commands = JSON.parse(String(init.body)) as string[][];
  const key = `rl:lead-form-email:${hashIdentifier("a@example.com")}`;
  assert.deepEqual(commands, [
    ["SET", key, "0", "EX", "3600", "NX"],
    ["INCR", key],
    ["TTL", key],
  ]);
  assert.ok(!String(init.body).includes("a@example.com"), "raw email must not be sent to Redis");
});

test("Upstash errors surface as store failures (and so fail open)", async () => {
  const fakeFetch = (async () =>
    new Response(JSON.stringify([{ error: "WRONGPASS" }]), { status: 200 })) as unknown as typeof fetch;
  const store = new UpstashRateLimitStore("https://example.upstash.io", "bad", fakeFetch);
  await assert.rejects(store.hit("k", 60), /WRONGPASS/);
});

test("failClosed rules block when the store fails; others still allow", async (t) => {
  t.mock.method(console, "error", () => {});
  const broken: RateLimitStore = { hit: async () => Promise.reject(new Error("down")) };
  const closed = await rateLimit("t", "x", { ...rule, failClosed: true }, broken);
  assert.equal(closed.ok, false);
  assert.equal(closed.retryAfterSeconds, rule.windowSeconds);
  assert.equal((await rateLimit("t", "x", { ...rule, failClosed: false }, broken)).ok, true);
});

test("login, portal-link and sync limits fail closed on a store outage; lead form and webhook limits fail open", async (t) => {
  t.mock.method(console, "error", () => {});
  const broken: RateLimitStore = { hit: async () => Promise.reject(new Error("down")) };

  const login = await rateLimitAll(
    [
      { name: "login-ip", identifier: "203.0.113.7", rule: RATE_LIMITS.loginPerIp },
      { name: "login-email", identifier: "a@example.com", rule: RATE_LIMITS.loginPerEmail },
    ],
    broken,
  );
  assert.equal(login.ok, false);
  assert.ok(login.retryAfterSeconds > 0);

  const leadForm = await rateLimitAll(
    [
      { name: "lead-form-ip", identifier: "203.0.113.7", rule: RATE_LIMITS.leadFormPerIp },
      { name: "lead-form-email", identifier: "a@example.com", rule: RATE_LIMITS.leadFormPerEmail },
    ],
    broken,
  );
  assert.equal(leadForm.ok, true);
  assert.equal((await rateLimit("webhook-ip", "203.0.113.7", RATE_LIMITS.webhookPerIp, broken)).ok, true);

  for (const [name, r] of Object.entries(RATE_LIMITS)) {
    assert.equal(Boolean((r as { failClosed?: boolean }).failClosed), name.startsWith("login") || name.startsWith("portalLink") || name.startsWith("sync"), name);
  }
});

test("off Vercel, client IP comes from the first x-forwarded-for entry", () => {
  const h = new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1", "x-vercel-forwarded-for": "192.0.2.1" });
  assert.equal(clientIpFromHeaders(h, false), "203.0.113.7");
  assert.equal(clientIpFromHeaders(new Headers({ "x-real-ip": "198.51.100.2" }), false), "198.51.100.2");
  assert.equal(clientIpFromHeaders(new Headers(), false), "unknown");
});

test("on Vercel, client IP comes from x-vercel-forwarded-for and never x-forwarded-for", () => {
  const h = new Headers({ "x-vercel-forwarded-for": "192.0.2.1, 10.0.0.1", "x-forwarded-for": "6.6.6.6" });
  assert.equal(clientIpFromHeaders(h, true), "192.0.2.1");
  assert.equal(
    clientIpFromHeaders(new Headers({ "x-forwarded-for": "6.6.6.6", "x-real-ip": "198.51.100.2" }), true),
    "198.51.100.2",
  );
  assert.equal(clientIpFromHeaders(new Headers({ "x-forwarded-for": "6.6.6.6" }), true), "unknown");
});

test("client IP defaults to the VERCEL env var to decide which header to trust", () => {
  const h = new Headers({ "x-vercel-forwarded-for": "192.0.2.1", "x-forwarded-for": "6.6.6.6" });
  const saved = process.env.VERCEL;
  try {
    delete process.env.VERCEL;
    assert.equal(clientIpFromHeaders(h), "6.6.6.6");
    process.env.VERCEL = "1";
    assert.equal(clientIpFromHeaders(h), "192.0.2.1");
  } finally {
    if (saved === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = saved;
  }
});
