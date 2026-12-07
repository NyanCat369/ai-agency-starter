// Guards the public copy: brand name, no published prices or contract wording
// that the terms don't support, and no links to the disabled enquiry form.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const home = read("app/page.tsx");
const layout = read("app/layout.tsx");
const legal = read("components/legal.tsx");
const publicPages = { "app/page.tsx": home, "app/layout.tsx": layout, "app/login/page.tsx": read("app/login/page.tsx"), "app/(legal)/layout.tsx": read("app/(legal)/layout.tsx") };

test("brand is JKM Growth, never JKM Growth Systems", () => {
  for (const [path, src] of Object.entries(publicPages)) {
    assert.doesNotMatch(src, /JKM Growth Systems/i, path);
    assert.doesNotMatch(src, /"\/logo(-white)?\.png"/, `${path} uses the old logo with "Systems" in the artwork`);
  }
  assert.match(layout, /title: "JKM Growth \|/);
});

test("homepage shows no prices, VAT or no-lock-in wording", () => {
  assert.doesNotMatch(home, /[€£$]\s?\d/);
  assert.doesNotMatch(home, /\bVAT\b/);
  assert.doesNotMatch(home, /lock-in/i);
  assert.doesNotMatch(home, /cancel anytime/i);
  assert.match(home, /How engagements work/);
  assert.match(home, /3-month initial term/);
  assert.match(home, /rolling monthly/);
});

test("homepage has no checkout button", () => {
  assert.doesNotMatch(home, /Start onboarding/);
  assert.doesNotMatch(home, /\/api\/checkout/);
});

test("calls to action use the booking URL, never #audit", () => {
  assert.doesNotMatch(home, /href="#audit"/);
  assert.doesNotMatch(home, /href: "#audit"/);
  assert.doesNotMatch(legal, /#audit/);
  assert.match(home, /bookingUrl\(\)/);
  assert.match(home, /target: "_blank", rel: "noopener noreferrer"/);
  // No embedded scheduler or third-party script.
  assert.doesNotMatch(home, /<iframe|<script|next\/script/);
});

test("lead form code is kept but stays behind its flag", () => {
  assert.match(home, /leadFormEnabled\(\) \?\s*\(\s*<AuditForm \/>/);
});

test("market copy targets MSPs in the UK and US, in en-GB", () => {
  assert.doesNotMatch(home, /UK MSPs?\b/);
  assert.doesNotMatch(layout, /UK MSPs?\b/);
  assert.match(home, /Managed outbound for MSPs in the UK and US/);
  assert.match(layout, /MSPs in the UK and US/);
  assert.match(layout, /<html lang="en-GB"/);
});

test("hero example widget is market-neutral", () => {
  const widget = home.slice(home.indexOf("function OpsWidget"), home.indexOf("/* ---------- Calls to action"));
  assert.ok(widget.length > 0, "OpsWidget not found");
  assert.doesNotMatch(widget, /\bUK\b|\bUS\b|Leeds|London|Britain|United (Kingdom|States)/);
  assert.match(widget, /local time/);
});

test("logo images use the cropped artwork's real dimensions", () => {
  assert.match(home, /"\/logo-jkm-growth\.png": \{ width: 2030, height: 384 \}/);
  assert.match(home, /"\/logo-jkm-growth-white\.png": \{ width: 1994, height: 361 \}/);
  // Width and height live at bytes 16-23 of a PNG's IHDR chunk.
  for (const [file, width, height] of [["logo-jkm-growth.png", 2030, 384], ["logo-jkm-growth-white.png", 1994, 361]] as const) {
    const png = readFileSync(new URL(`../public/${file}`, import.meta.url));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], file);
  }
  for (const path of ["app/login/page.tsx", "app/(legal)/layout.tsx"]) {
    assert.match(publicPages[path as keyof typeof publicPages], /src="\/logo-jkm-growth\.png"[^>]*width=\{2030\} height=\{384\}/, path);
  }
});

test("contact env vars are documented", () => {
  const example = read(".env.example");
  assert.match(example, /^NEXT_PUBLIC_BOOKING_URL=$/m);
  assert.match(example, /^NEXT_PUBLIC_CONTACT_EMAIL=$/m);
  assert.match(example, /^NEXT_PUBLIC_ENABLE_LEAD_FORM=$/m);
});
