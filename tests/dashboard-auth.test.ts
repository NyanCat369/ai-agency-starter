import { test } from "node:test";
import assert from "node:assert/strict";
import { isAllowedDashboardEmail, parseAllowedEmails, safeDashboardRedirect } from "../lib/dashboard-auth.ts";

test("parses allowlist with mixed separators and casing", () => {
  assert.deepEqual(parseAllowedEmails(" Owner@JKM.example, ops@jkm.example;\nsales@jkm.example "), [
    "owner@jkm.example",
    "ops@jkm.example",
    "sales@jkm.example",
  ]);
});

test("empty allowlist allows nobody (fails closed)", () => {
  assert.deepEqual(parseAllowedEmails(undefined), []);
  assert.equal(isAllowedDashboardEmail("owner@jkm.example", []), false);
});

test("only allowlisted emails are allowed, case-insensitively", () => {
  const allowed = ["owner@jkm.example"];
  assert.equal(isAllowedDashboardEmail("OWNER@jkm.example", allowed), true);
  assert.equal(isAllowedDashboardEmail("intruder@jkm.example", allowed), false);
  assert.equal(isAllowedDashboardEmail(null, allowed), false);
  assert.equal(isAllowedDashboardEmail("", allowed), false);
});

test("post-login redirect only accepts dashboard paths", () => {
  assert.equal(safeDashboardRedirect("/dashboard"), "/dashboard");
  assert.equal(safeDashboardRedirect("/dashboard/leads"), "/dashboard/leads");
  assert.equal(safeDashboardRedirect("https://evil.example/dashboard"), "/dashboard");
  assert.equal(safeDashboardRedirect("//evil.example"), "/dashboard");
  assert.equal(safeDashboardRedirect("/dashboardx"), "/dashboard");
  assert.equal(safeDashboardRedirect(undefined), "/dashboard");
});
