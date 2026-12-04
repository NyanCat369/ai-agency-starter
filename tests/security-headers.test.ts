import { test } from "node:test";
import assert from "node:assert/strict";
import nextConfig from "../next.config.mjs";

test("X-Powered-By is disabled", () => {
  assert.equal(nextConfig.poweredByHeader, false);
});

test("security headers apply to every path", async () => {
  assert.ok(nextConfig.headers, "next.config.mjs must define headers()");
  const rules = await nextConfig.headers();
  assert.equal(rules.length, 1);
  assert.equal(rules[0].source, "/:path*");
  assert.deepEqual(Object.fromEntries(rules[0].headers.map((h: { key: string; value: string }) => [h.key, h.value])), {
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "frame-ancestors 'none'",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Content-Type-Options": "nosniff",
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  });
});
