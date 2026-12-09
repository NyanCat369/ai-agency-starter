// JKM HQ shell (step 2): every /dashboard page is behind requireDashboardUser(),
// the portal preview lives at /dashboard/clients/[slug] and only for listed,
// non-internal clients, and the old ?client= URL redirects only for those.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { previewPath, requirePreviewClient, type ClientOption } from "../lib/admin-portal-data.ts";
import { ARCHIVE_LINK, currentState, NAV_LINKS } from "../app/dashboard/nav-links.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const dashboard = join(root, "app", "dashboard");
const rel = (file: string) => relative(root, file).split(sep).join("/");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const CLIENTS: ClientOption[] = [
  { id: "ca000000-0000-4000-8000-0000000000ca", slug: "acme-it", name: "Acme IT" },
  { id: "cb000000-0000-4000-8000-0000000000cb", slug: "test-msp", name: "Test MSP" },
];

/** Next.js notFound()/redirect() throw; returns the digest of what was thrown. */
async function thrownDigest(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    const digest = (err as { digest?: string }).digest;
    if (typeof digest === "string") return digest;
    throw err;
  }
  throw new Error("expected notFound() or redirect()");
}

// ---------------------------------------------------------------------------
// Every page and the layout check the admin first
// ---------------------------------------------------------------------------
test("the planned HQ pages exist", () => {
  for (const page of ["page.tsx", "layout.tsx", "archive/page.tsx", "clients/page.tsx", "clients/[slug]/page.tsx", "pipeline/page.tsx", "tasks/page.tsx", "checklist/page.tsx", "settings/page.tsx"]) {
    assert.ok(existsSync(join(dashboard, page)), page);
  }
});

test("every /dashboard page and layout awaits requireDashboardUser() before anything else", () => {
  const files = walk(dashboard).filter((f) => /[\\/](page|layout)\.tsx$/.test(f));
  assert.ok(files.length >= 9, `found only ${files.length}`);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const start = source.indexOf("export default async function ");
    assert.ok(start >= 0, `${rel(file)} has no async default export`);
    const body = source.slice(source.indexOf(") {", start) + 3);
    const firstAwait = /\bawait\s+([\w.]+)\(/.exec(body);
    assert.equal(firstAwait?.[1], "requireDashboardUser", `${rel(file)}: first await is ${firstAwait?.[1]}`);
    assert.match(source, /import \{ requireDashboardUser \} from "@\/lib\/supabase-auth";/, rel(file));
  }
});

test("nothing under /dashboard links to the old ?client= preview URL any more", () => {
  for (const file of walk(dashboard)) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /\/dashboard\?client=\$\{/, rel(file));
  }
});

test("the archive still shows the Tally leads view", () => {
  const source = readFileSync(join(dashboard, "archive", "page.tsx"), "utf8");
  assert.match(source, /getRecentLeads\(\), getUpcomingMeetings\(\)/);
});

test("the header says JKM HQ and the old branding is gone", () => {
  const layout = readFileSync(join(dashboard, "layout.tsx"), "utf8");
  assert.match(layout, />JKM HQ</);
  for (const file of walk(dashboard)) {
    const source = readFileSync(file, "utf8");
    for (const gone of ["Lead Intake Agent", "Qualification &amp; booking overview", "bg-gradient-to"]) {
      assert.ok(!source.includes(gone), `${rel(file)} still contains ${gone}`);
    }
  }
});

// ---------------------------------------------------------------------------
// /dashboard/clients/[slug]
// ---------------------------------------------------------------------------
const allowAdmin = { requireAdmin: async () => ({ id: "admin" }), list: async () => CLIENTS };

test("preview: a listed slug resolves to its client", async () => {
  assert.deepEqual(await requirePreviewClient("test-msp", allowAdmin), CLIENTS[1]);
});

test("preview: jkm and unknown or malformed slugs are a 404", async () => {
  const withJkm = { ...allowAdmin, list: async () => [...CLIENTS, { id: "c0000000-0000-4000-8000-00000000004b", slug: "jkm", name: "JKM Growth" }] };
  for (const slug of ["jkm", "unknown-msp", "ACME-IT", "acme-it/../jkm", "", "a", CLIENTS[0].id]) {
    assert.equal(await thrownDigest(requirePreviewClient(slug, withJkm)), "NEXT_HTTP_ERROR_FALLBACK;404", slug);
  }
});

test("preview: the admin check runs before the client list is read", async () => {
  let listed = false;
  const denied = {
    requireAdmin: async () => {
      throw Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login?error=forbidden;307;" });
    },
    list: async () => ((listed = true), CLIENTS),
  };
  assert.match(await thrownDigest(requirePreviewClient("acme-it", denied)), /^NEXT_REDIRECT;replace;\/login/);
  assert.equal(listed, false);
});

test("preview: by default it is gated by requireDashboardUser and the real client list", () => {
  const source = readFileSync(join(root, "lib", "admin-portal-data.ts"), "utf8");
  assert.match(source, /= \{ requireAdmin: requireDashboardUser, list: getActiveClients \}/);
  const page = readFileSync(join(dashboard, "clients", "[slug]", "page.tsx"), "utf8");
  assert.match(page, /const client = await requirePreviewClient\(slug\);/);
});

// ---------------------------------------------------------------------------
// The old /dashboard?client=<slug> URL
// ---------------------------------------------------------------------------
test("old ?client= URL: redirects to the preview only for a listed slug", () => {
  assert.equal(previewPath("acme-it", CLIENTS), "/dashboard/clients/acme-it");
  assert.equal(previewPath("acme-it", CLIENTS, "7"), "/dashboard/clients/acme-it?range=7");
  assert.equal(previewPath("acme-it", CLIENTS, "30"), "/dashboard/clients/acme-it?range=30");
  assert.equal(previewPath("acme-it", CLIENTS, "9999"), "/dashboard/clients/acme-it");
  assert.equal(previewPath("acme-it", CLIENTS, ["7"]), "/dashboard/clients/acme-it");
});

test("old ?client= URL: anything else goes to /dashboard", () => {
  const withJkm = [...CLIENTS, { id: "c0000000-0000-4000-8000-00000000004b", slug: "jkm", name: "JKM Growth" }];
  for (const bad of ["jkm", "", "unknown-msp", "ACME-IT", ["acme-it"], "https://evil.example", "//evil.example", "acme-it?x=1", undefined]) {
    assert.equal(previewPath(bad, withJkm), "/dashboard", JSON.stringify(bad));
  }
});

test("old ?client= URL: the Today page redirects through previewPath and the real client list", () => {
  const source = readFileSync(join(dashboard, "page.tsx"), "utf8");
  assert.match(source, /redirect\(previewPath\(searchParams\.client, await getActiveClients\(\), searchParams\.range\)\)/);
});

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------
test("nav: the links are in the planned order, with Archive last", () => {
  assert.deepEqual(NAV_LINKS.map((l) => l.label), ["Today", "Pipeline", "Clients", "Tasks", "Checklist", "Settings"]);
  assert.equal(ARCHIVE_LINK.href, "/dashboard/archive");
});

test("nav: aria-current marks the current page, and its section on pages below it", () => {
  assert.equal(currentState("/dashboard", "/dashboard"), "page");
  assert.equal(currentState("/dashboard/clients", "/dashboard"), undefined);
  assert.equal(currentState("/dashboard/clients", "/dashboard/clients"), "page");
  assert.equal(currentState("/dashboard/clients/acme-it", "/dashboard/clients"), "true");
  assert.equal(currentState("/dashboard/clientsx", "/dashboard/clients"), undefined);
  assert.equal(currentState("/dashboard/archive", "/dashboard/tasks"), undefined);
});
