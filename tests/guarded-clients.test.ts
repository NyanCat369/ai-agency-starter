import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Preview protection only works if every Supabase and Stripe client is created
// in a module that checks lib/deployment-guard.ts first. This test fails if
// code anywhere else imports those SDKs (type-only imports are fine) or
// creates a client, so new code can't quietly bypass the guard.

const root = fileURLToPath(new URL("../", import.meta.url));
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "tests", "public", "out", "build"]);

const APPROVED: Record<string, { sdk: RegExp; guard: string }[]> = {
  "lib/supabase.ts": [{ sdk: /@supabase\//, guard: "supabaseAccessBlocked()" }],
  "lib/supabase-auth.ts": [{ sdk: /@supabase\//, guard: "supabaseAccessBlocked()" }],
  "proxy.ts": [{ sdk: /@supabase\//, guard: "supabaseAccessBlocked()" }],
  "app/api/checkout/route.ts": [{ sdk: /^stripe(\/|$)/, guard: "isRestrictedDeployment()" }],
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return SKIP_DIRS.has(name) ? [] : sourceFiles(path);
    return /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(name) && !name.endsWith(".d.ts") ? [path] : [];
  });
}

const files = sourceFiles(root).map((path) => ({
  file: relative(root, path).split(sep).join("/"),
  code: readFileSync(path, "utf8"),
}));

// Runtime module specifiers: static/side-effect imports, re-exports, dynamic
// import() and require(). `import type` / `export type` are skipped.
function runtimeSpecifiers(code: string): string[] {
  const patterns = [
    /^\s*import\s+(?!type\b)(?:[^'"]*?\sfrom\s*)?["']([^"']+)["']/gm,
    /^\s*export\s+(?!type\b)[^'"]*?\sfrom\s*["']([^"']+)["']/gm,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  return patterns.flatMap((re) => [...code.matchAll(re)].map((m) => m[1]));
}

const CLIENT_FACTORIES = /\b(createClient|createServerClient|createBrowserClient)\s*\(|\bnew\s+Stripe\s*\(/;

test("scan covers the app's source files", () => {
  const scanned = files.map((f) => f.file);
  for (const expected of ["proxy.ts", "lib/supabase.ts", "lib/dashboard-data.ts", "app/page.tsx", "app/api/checkout/route.ts"]) {
    assert.ok(scanned.includes(expected), `expected ${expected} to be scanned`);
  }
});

test("Supabase and Stripe SDKs are imported only by guarded modules", () => {
  const offenders = files.flatMap(({ file, code }) =>
    runtimeSpecifiers(code)
      .filter((spec) => /^@supabase\//.test(spec) || /^stripe(\/|$)/.test(spec))
      .filter((spec) => !(APPROVED[file] ?? []).some(({ sdk }) => sdk.test(spec)))
      .map((spec) => `${file} imports ${spec}`),
  );
  assert.deepEqual(offenders, [], "route new Supabase/Stripe access through lib/supabase.ts, lib/supabase-auth.ts or a guarded module");
});

test("Supabase and Stripe clients are created only in guarded modules", () => {
  const offenders = files.filter(({ file, code }) => CLIENT_FACTORIES.test(code) && !(file in APPROVED)).map((f) => f.file);
  assert.deepEqual(offenders, []);
});

test("every approved module still checks the deployment guard", () => {
  for (const [file, rules] of Object.entries(APPROVED)) {
    const entry = files.find((f) => f.file === file);
    assert.ok(entry, `${file} is missing; update the approved list`);
    for (const { guard } of rules) assert.ok(entry.code.includes(guard), `${file} no longer calls ${guard}`);
  }
});

test("the scanner recognises the import forms it is meant to catch", () => {
  const sample = [
    `import { createClient } from "@supabase/supabase-js";`,
    `import "@supabase/ssr";`,
    `export { createServerClient } from "@supabase/ssr";`,
    `const m = await import("@supabase/supabase-js");`,
    `const s = require("stripe");`,
    `import type { User } from "@supabase/supabase-js";`,
  ].join("\n");
  assert.deepEqual(runtimeSpecifiers(sample).sort(), [
    "@supabase/ssr",
    "@supabase/ssr",
    "@supabase/supabase-js",
    "@supabase/supabase-js",
    "stripe",
  ]);
  assert.ok(CLIENT_FACTORIES.test("const c = createClient(url, key)"));
  assert.ok(CLIENT_FACTORIES.test("const s = new Stripe(secret)"));
});
