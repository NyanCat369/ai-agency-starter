import "server-only";
// Admin reads for client portals (server-only): the client list, the client
// switcher on /dashboard, and a client's stats and meetings as the client sees
// them. Uses the service-role client, and every loader checks
// requireDashboardUser() first. Deliberately not a lib/portal-* module: portal
// code must never reach the service-role client (tests/portal-isolation.test.ts).

import { z } from "zod";
import { CLIENT_SLUG } from "@/lib/admin-clients";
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

/** Active clients for the /dashboard switcher, by name. */
export async function getActiveClients(): Promise<ClientOption[]> {
  await requireDashboardUser();
  const { data, error } = await getSupabaseAdmin().from("clients").select("id, slug, name").eq("active", true).order("name");
  if (error) throw new Error("client list lookup failed");
  return (data ?? []) as ClientOption[];
}

/** The switcher's ?client= value, accepted only if it is a well-formed slug of a listed client. */
export function resolveSelectedClient(value: unknown, clients: ClientOption[]): ClientOption | null {
  if (typeof value !== "string" || !CLIENT_SLUG.test(value)) return null;
  return clients.find((c) => c.slug === value) ?? null;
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
  const db = getSupabaseAdmin();

  const [clients, members, tokens, users] = await Promise.all([
    db.from("clients").select("id, slug, name, active, created_at").order("name"),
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
