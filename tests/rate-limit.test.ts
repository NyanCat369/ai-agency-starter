import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MemoryRateLimitStore,
  UpstashRateLimitStore,
  clientIpFromHeaders,
  hashIdentifier,
  rateLimit,
  rateLimitAll,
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

test("client IP comes from the first x-forwarded-for entry", () => {
  const h = new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" });
  assert.equal(clientIpFromHeaders(h), "203.0.113.7");
  assert.equal(clientIpFromHeaders(new Headers({ "x-real-ip": "198.51.100.2" })), "198.51.100.2");
  assert.equal(clientIpFromHeaders(new Headers()), "unknown");
});
