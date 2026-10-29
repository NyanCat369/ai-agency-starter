import { afterEach, beforeEach, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { syncBuiltinESMExports } from "node:module";

// Stripe's Node client talks over node:http/https rather than fetch, so these
// tests trap fetch, http(s).request and raw socket connects. The secret is
// shaped like a live key but is not a real one; nothing leaves the machine.
const STRIPE_LIKE_ENV: Record<string, string> = {
  NEXT_PUBLIC_ENABLE_CHECKOUT: "true",
  STRIPE_SECRET_KEY: "sk_live_test_only_not_a_real_key",
};
const MANAGED_VARS = [...Object.keys(STRIPE_LIKE_ENV), "VERCEL", "VERCEL_ENV", "NEXT_PUBLIC_VERCEL_ENV"];

let outbound: string[] = [];

function setEnv(vars: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

/** A request object that fails as soon as it is sent, like an unreachable host. */
function failingRequest(target: string) {
  outbound.push(target);
  const req = new EventEmitter() as EventEmitter & Record<string, unknown>;
  req.write = () => true;
  req.setTimeout = () => req;
  req.destroy = () => req;
  req.end = () => {
    process.nextTick(() => req.emit("error", new Error("network access is blocked in tests")));
    return req;
  };
  return req;
}

function trapNetwork(t: TestContext) {
  const describe = (options: unknown) => {
    const o = (options ?? {}) as { host?: string; hostname?: string; path?: string };
    return typeof options === "string" ? options : `${o.hostname ?? o.host ?? "?"}${o.path ?? ""}`;
  };
  t.mock.method(https, "request", (options: unknown) => failingRequest(`https://${describe(options)}`));
  t.mock.method(http, "request", (options: unknown) => failingRequest(`http://${describe(options)}`));
  for (const mod of [net, tls] as const) {
    t.mock.method(mod, "connect", (...args: unknown[]) => {
      outbound.push(`socket:${describe(args[0])}`);
      throw new Error("network access is blocked in tests");
    });
  }
  syncBuiltinESMExports();
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    outbound.push(String(input instanceof Request ? input.url : input));
    throw new Error("network access is blocked in tests");
  });
}

async function checkoutRequest() {
  const { NextRequest } = await import("next/server");
  const body = new FormData();
  body.set("lang", "en");
  return new NextRequest("http://localhost/api/checkout", { method: "POST", body });
}

beforeEach((t) => {
  outbound = [];
  // A per-test hook always receives the test's own context.
  trapNetwork(t as TestContext);
  setEnv(STRIPE_LIKE_ENV);
});

afterEach(() => {
  setEnv(Object.fromEntries(MANAGED_VARS.map((key) => [key, undefined])));
  syncBuiltinESMExports();
});

test("preview: checkout returns 404 with checkout enabled and a live-shaped key, making no external calls", async () => {
  setEnv({ VERCEL: "1", VERCEL_ENV: "preview", NEXT_PUBLIC_VERCEL_ENV: "preview" });
  const { POST } = await import("../app/api/checkout/route.ts");
  const res = await POST(await checkoutRequest());
  assert.equal(res.status, 404);
  assert.deepEqual(outbound, []);
});

test("preview: unknown or missing Vercel environment also blocks checkout", async () => {
  const { POST } = await import("../app/api/checkout/route.ts");
  for (const env of [{ VERCEL: "1", VERCEL_ENV: "staging" }, { VERCEL: "1", VERCEL_ENV: undefined }]) {
    setEnv(env);
    assert.equal((await POST(await checkoutRequest())).status, 404);
  }
  assert.deepEqual(outbound, []);
});

test("production: checkout still returns 404 when the checkout flag is off", async () => {
  setEnv({ VERCEL: "1", VERCEL_ENV: "production", NEXT_PUBLIC_ENABLE_CHECKOUT: undefined });
  const { POST } = await import("../app/api/checkout/route.ts");
  assert.equal((await POST(await checkoutRequest())).status, 404);
  assert.deepEqual(outbound, []);
});

test("production: enabled checkout without a Stripe key redirects with an error, as before", async (t) => {
  t.mock.method(console, "error", () => {});
  setEnv({ VERCEL: "1", VERCEL_ENV: "production", STRIPE_SECRET_KEY: undefined });
  const { POST } = await import("../app/api/checkout/route.ts");
  const res = await POST(await checkoutRequest());
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "http://localhost/?checkout=error#pricing");
  assert.deepEqual(outbound, []);
});

test("control: in production, enabled checkout does try to reach Stripe (trapped)", async (t) => {
  t.mock.method(console, "error", () => {});
  setEnv({ VERCEL: "1", VERCEL_ENV: "production", NEXT_PUBLIC_VERCEL_ENV: "production" });
  const { POST } = await import("../app/api/checkout/route.ts");
  const res = await POST(await checkoutRequest());
  assert.ok(outbound.some((target) => target.includes("api.stripe.com")), `expected a Stripe call, saw ${outbound}`);
  // The trapped call fails, so the route takes its existing error redirect.
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "http://localhost/?checkout=error#pricing");
});
