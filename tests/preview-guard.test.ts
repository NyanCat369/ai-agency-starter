import { afterEach, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { leadIngestionBlocked, PREVIEW_INTAKE_ERROR } from "../lib/deployment-guard.ts";

// Stand-ins shaped like real production credentials, so these tests show that
// a preview with production variables configured by mistake still does
// nothing. None of them is a real key, and every outbound request is trapped.
const PRODUCTION_LIKE_ENV: Record<string, string> = {
  SUPABASE_URL: "https://example-project.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test_only_not_a_real_key",
  SUPABASE_ANON_KEY: "sb_publishable_test_only_not_a_real_key",
  ANTHROPIC_API_KEY: "sk-ant-test-only-not-a-real-key",
  RESEND_API_KEY: "re_test_only_not_a_real_key",
  LEAD_ALERT_EMAIL: "alerts@example.com",
  UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "test-only-not-a-real-token",
  WEBHOOK_SECRET: "test-webhook-secret",
  NEXT_PUBLIC_ENABLE_LEAD_FORM: "true",
  ENABLE_LEAD_WEBHOOK: "true",
};

const DEPLOYMENT_VARS = ["VERCEL", "VERCEL_ENV", "NEXT_PUBLIC_VERCEL_ENV"];
const saved = new Map<string, string | undefined>();
const realFetch = globalThis.fetch;
let outbound: string[] = [];

function setEnv(vars: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(vars)) {
    if (!saved.has(key)) saved.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function asPreview() {
  setEnv({ ...PRODUCTION_LIKE_ENV, VERCEL: "1", VERCEL_ENV: "preview", NEXT_PUBLIC_VERCEL_ENV: "preview" });
}

before(() => {
  // Module-level clients (e.g. Anthropic) read their keys on import.
  setEnv(PRODUCTION_LIKE_ENV);
});

beforeEach(() => {
  outbound = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    outbound.push(String(input instanceof Request ? input.url : input));
    throw new Error("network access is blocked in tests");
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const key of DEPLOYMENT_VARS) setEnv({ [key]: undefined });
});

const leadBody = { name: "Test Person", email: "test@example.com", message: "We'd like a call next Tuesday." };

async function webhookRequest(body: unknown) {
  const { NextRequest } = await import("next/server");
  return new NextRequest("http://localhost/api/webhook/lead", {
    method: "POST",
    headers: { "content-type": "application/json", "x-webhook-secret": "test-webhook-secret" },
    body: JSON.stringify(body),
  });
}

test("guard blocks previews and unknown Vercel environments, allows production and development", () => {
  assert.equal(leadIngestionBlocked({ VERCEL: "1", VERCEL_ENV: "preview" }), true);
  assert.equal(leadIngestionBlocked({ VERCEL_ENV: " Preview " }), true);
  assert.equal(leadIngestionBlocked({ NEXT_PUBLIC_VERCEL_ENV: "preview" }), true);
  assert.equal(leadIngestionBlocked({ VERCEL_ENV: "production", NEXT_PUBLIC_VERCEL_ENV: "preview" }), true);
  assert.equal(leadIngestionBlocked({ VERCEL: "1", VERCEL_ENV: "staging" }), true);
  assert.equal(leadIngestionBlocked({ VERCEL: "1" }), true, "on Vercel with no environment name");
  assert.equal(leadIngestionBlocked({ VERCEL: "1", VERCEL_ENV: "production" }), false);
  assert.equal(leadIngestionBlocked({ VERCEL: "1", VERCEL_ENV: "development" }), false);
  assert.equal(leadIngestionBlocked({}), false, "local or non-Vercel hosting");
});

test("preview: Tally-style webhook is rejected before rate limiting, storage, AI or email", async () => {
  asPreview();
  const { POST } = await import("../app/api/webhook/lead/route.ts");
  const tally = { data: { responseId: "resp_1", fields: [{ label: "Name", value: "Test" }, { label: "Message", value: "Hi" }] } };
  const res = await POST(await webhookRequest(tally));
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: PREVIEW_INTAKE_ERROR });
  assert.deepEqual(outbound, []);
});

test("preview: ingestLead refuses to store or process a lead", async () => {
  asPreview();
  const { ingestLead, LeadPayloadSchema } = await import("../lib/lead-intake.ts");
  const result = await ingestLead(LeadPayloadSchema.parse(leadBody), leadBody);
  assert.equal(result.status, 503);
  assert.deepEqual(outbound, []);
});

test("preview: lead form action refuses submissions even with the form flag on", async () => {
  asPreview();
  const { submitLead } = await import("../app/actions.ts");
  const form = new FormData();
  for (const [key, value] of Object.entries(leadBody)) form.set(key, value);
  assert.deepEqual(await submitLead({ status: "idle" }, form), { status: "error", error: "disabled" });
  assert.deepEqual(outbound, []);
});

test("preview: AI qualification and hot-lead alerts do nothing", async () => {
  asPreview();
  const { qualifyLead } = await import("../lib/ai-qualifier.ts");
  const { sendHotLeadAlert } = await import("../lib/lead-alert.ts");
  await assert.rejects(qualifyLead({ message: "Hello" }), { message: PREVIEW_INTAKE_ERROR });
  await sendHotLeadAlert({ leadId: "test", name: "Test", score: 90, summary: "s", intent: "i" });
  assert.deepEqual(outbound, []);
});

test("control: in production the same webhook request does reach outside services", async (t) => {
  setEnv({ VERCEL: "1", VERCEL_ENV: "production", NEXT_PUBLIC_VERCEL_ENV: "production" });
  // The trapped calls fail, and the pipeline logs each failure; keep output readable.
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "warn", () => {});
  const { POST } = await import("../app/api/webhook/lead/route.ts");
  const res = await POST(await webhookRequest(leadBody));
  assert.notEqual(res.status, 503);
  assert.ok(outbound.length > 0, "expected the pipeline to attempt network calls (all trapped)");
});
