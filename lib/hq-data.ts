import "server-only";
// JKM HQ reads (server-only): JKM's own outreach numbers, sync token status,
// exchange rates, client billing, tasks and the business checklist.
//
// JKM is the internal client (clients.internal, slug 'jkm'; migration 002).
// Every loader runs the admin check first and only then asks for the
// service-role client. Deliberately not a lib/portal-* module: portal code must
// never reach the service-role client (tests/portal-isolation.test.ts).
// Side effects are passed in so this can be tested without a request.

import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { INTERNAL_CLIENT_SLUG } from "@/lib/admin-clients";
import { ACCOUNT_STATUSES, CURRENCIES, type BillingAccount, type Currency, type Rates } from "@/lib/hq-money";
import { hqToday } from "@/lib/hq-format";
import { sortDoneTasks, sortOpenTasks, type ChecklistItem, type OpenTask, type TaskItem } from "@/lib/hq-tasks";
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

// ---------------------------------------------------------------------------
// Billing and exchange rates (step 5)
// ---------------------------------------------------------------------------

export interface FxRate {
  currency: Currency;
  eurPerUnit: string;
  updatedAt: string | null;
}

export interface FxRates {
  /** For the money maths: EUR per unit as stored. */
  rates: Rates;
  /** USD and GBP, in that order, with what is stored (or empty). */
  editable: FxRate[];
  /** The oldest update of USD and GBP, or null if either rate is missing. */
  oldestUpdate: string | null;
}

export interface BillingRow {
  client: { id: string; slug: string; name: string; active: boolean };
  /** Null when no billing details have been entered yet. */
  account: (BillingAccount & {
    plan: string;
    startDate: string | null;
    minTermEnd: string | null;
    notes: string;
  }) | null;
}

const asText = (v: unknown) => (v === null || v === undefined ? "" : String(v));

export function parseFxRows(rows: { currency?: unknown; eur_per_unit?: unknown; updated_at?: unknown }[]): FxRates {
  const byCurrency = new Map(rows.map((r) => [r.currency, r]));
  const rates: Rates = {};
  for (const c of CURRENCIES) {
    const r = byCurrency.get(c);
    if (r && (typeof r.eur_per_unit === "number" || typeof r.eur_per_unit === "string")) rates[c] = r.eur_per_unit;
  }
  const editable = (["USD", "GBP"] as const).map((c) => {
    const r = byCurrency.get(c);
    return { currency: c, eurPerUnit: asText(r?.eur_per_unit), updatedAt: r ? asText(r.updated_at) || null : null };
  });
  const dates = editable.map((e) => e.updatedAt);
  const oldestUpdate = dates.some((d) => d === null) ? null : (dates as string[]).sort()[0];
  return { rates, editable, oldestUpdate };
}

/** The stored exchange rates. */
export async function getFxRates(deps: HqDeps = HQ): Promise<FxRates> {
  await deps.requireAdmin();
  const { data, error } = await deps.db().from("hq_fx_rates").select("currency, eur_per_unit, updated_at");
  if (error) throw new Error("fx rates lookup failed");
  return parseFxRows((data ?? []) as { currency?: unknown; eur_per_unit?: unknown; updated_at?: unknown }[]);
}

/** Every non-internal client with its billing row (or null), by name. */
export async function getBillingOverview(deps: HqDeps = HQ): Promise<BillingRow[]> {
  await deps.requireAdmin();
  const db = deps.db();
  const [clients, accounts] = await Promise.all([
    db.from("clients").select("id, slug, name, active").eq("internal", false).order("name"),
    db
      .from("hq_client_accounts")
      .select("client_id, plan, monthly_fee, currency, setup_fee, setup_fee_due_on, setup_fee_paid_on, start_date, min_term_end, status, ends_on, notes"),
  ]);
  if (clients.error) throw new Error("client list lookup failed");
  if (accounts.error) throw new Error("client accounts lookup failed");

  const byClient = new Map(((accounts.data ?? []) as Record<string, unknown>[]).map((a) => [a.client_id, a]));
  return ((clients.data ?? []) as { id: string; slug: string; name: string; active: boolean }[]).map((c) => {
    const a = byClient.get(c.id);
    const currency = CURRENCIES.find((x) => x === a?.currency);
    const status = ACCOUNT_STATUSES.find((x) => x === a?.status);
    return {
      client: { id: c.id, slug: c.slug, name: c.name, active: c.active },
      account:
        a && currency && status
          ? {
              plan: asText(a.plan),
              monthlyFee: asText(a.monthly_fee) || "0",
              currency,
              setupFee: asText(a.setup_fee) || "0",
              setupFeeDueOn: asText(a.setup_fee_due_on) || null,
              setupFeePaidOn: asText(a.setup_fee_paid_on) || null,
              startDate: asText(a.start_date) || null,
              minTermEnd: asText(a.min_term_end) || null,
              status,
              endsOn: asText(a.ends_on) || null,
              notes: asText(a.notes),
            }
          : null,
    };
  });
}

// ---------------------------------------------------------------------------
// Tasks and checklist (step 6)
// ---------------------------------------------------------------------------

/** Done tasks stay on the list this long. */
export const DONE_TASK_DAYS = 30;

export interface LinkOption {
  id: string;
  name: string;
}

export interface TaskLists {
  today: string;
  open: OpenTask[];
  done: TaskItem[];
  /** Non-internal clients and prospects, for the link pickers. */
  clients: LinkOption[];
  prospects: LinkOption[];
}

/** Open tasks, and tasks done in the last 30 days, with their link names. */
export async function getTasks(deps: HqDeps = HQ): Promise<TaskLists> {
  await deps.requireAdmin();
  const db = deps.db();
  const now = (deps.now ?? (() => new Date()))();
  const since = new Date(now.getTime() - DONE_TASK_DAYS * 86_400_000).toISOString();

  const [tasks, clients, prospects] = await Promise.all([
    db.from("hq_tasks").select("id, title, due_on, done_at, client_id, prospect_id, created_at").or(`done_at.is.null,done_at.gte.${since}`),
    db.from("clients").select("id, name").eq("internal", false).order("name"),
    db.from("hq_prospects").select("id, company").order("company"),
  ]);
  if (tasks.error) throw new Error("tasks lookup failed");
  if (clients.error) throw new Error("client list lookup failed");
  if (prospects.error) throw new Error("prospect list lookup failed");

  const clientOptions = ((clients.data ?? []) as { id: string; name: string }[]).map((c) => ({ id: c.id, name: c.name }));
  const prospectOptions = ((prospects.data ?? []) as { id: string; company: string }[]).map((p) => ({ id: p.id, name: p.company }));
  const clientName = new Map(clientOptions.map((c) => [c.id, c.name]));
  const prospectName = new Map(prospectOptions.map((p) => [p.id, p.name]));

  const items: TaskItem[] = ((tasks.data ?? []) as Record<string, unknown>[]).map((t) => {
    const clientId = (t.client_id as string | null) ?? null;
    const prospectId = (t.prospect_id as string | null) ?? null;
    return {
      id: String(t.id),
      title: asText(t.title),
      dueOn: asText(t.due_on) || null,
      doneAt: asText(t.done_at) || null,
      createdAt: asText(t.created_at),
      clientId,
      prospectId,
      linkName: clientId ? (clientName.get(clientId) ?? null) : prospectId ? (prospectName.get(prospectId) ?? null) : null,
      linkKind: clientId ? "client" : prospectId ? "prospect" : null,
    };
  });

  const today = hqToday(now);
  return { today, open: sortOpenTasks(items, today), done: sortDoneTasks(items), clients: clientOptions, prospects: prospectOptions };
}

/** The business checklist in its sort order. */
export async function getChecklist(deps: HqDeps = HQ): Promise<ChecklistItem[]> {
  await deps.requireAdmin();
  const { data, error } = await deps.db().from("hq_checklist").select("key, label, sort, done_on, note").order("sort");
  if (error) throw new Error("checklist lookup failed");
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    key: asText(r.key),
    label: asText(r.label),
    sort: Number(r.sort) || 0,
    doneOn: asText(r.done_on) || null,
    note: asText(r.note),
  }));
}
