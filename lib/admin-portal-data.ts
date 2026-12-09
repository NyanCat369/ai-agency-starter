import "server-only";
// Admin reads for client portals (server-only): the client list, the client
// switcher on /dashboard, and a client's stats and meetings as the client sees
// them. Uses the service-role client, and every loader checks
// requireDashboardUser() first. Deliberately not a lib/portal-* module: portal
// code must never reach the service-role client (tests/portal-isolation.test.ts).

import { notFound } from "next/navigation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLIENT_SLUG, INTERNAL_CLIENT_SLUG } from "@/lib/admin-clients";
import { loadPortalMeetings, loadPortalStats, type PortalMeeting, type PortalRange, type PortalStats } from "@/lib/portal-data";
import { getSupabaseAdmin } from "@/lib/supabase";
import { requireDashboardUser } from "@/lib/supabase-auth";

export interface ClientOption {
  id: string;
  slug: string;
  name: string;
}

export interface AdminClientSummary extends ClientOption {
  active: boolean;
  createdAt: string;
  members: { userId: string; email: string }[];
  lastSyncedAt: string | null;
  hasSyncToken: boolean;
}

// JKM's internal client (clients.internal) is left out of every list here.

/** Active clients for the /dashboard switcher, by name. */
export async function getActiveClients(): Promise<ClientOption[]> {
  await requireDashboardUser();
  return loadActiveClients(getSupabaseAdmin());
}

export async function loadActiveClients(db: Pick<SupabaseClient, "from">): Promise<ClientOption[]> {
  const { data, error } = await db.from("clients").select("id, slug, name").eq("active", true).eq("internal", false).order("name");
  if (error) throw new Error("client list lookup failed");
  return (data ?? []) as ClientOption[];
}

/**
 * The switcher's ?client= value, accepted only if it is a well-formed slug of a
 * listed client, and never the internal JKM client.
 */
export function resolveSelectedClient(value: unknown, clients: (ClientOption & { internal?: boolean })[]): ClientOption | null {
  if (typeof value !== "string" || !CLIENT_SLUG.test(value) || value === INTERNAL_CLIENT_SLUG) return null;
  return clients.find((c) => c.slug === value && c.internal !== true) ?? null;
}

/** Where the old /dashboard?client=<slug> URL goes: the preview for a listed slug, otherwise /dashboard. */
export function previewPath(value: unknown, clients: ClientOption[], range?: unknown): string {
  const client = resolveSelectedClient(value, clients);
  if (!client) return "/dashboard";
  const keepRange = range === "7" || range === "30" ? `?range=${range}` : "";
  return `/dashboard/clients/${client.slug}${keepRange}`;
}

/**
 * The client for /dashboard/clients/[slug], resolved only against the
 * non-internal client list; anything else (including "jkm") is a 404.
 */
export async function requirePreviewClient(
  slug: unknown,
  deps: { requireAdmin: () => Promise<unknown>; list: () => Promise<ClientOption[]> } = { requireAdmin: requireDashboardUser, list: getActiveClients },
): Promise<ClientOption> {
  await deps.requireAdmin();
  const client = resolveSelectedClient(slug, await deps.list());
  if (!client) notFound();
  return client;
}

export async function getClientStatsForAdmin(clientId: string, range: PortalRange): Promise<PortalStats> {
  await requireDashboardUser();
  return loadPortalStats(getSupabaseAdmin(), z.uuid().parse(clientId), range, new Date());
}

export async function getClientMeetingsForAdmin(clientId: string): Promise<PortalMeeting[]> {
  await requireDashboardUser();
  return loadPortalMeetings(getSupabaseAdmin(), z.uuid().parse(clientId), new Date());
}

/** Every client with its members' emails, last sync time and whether it has a sync token. */
export async function getClientsForAdmin(): Promise<AdminClientSummary[]> {
  await requireDashboardUser();
  return loadClientsForAdmin(getSupabaseAdmin());
}

export async function loadClientsForAdmin(db: Pick<SupabaseClient, "from" | "auth">): Promise<AdminClientSummary[]> {
  const [clients, members, tokens, users] = await Promise.all([
    db.from("clients").select("id, slug, name, active, created_at").eq("internal", false).order("name"),
    db.from("client_members").select("client_id, user_id"),
    db.from("client_sync_tokens").select("client_id"),
    db.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);
  if (clients.error || members.error || tokens.error) throw new Error("client admin lookup failed");
  if (users.error) throw new Error("user lookup failed");

  const emailById = new Map(users.data.users.map((u) => [u.id, u.email ?? "(no email)"]));
  const withToken = new Set((tokens.data ?? []).map((t) => t.client_id as string));
  const rows = (clients.data ?? []) as { id: string; slug: string; name: string; active: boolean; created_at: string }[];

  // Latest sync per client: one small query each (clients are few; stats rows are many).
  const lastSynced = await Promise.all(
    rows.map(async (c) => {
      const { data, error } = await db
        .from("campaign_stats_daily")
        .select("synced_at")
        .eq("client_id", c.id)
        .order("synced_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error("sync time lookup failed");
      return (data as { synced_at?: string } | null)?.synced_at ?? null;
    }),
  );

  return rows.map((c, i) => ({
    id: c.id,
    slug: c.slug,
    name: c.name,
    active: c.active,
    createdAt: c.created_at,
    members: (members.data ?? [])
      .filter((m) => m.client_id === c.id)
      .map((m) => ({ userId: m.user_id as string, email: emailById.get(m.user_id as string) ?? "(unknown user)" }))
      .sort((a, b) => a.email.localeCompare(b.email)),
    lastSyncedAt: lastSynced[i],
    hasSyncToken: withToken.has(c.id),
  }));
}
