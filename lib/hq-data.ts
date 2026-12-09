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
import {
  CLOSED_DAYS,
  isOpenStage,
  MEETING_STATUSES,
  OPEN_STAGES,
  SOURCES,
  STAGES,
  unlinkedMeetings,
  type JkmMeeting,
  type MeetingStatus,
  type Prospect,
  type Stage,
} from "@/lib/hq-pipeline";
import { hqWeek, mergeCalls, type CallItem, type WeekMeeting, type WeekProspectCall } from "@/lib/hq-needs";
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
  /** Non-internal clients and open prospects, for the link pickers. */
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
    db.from("hq_prospects").select("id, company, stage").order("company"),
  ]);
  if (tasks.error) throw new Error("tasks lookup failed");
  if (clients.error) throw new Error("client list lookup failed");
  if (prospects.error) throw new Error("prospect list lookup failed");

  const clientOptions = ((clients.data ?? []) as { id: string; name: string }[]).map((c) => ({ id: c.id, name: c.name }));
  const allProspects = (prospects.data ?? []) as { id: string; company: string; stage: Stage }[];
  // Every prospect's name is shown on its tasks; only open ones can be picked for new tasks.
  const prospectOptions = allProspects.filter((p) => isOpenStage(p.stage)).map((p) => ({ id: p.id, name: p.company }));
  const clientName = new Map(clientOptions.map((c) => [c.id, c.name]));
  const prospectName = new Map(allProspects.map((p) => [p.id, p.company]));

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

// ---------------------------------------------------------------------------
// Pipeline (step 7)
// ---------------------------------------------------------------------------

/** Synced JKM calls this far back (plus every upcoming one) are offered for the pipeline. */
export const UNLINKED_MEETING_DAYS = 30;

export interface PipelineData {
  today: string;
  /** Open prospects, plus won and lost ones whose stage changed in the last 90 days. */
  prospects: Prospect[];
  /** JKM's own synced calls (internal client only) that no prospect links to. */
  unlinked: JkmMeeting[];
  /** Paying clients, for "which client did it become". */
  clients: LinkOption[];
}

const PROSPECT_COLUMNS =
  "id, company, contact_name, email, source, stage, stage_changed_at, call_at, next_action, next_action_on, monthly_value, setup_value, currency, lost_reason, meeting_id, client_id, notes, created_at";

const pick = <T extends string>(values: readonly T[], value: unknown, fallback: T): T => values.find((v) => v === value) ?? fallback;

function toMeeting(row: Record<string, unknown>): JkmMeeting {
  return {
    id: String(row.id),
    company: asText(row.company),
    contactName: asText(row.contact_name),
    meetingAt: asText(row.meeting_at) || null,
    status: pick(MEETING_STATUSES, row.status, "booked"),
  };
}

/**
 * The pipeline: prospects, JKM's synced calls not yet in it, and the status of
 * each linked call (for the "Mark call held?" suggestion). Meetings are read
 * only for JKM's internal client, always filtered by its id.
 */
export async function getPipeline(deps: HqDeps = HQ): Promise<PipelineData> {
  await deps.requireAdmin();
  const db = deps.db();
  const now = (deps.now ?? (() => new Date()))();
  const closedSince = new Date(now.getTime() - CLOSED_DAYS * 86_400_000).toISOString();
  const meetingsSince = new Date(now.getTime() - UNLINKED_MEETING_DAYS * 86_400_000).toISOString();

  const [prospects, allLinks, clients, jkmId] = await Promise.all([
    db.from("hq_prospects").select(PROSPECT_COLUMNS).or(`stage.in.(${OPEN_STAGES.join(",")}),stage_changed_at.gte.${closedSince}`),
    // Every link, including old won/lost prospects, so a call is never offered twice.
    db.from("hq_prospects").select("meeting_id").not("meeting_id", "is", null),
    db.from("clients").select("id, name").eq("internal", false).order("name"),
    internalClientId(db),
  ]);
  if (prospects.error) throw new Error("prospects lookup failed");
  if (allLinks.error) throw new Error("prospect links lookup failed");
  if (clients.error) throw new Error("client list lookup failed");

  const rows = (prospects.data ?? []) as Record<string, unknown>[];
  const linkedIds = ((allLinks.data ?? []) as { meeting_id: string | null }[]).flatMap((r) => (r.meeting_id ? [r.meeting_id] : []));
  const shownLinks = rows.flatMap((r) => (typeof r.meeting_id === "string" ? [r.meeting_id] : []));

  let recent: JkmMeeting[] = [];
  const statusOf = new Map<string, MeetingStatus>();
  if (jkmId) {
    const [recentMeetings, linkedMeetings] = await Promise.all([
      db
        .from("client_meetings")
        .select("id, company, contact_name, meeting_at, status")
        .eq("client_id", jkmId)
        .or(`meeting_at.gte.${meetingsSince},and(meeting_at.is.null,created_at.gte.${meetingsSince})`),
      shownLinks.length
        ? db.from("client_meetings").select("id, status").eq("client_id", jkmId).in("id", shownLinks)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (recentMeetings.error) throw new Error("JKM meetings lookup failed");
    if (linkedMeetings.error) throw new Error("linked meetings lookup failed");
    recent = ((recentMeetings.data ?? []) as Record<string, unknown>[]).map(toMeeting);
    for (const m of (linkedMeetings.data ?? []) as Record<string, unknown>[]) statusOf.set(String(m.id), pick(MEETING_STATUSES, m.status, "booked"));
  }

  return {
    today: hqToday(now),
    prospects: rows.map((r) => {
      const meetingId = typeof r.meeting_id === "string" ? r.meeting_id : null;
      return {
        id: String(r.id),
        company: asText(r.company),
        contactName: asText(r.contact_name),
        email: asText(r.email) || null,
        source: pick(SOURCES, r.source, "other"),
        stage: pick(STAGES, r.stage, "replied"),
        stageChangedAt: asText(r.stage_changed_at),
        callAt: asText(r.call_at) || null,
        nextAction: asText(r.next_action),
        nextActionOn: asText(r.next_action_on) || null,
        monthlyValue: r.monthly_value === null || r.monthly_value === undefined ? null : asText(r.monthly_value),
        setupValue: r.setup_value === null || r.setup_value === undefined ? null : asText(r.setup_value),
        currency: pick(CURRENCIES, r.currency, "USD"),
        lostReason: asText(r.lost_reason),
        meetingId,
        clientId: typeof r.client_id === "string" ? r.client_id : null,
        notes: asText(r.notes),
        createdAt: asText(r.created_at),
        meetingStatus: meetingId ? (statusOf.get(meetingId) ?? null) : null,
      };
    }),
    unlinked: unlinkedMeetings(recent, linkedIds),
    clients: ((clients.data ?? []) as { id: string; name: string }[]).map((c) => ({ id: c.id, name: c.name })),
  };
}

// ---------------------------------------------------------------------------
// Needs you (step 8)
// ---------------------------------------------------------------------------

export interface InboxStatus {
  waiting: number;
  oldestWaitingAt: string | null;
  syncedAt: string | null;
}

export interface NeedsYouData {
  today: string;
  /** Null when there is no internal client or no snapshot has been synced yet. */
  inbox: InboxStatus | null;
  /** This Ljubljana week's calls (JKM meetings and pipeline calls, merged). */
  calls: CallItem[];
}

/**
 * Replies waiting and this week's calls. The snapshot and the meetings are
 * read only for JKM's internal client, always filtered by its id.
 */
export async function getNeedsYou(deps: HqDeps = HQ): Promise<NeedsYouData> {
  await deps.requireAdmin();
  const db = deps.db();
  const now = (deps.now ?? (() => new Date()))();
  const week = hqWeek(now);

  const [jkmId, prospectCalls] = await Promise.all([
    internalClientId(db),
    db.from("hq_prospects").select("id, company, contact_name, call_at, meeting_id").gte("call_at", week.start).lt("call_at", week.end),
  ]);
  if (prospectCalls.error) throw new Error("prospect calls lookup failed");

  let inbox: InboxStatus | null = null;
  let meetings: WeekMeeting[] = [];
  if (jkmId) {
    const [snapshot, weekMeetings] = await Promise.all([
      db.from("hq_inbox_snapshot").select("waiting, oldest_waiting_at, synced_at").eq("client_id", jkmId).maybeSingle(),
      db.from("client_meetings").select("id, company, contact_name, meeting_at, status").eq("client_id", jkmId).gte("meeting_at", week.start).lt("meeting_at", week.end),
    ]);
    if (snapshot.error) throw new Error("inbox snapshot lookup failed");
    if (weekMeetings.error) throw new Error("JKM meetings lookup failed");
    const s = snapshot.data as { waiting?: unknown; oldest_waiting_at?: unknown; synced_at?: unknown } | null;
    if (s) inbox = { waiting: Number(s.waiting) || 0, oldestWaitingAt: asText(s.oldest_waiting_at) || null, syncedAt: asText(s.synced_at) || null };
    meetings = ((weekMeetings.data ?? []) as Record<string, unknown>[]).flatMap((m) =>
      typeof m.meeting_at === "string"
        ? [{ id: String(m.id), company: asText(m.company), contactName: asText(m.contact_name), meetingAt: m.meeting_at, status: pick(MEETING_STATUSES, m.status, "booked") }]
        : [],
    );
  }

  const prospects: WeekProspectCall[] = ((prospectCalls.data ?? []) as Record<string, unknown>[]).flatMap((p) =>
    typeof p.call_at === "string"
      ? [{ id: String(p.id), company: asText(p.company), contactName: asText(p.contact_name), callAt: p.call_at, meetingId: typeof p.meeting_id === "string" ? p.meeting_id : null }]
      : [],
  );

  return { today: hqToday(now), inbox, calls: mergeCalls(meetings, prospects, week) };
}
