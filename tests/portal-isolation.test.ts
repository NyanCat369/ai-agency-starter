// Portal code must only ever read through the user's own session, so Row Level
// Security applies. This fails if any file under app/portal, or any lib/portal-*
// module, reaches the service-role client (lib/supabase.ts) or getSupabaseAdmin,
// directly or through another module it imports.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SERVICE_ROLE_MODULE = join(root, "lib", "supabase.ts");
const EXTENSIONS = [".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx", "/index.js"];
const SOURCE = /\.(ts|tsx|js|mjs)$/;

const rel = (file: string) => relative(root, file).split(sep).join("/");

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : SOURCE.test(name) ? [path] : [];
  });
}

/** Portal entry points: everything under app/portal and app/auth, plus lib/portal-*. */
export function portalEntryFiles(): string[] {
  const lib = readdirSync(join(root, "lib"))
    .filter((name) => name.startsWith("portal-") && SOURCE.test(name))
    .map((name) => join(root, "lib", name));
  return [...walk(join(root, "app", "portal")), ...walk(join(root, "app", "auth")), ...lib];
}

// Static imports, re-exports, dynamic import() and require().
const SPECIFIERS = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g;

function resolveImport(from: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = join(root, specifier.slice(2));
  else if (specifier.startsWith(".")) base = resolve(dirname(from), specifier);
  else return null; // packages
  return [base, ...EXTENSIONS.map((ext) => base + ext)].find((p) => existsSync(p) && statSync(p).isFile()) ?? null;
}

/** Returns each violation as the import chain that leads to it. */
export function findServiceRoleImports(entries: string[]): string[] {
  const violations: string[] = [];
  for (const entry of entries) {
    const seen = new Set<string>();
    const stack: string[][] = [[entry]];
    while (stack.length) {
      const chain = stack.pop()!;
      const file = chain[chain.length - 1];
      if (seen.has(file)) continue;
      seen.add(file);
      const source = readFileSync(file, "utf8");
      if (file !== SERVICE_ROLE_MODULE && /\bgetSupabaseAdmin\b/.test(source)) {
        violations.push(`${chain.map(rel).join(" -> ")} uses getSupabaseAdmin`);
      }
      for (const [, specifier] of source.matchAll(SPECIFIERS)) {
        const target = resolveImport(file, specifier);
        if (!target) continue;
        if (target === SERVICE_ROLE_MODULE) {
          violations.push(`${[...chain, target].map(rel).join(" -> ")}`);
          continue;
        }
        stack.push([...chain, target]);
      }
    }
  }
  return [...new Set(violations)];
}

test("portal code never reaches the service-role client", () => {
  const entries = portalEntryFiles();
  for (const expected of ["lib/portal-auth.ts", "lib/portal-login.ts", "app/portal/page.tsx", "app/portal/login/actions.ts", "app/auth/confirm/route.ts"]) {
    assert.ok(entries.some((f) => rel(f) === expected), `${expected} should be checked`);
  }
  assert.deepEqual(findServiceRoleImports(entries), []);
});

test("the check catches direct and indirect service-role imports", () => {
  // lib/dashboard-data.ts imports the service-role client directly, and
  // app/dashboard/archive/page.tsx reaches it through lib/dashboard-data.ts.
  const direct = findServiceRoleImports([join(root, "lib", "dashboard-data.ts")]);
  assert.ok(direct.some((v) => v === "lib/dashboard-data.ts -> lib/supabase.ts"), direct.join("\n"));
  assert.ok(direct.some((v) => v.includes("uses getSupabaseAdmin")), direct.join("\n"));

  const indirect = findServiceRoleImports([join(root, "app", "dashboard", "archive", "page.tsx")]);
  assert.ok(
    indirect.some((v) => v === "app/dashboard/archive/page.tsx -> lib/dashboard-data.ts -> lib/supabase.ts"),
    indirect.join("\n"),
  );
});

test("lib/supabase-auth.ts (the session client) is not mistaken for the service-role client", () => {
  assert.deepEqual(findServiceRoleImports([join(root, "lib", "supabase-auth.ts")]), []);
});

test("admin portal loaders are outside the portal scan, and the checker would flag them", () => {
  const entries = portalEntryFiles().map(rel);
  assert.ok(!entries.includes("lib/admin-portal-data.ts"), "admin loaders must not be named lib/portal-*");
  assert.ok(!entries.some((f) => f.startsWith("app/dashboard/")));
  const admin = findServiceRoleImports([join(root, "lib", "admin-portal-data.ts")]);
  assert.ok(admin.some((v) => v === "lib/admin-portal-data.ts -> lib/supabase.ts"), admin.join("\n"));
});
