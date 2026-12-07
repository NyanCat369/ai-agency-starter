import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { leadWebhookEnabled } from "../lib/lead-webhook.ts";

const VARS = ["ENABLE_LEAD_WEBHOOK", "WEBHOOK_SECRET", "VERCEL", "VERCEL_ENV", "NEXT_PUBLIC_VERCEL_ENV", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];
const realFetch = globalThis.fetch;
let outbound: string[] = [];

beforeEach(() => {
  for (const key of VARS) delete process.env[key];
  outbound = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    outbound.push(String(input instanceof Request ? input.url : input));
    throw new Error("network access is blocked in tests");
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

async function post(secret?: string) {
  const { NextRequest } = await import("next/server");
  const { POST } = await import("../app/api/webhook/lead/route.ts");
  return POST(
    new NextRequest("http://localhost/api/webhook/lead", {
      method: "POST",
      headers: { "content-type": "application/json", ...(secret ? { "x-webhook-secret": secret } : {}) },
      body: JSON.stringify({ name: "Test", email: "test@example.com", message: "Hello" }),
    }),
  );
}

test("webhook flag is on only for the exact string true", () => {
  assert.equal(leadWebhookEnabled(undefined), false);
  assert.equal(leadWebhookEnabled(""), false);
  assert.equal(leadWebhookEnabled("false"), false);
  assert.equal(leadWebhookEnabled("1"), false);
  assert.equal(leadWebhookEnabled("TRUE"), false);
  assert.equal(leadWebhookEnabled(" true "), false);
  assert.equal(leadWebhookEnabled("true"), true);
});

test("webhook flag reads ENABLE_LEAD_WEBHOOK and defaults to off", () => {
  assert.equal(leadWebhookEnabled(), false);
  process.env.ENABLE_LEAD_WEBHOOK = "true";
  assert.equal(leadWebhookEnabled(), true);
});

test("webhook returns 404 when the flag is off, even in dev with no secret configured", async () => {
  // Before the flag existed, dev with no WEBHOOK_SECRET accepted unauthenticated requests.
  const res = await post();
  assert.equal(res.status, 404);
  assert.deepEqual(outbound, []);
});

test("webhook returns 404 when the flag is off in production with a valid secret", async () => {
  Object.assign(process.env, { VERCEL: "1", VERCEL_ENV: "production", WEBHOOK_SECRET: "s3cret" });
  const res = await post("s3cret");
  assert.equal(res.status, 404);
  assert.deepEqual(outbound, []);
});

test("with the flag on, the webhook still requires the secret", async () => {
  Object.assign(process.env, { ENABLE_LEAD_WEBHOOK: "true", WEBHOOK_SECRET: "s3cret" });
  assert.equal((await post()).status, 401);
  assert.equal((await post("wrong!")).status, 401);
  assert.deepEqual(outbound, []);
});
