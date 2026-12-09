import "server-only";
// JKM HQ reads (server-only): JKM's own outreach numbers and sync token status.
//
// JKM is the internal client (clients.internal, slug 'jkm'; migration 002).
// Every loader runs the admin check first and only then asks for the
// service-role client. Deliberately not a lib/portal-* module: portal code must
// never reach the service-role client (tests/portal-isolation.test.ts).
// Side effects are passed in so this can be tested without a request.

import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { INTERNAL_CLIENT_SLUG } from "@/lib/admin-clients";
import { loadPortalStats, type PortalRange, type PortalStats } from "@/lib/portal-data";
import { getSupabaseAdmin } from "@/lib/supabase";
import { requireDashboardUser } from "@/lib/supabase-auth";

export interface HqDeps {
  /** Redirects (throws) unless the caller is a signed-in, allowlisted admin. */
  requireAdmin: () => Promise<unknown>;
  /** The service-role client. Only called after requireAdmin() has passed. */
  db: () => Pick<SupabaseClient, "from" | "auth">;
  now?: () => Date;
}

const HQ: HqDeps = { requireAdmin: requireDashboardUser, db: getSupabaseAdmin };

/** A sync older than this is flagged on the Outreach section. */
export const SYNC_STALE_HOURS = 26;

export interface InternalSyncStatus {
  hasToken: boolean;
  tokenCreatedAt: string | null;
  lastUsedAt: string | null;
}

/** The internal client's id, or null if migration 002 hasn't created it. */
async function internalClientId(db: Pick<SupabaseClient, "from">): Promise<string | null> {
  const { data, error } = await db
    .from("clients")
    .select("id, internal")
    .eq("slug", INTERNAL_CLIENT_SLUG)
    .eq("internal", true)
    .maybeSingle();
  if (error) throw new Error("internal client lookup failed");
  const row = data as { id?: unknown; internal?: unknown } | null;
  if (!row || row.internal !== true) return null;
  const id = z.uuid().safeParse(row.id);
  return id.success ? id.data : null;
}

/** JKM's own campaign numbers for the last `range` UTC days; null if there is no internal client. */
export async function getOutreachStats(range: PortalRange, deps: HqDeps = HQ): Promise<PortalStats | null> {
  await deps.requireAdmin();
  const db = deps.db();
  const clientId = await internalClientId(db);
  if (!clientId) return null;
  return loadPortalStats(db, clientId, range, (deps.now ?? (() => new Date()))());
}

/** Whether JKM's sync token exists and when it was last used; null if there is no internal client. */
export async function getInternalSyncStatus(deps: HqDeps = HQ): Promise<InternalSyncStatus | null> {
  await deps.requireAdmin();
  const db = deps.db();
  const clientId = await internalClientId(db);
  if (!clientId) return null;
  const { data, error } = await db.from("client_sync_tokens").select("created_at, last_used_at").eq("client_id", clientId).maybeSingle();
  if (error) throw new Error("sync token lookup failed");
  const row = data as { created_at?: string | null; last_used_at?: string | null } | null;
  return { hasToken: Boolean(row), tokenCreatedAt: row?.created_at ?? null, lastUsedAt: row?.last_used_at ?? null };
}

/** "never" with no sync, "stale" if older than SYNC_STALE_HOURS (or unreadable), else "fresh". */
export function syncFreshness(lastSyncedAt: string | null, now: Date): "never" | "stale" | "fresh" {
  if (!lastSyncedAt) return "never";
  const then = Date.parse(lastSyncedAt);
  if (!Number.isFinite(then)) return "stale";
  return now.getTime() - then > SYNC_STALE_HOURS * 60 * 60 * 1000 ? "stale" : "fresh";
}
