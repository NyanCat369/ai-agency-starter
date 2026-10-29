import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { handleLeadForm, leadFormEnabled, type LeadFormDeps } from "../lib/lead-form.ts";

function validForm(extra: Record<string, string> = {}): FormData {
  const form = new FormData();
  const fields = { name: "Test Person", email: "test@example.com", message: "Hello", lang: "en", ...extra };
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}

// Records every call, so tests can prove nothing ran.
function spyDeps(overrides: Partial<{ allowed: boolean; ingestStatus: number }> = {}) {
  const calls = { rateLimit: 0, ingest: 0 };
  const deps: LeadFormDeps = {
    withinRateLimit: async () => {
      calls.rateLimit += 1;
      return overrides.allowed ?? true;
    },
    ingest: async () => {
      calls.ingest += 1;
      return { status: overrides.ingestStatus ?? 201 };
    },
  };
  return { deps, calls };
}

beforeEach(() => {
  for (const key of ["NEXT_PUBLIC_ENABLE_LEAD_FORM", "VERCEL", "VERCEL_ENV", "NEXT_PUBLIC_VERCEL_ENV"]) delete process.env[key];
});

test("lead form is off unless explicitly enabled", () => {
  assert.equal(leadFormEnabled(undefined), false);
  assert.equal(leadFormEnabled(""), false);
  assert.equal(leadFormEnabled("false"), false);
  assert.equal(leadFormEnabled("1"), false);
  assert.equal(leadFormEnabled("yes"), false);
  assert.equal(leadFormEnabled("true"), true);
  assert.equal(leadFormEnabled(" TRUE "), true);
});

test("lead form reads NEXT_PUBLIC_ENABLE_LEAD_FORM and defaults to off", () => {
  assert.equal(leadFormEnabled(), false);
  process.env.NEXT_PUBLIC_ENABLE_LEAD_FORM = "true";
  assert.equal(leadFormEnabled(), true);
});

test("action rejects submissions by default without rate limiting or storing anything", async () => {
  const { deps, calls } = spyDeps();
  assert.deepEqual(await handleLeadForm(validForm(), deps), { status: "error", error: "disabled" });
  assert.deepEqual(calls, { rateLimit: 0, ingest: 0 });
});

test("disabled action also ignores honeypot and invalid submissions", async () => {
  const { deps, calls } = spyDeps();
  assert.equal((await handleLeadForm(validForm({ website: "spam" }), deps, false)).error, "disabled");
  assert.equal((await handleLeadForm(new FormData(), deps, false)).error, "disabled");
  assert.deepEqual(calls, { rateLimit: 0, ingest: 0 });
});

test("action accepts a valid submission only when enabled via the env flag", async () => {
  process.env.NEXT_PUBLIC_ENABLE_LEAD_FORM = "true";
  const { deps, calls } = spyDeps();
  assert.deepEqual(await handleLeadForm(validForm(), deps), { status: "success" });
  assert.deepEqual(calls, { rateLimit: 1, ingest: 1 });
});

test("action rejects submissions on a preview even when the form is enabled", async () => {
  const { deps, calls } = spyDeps();
  assert.deepEqual(await handleLeadForm(validForm(), deps, true, true), { status: "error", error: "disabled" });
  process.env.NEXT_PUBLIC_ENABLE_LEAD_FORM = "true";
  process.env.VERCEL_ENV = "preview";
  assert.deepEqual(await handleLeadForm(validForm(), deps), { status: "error", error: "disabled" });
  assert.deepEqual(calls, { rateLimit: 0, ingest: 0 });
});

test("enabled action keeps its existing checks", async () => {
  const honeypot = spyDeps();
  assert.deepEqual(await handleLeadForm(validForm({ website: "spam" }), honeypot.deps, true), { status: "success" });
  assert.deepEqual(honeypot.calls, { rateLimit: 0, ingest: 0 });

  const invalid = spyDeps();
  assert.equal((await handleLeadForm(validForm({ email: "not-an-email" }), invalid.deps, true)).error, "invalid");
  assert.deepEqual(invalid.calls, { rateLimit: 0, ingest: 0 });

  const limited = spyDeps({ allowed: false });
  assert.equal((await handleLeadForm(validForm(), limited.deps, true)).error, "rate_limited");
  assert.deepEqual(limited.calls, { rateLimit: 1, ingest: 0 });

  const failed = spyDeps({ ingestStatus: 500 });
  assert.equal((await handleLeadForm(validForm(), failed.deps, true)).error, "server");
});
