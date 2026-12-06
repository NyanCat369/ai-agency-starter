// Guards the legal drafts: the privacy policy reflects the current business
// (cold outreach, no Stripe checkout, no Tally, no cookies), keeps only the
// agreed placeholders, and the pages stay unpublished by default.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const privacy = read("app/(legal)/privacy/page.tsx");
const cookies = read("app/(legal)/cookies/page.tsx");
const terms = read("app/(legal)/terms/page.tsx");

test("legal pages mention no Tally, Stripe or EUR pricing", () => {
  for (const [path, src] of Object.entries({ privacy, cookies, terms })) {
    assert.doesNotMatch(src, /Tally/i, path);
    assert.doesNotMatch(src, /Stripe/i, path);
    assert.doesNotMatch(src, /checkout/i, path);
    assert.doesNotMatch(src, /€|\bEUR\b/, path);
  }
});

test("privacy policy keeps only the agreed placeholders", () => {
  const placeholders = [...privacy.matchAll(/<Missing>([\s\S]*?)<\/Missing>/g)].map((m) => m[1].trim());
  assert.deepEqual(placeholders, ["COMPANY NAME AND REGISTRATION NUMBER", "POSTAL ADDRESS"]);
});

test("privacy policy names the controller, contact and location", () => {
  assert.match(privacy, /Boris Jakimovski/);
  assert.match(privacy, /Ljubljana, Slovenia/);
  assert.match(privacy, /boris@jkmgrowth\.com/);
});

test("privacy policy includes the Article 14 notice for prospects", () => {
  assert.match(privacy, /Article 14/);
  assert.match(privacy, /Apollo\.io/);
  assert.match(privacy, /6\(1\)\(f\)/);
  assert.match(privacy, /not interested/);
  assert.match(privacy, /suppression list/);
  assert.match(privacy, /12 months/);
});

test("privacy policy lists every provider and transfer safeguard", () => {
  for (const provider of ["Vercel", "Supabase", "Google Workspace", "Cal.com", "Anthropic", "Apollo.io", "Upstash"]) {
    assert.match(privacy, new RegExp(provider.replace(".", "\.")), provider);
  }
  assert.doesNotMatch(privacy, /Resend/);
  assert.match(privacy, /Standard Contractual Clauses/);
  assert.match(privacy, /adequacy/);
});

test("privacy policy covers rights, regulators and cookies", () => {
  assert.match(privacy, /ip-rs\.si/);
  assert.match(privacy, /ico\.org\.uk/);
  assert.match(privacy, /does not set any cookies/);
  assert.match(cookies, /does not set any cookies for visitors/);
});

test("legal pages stay unpublished by default", () => {
  assert.match(read("components/legal.tsx"), /process\.env\.LEGAL_PAGES_PUBLISHED === "true"/);
  assert.match(read(".env.example"), /^LEGAL_PAGES_PUBLISHED=$/m);
});
