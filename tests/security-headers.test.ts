import { test } from "node:test";
import assert from "node:assert/strict";
import nextConfig from "../next.config.mjs";

test("X-Powered-By is disabled", () => {
  assert.equal(nextConfig.poweredByHeader, false);
});

test("security headers apply to every path", async () => {
  assert.ok(nextConfig.headers, "next.config.mjs must define headers()");
  const rules = await nextConfig.headers();
  const global = rules.filter((r: { source: string }) => r.source === "/:path*");
  assert.equal(global.length, 1);
  assert.deepEqual(Object.fromEntries(global[0].headers.map((h: { key: string; value: string }) => [h.key, h.value])), {
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "frame-ancestors 'none'",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Content-Type-Options": "nosniff",
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  });
});

test("portal and magic-link responses are private and not indexed", async () => {
  assert.ok(nextConfig.headers, "next.config.mjs must define headers()");
  const rules = await nextConfig.headers();
  for (const source of ["/portal/:path*", "/auth/:path*"]) {
    const rule = rules.find((r: { source: string }) => r.source === source);
    assert.ok(rule, `${source} needs private headers`);
    assert.deepEqual(Object.fromEntries(rule.headers.map((h: { key: string; value: string }) => [h.key, h.value])), {
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    });
  }
});
