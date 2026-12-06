import "server-only";
// Client portal data (server-only).
//
// Reads ONLY through the signed-in user's session client (anon key, cookies),
// so Row Level Security applies, and every query also filters by the clientId
// from requirePortalUser(): the filter is the first line, RLS the backstop.
// Never import lib/supabase.ts here; tests/portal-isolation.test.ts enforces it.
//
// The maths are pure functions below the loaders, exported for tests.

import { requirePortalUser, type PortalSessionClient } from "@/lib/portal-auth";
import { createSupabaseAuthClient } from "@/lib/supabase-auth";

export type PortalRange = 7 | 30;
export const DEFAULT_RANGE: PortalRange = 30;

export interface DailyStat {
  day: string; // YYYY-MM-DD (UTC)
  sent: number;
  delivered: number; // sent minus bounces, never negative
  replies: number;
  positiveReplies: number;
  meetingsBooked: number;
  bounces: number;
  optOuts: number;
}

export interface PortalTotals {
  sent: number;
  delivered: number;
  replies: number;
  replyRate: number; // 0..1, 0 when nothing was sent
  positiveReplies: number;
  meetingsBooked: number;
  bounces: number;
  bounceRate: number; // 0..1, 0 when nothing was sent
  optOuts: number;
}

export interface PortalStats {
  range: PortalRange;
  from: string;
  to: string;
  days: DailyStat[];
  totals: PortalTotals;
  lastSyncedAt: string | null;
}

export type MeetingStatus = "booked" | "held" | "no_show" | "cancelled" | "rescheduled";

export interface PortalMeeting {
  id: string;
  company: string;
  contactName: string;
  meetingAt: string | null;
  status: MeetingStatus;
  when: "upcoming" | "past" | "undated";
}

/** A campaign_stats_daily row as stored (snake_case, counts may arrive as strings). */
export interface StatsRow {
  day: string;
  sent: number | string | null;
  replies: number | string | null;
  positive_replies: number | string | null;
  meetings_booked: number | string | null;
  bounces: number | string | null;
  opt_outs: number | string | null;
}

export interface MeetingRow {
  id: string;
  company: string | null;
  contact_name: string | null;
  meeting_at: string | null;
  status: string | null;
  created_at: string;
}

const MEETING_LIMIT = 50;
const PAST_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Loaders
// ---------------------------------------------------------------------------

/** Stats for the signed-in member's own client, for the last `range` UTC days. */
export async function getPortalStats(range: PortalRange): Promise<PortalStats> {
  const { clientId } = await requirePortalUser();
  return loadPortalStats(await createSupabaseAuthClient(), clientId, range, new Date());
}

/** Upcoming meetings, then the last 30 days, then undated ones; at most 50. */
export async function getPortalMeetings(): Promise<PortalMeeting[]> {
  const { clientId } = await requirePortalUser();
  return loadPortalMeetings(await createSupabaseAuthClient(), clientId, new Date());
}

export async function loadPortalStats(
  supabase: PortalSessionClient,
  clientId: string,
  range: PortalRange,
  now: Date,
): Promise<PortalStats> {
  const days = utcDays(range, now);
  const from = days[0];
  const to = days[days.length - 1];

  const [rows, latest] = await Promise.all([
    supabase
      .from("campaign_stats_daily")
      .select("day, sent, replies, positive_replies, meetings_booked, bounces, opt_outs")
      .eq("client_id", clientId)
      .gte("day", from)
      .lte("day", to)
      .order("day", { ascending: true }),
    supabase
      .from("campaign_stats_daily")
      .select("synced_at")
      .eq("client_id", clientId)
      .order("synced_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (rows.error) throw new Error("portal stats lookup failed");
  if (latest.error) throw new Error("portal sync time lookup failed");

  const filled = fillDays((rows.data ?? []) as StatsRow[], days);
  return {
    range,
    from,
    to,
    days: filled,
    totals: summarise(filled),
    lastSyncedAt: (latest.data as { synced_at?: string } | null)?.synced_at ?? null,
  };
}

export async function loadPortalMeetings(
  supabase: PortalSessionClient,
  clientId: string,
  now: Date,
): Promise<PortalMeeting[]> {
  const since = new Date(now.getTime() - PAST_DAYS * DAY_MS).toISOString();
  const { data, error } = await supabase
    .from("client_meetings")
    .select("id, company, contact_name, meeting_at, status, created_at")
    .eq("client_id", clientId)
    .or(`meeting_at.gte.${since},meeting_at.is.null`)
    .order("meeting_at", { ascending: true, nullsFirst: false })
    .limit(500);
  if (error) throw new Error("portal meetings lookup failed");
  return orderMeetings((data ?? []) as MeetingRow[], now);
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** ?range= value -> 7 or 30. Anything else (including arrays and "07") is the default. */
export function parseRange(value: unknown): PortalRange {
  if (value === "7" || value === 7) return 7;
  if (value === "30" || value === 30) return 30;
  return DEFAULT_RANGE;
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** The last `range` UTC calendar days, oldest first, ending today (UTC). */
export function utcDays(range: PortalRange, now: Date): string[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: range }, (_, i) => isoDay(new Date(today - (range - 1 - i) * DAY_MS)));
}

/** A non-negative integer from a stored count; anything else is 0. */
export function count(value: unknown): number {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** One entry per day in `days`, zero-filled where there is no row. Rows outside `days` are ignored. */
export function fillDays(rows: StatsRow[], days: string[]): DailyStat[] {
  const byDay = new Map(rows.map((row) => [String(row.day).slice(0, 10), row]));
  return days.map((day) => {
    const row = byDay.get(day);
    const sent = count(row?.sent);
    const bounces = count(row?.bounces);
    return {
      day,
      sent,
      delivered: Math.max(0, sent - bounces),
      replies: count(row?.replies),
      positiveReplies: count(row?.positive_replies),
      meetingsBooked: count(row?.meetings_booked),
      bounces,
      optOuts: count(row?.opt_outs),
    };
  });
}

/** numerator / denominator, or 0 when the denominator is 0 (or less). */
export function rate(numerator: number, denominator: number): number {
  return denominator > 0 ? numerator / denominator : 0;
}

export function summarise(days: DailyStat[]): PortalTotals {
  const sum = (key: keyof Omit<DailyStat, "day">) => days.reduce((total, d) => total + d[key], 0);
  const sent = sum("sent");
  const bounces = sum("bounces");
  const replies = sum("replies");
  return {
    sent,
    delivered: Math.max(0, sent - bounces),
    replies,
    replyRate: rate(replies, sent),
    positiveReplies: sum("positiveReplies"),
    meetingsBooked: sum("meetingsBooked"),
    bounces,
    bounceRate: rate(bounces, sent),
    optOuts: sum("optOuts"),
  };
}

const STATUSES = new Set<MeetingStatus>(["booked", "held", "no_show", "cancelled", "rescheduled"]);

/**
 * Upcoming (meeting_at >= now, soonest first), then past meetings from the
 * last 30 days (most recent first), then undated ones created in the last
 * 30 days (newest first). At most `limit`.
 */
export function orderMeetings(rows: MeetingRow[], now: Date, limit = MEETING_LIMIT): PortalMeeting[] {
  const nowMs = now.getTime();
  const since = nowMs - PAST_DAYS * DAY_MS;
  const time = (iso: string | null) => (iso ? Date.parse(iso) : NaN);
  const toMeeting = (row: MeetingRow, when: PortalMeeting["when"]): PortalMeeting => ({
    id: row.id,
    company: row.company?.trim() || "—",
    contactName: row.contact_name?.trim() || "—",
    meetingAt: when === "undated" ? null : row.meeting_at,
    status: STATUSES.has(row.status as MeetingStatus) ? (row.status as MeetingStatus) : "booked",
    when,
  });

  const dated = rows.filter((r) => Number.isFinite(time(r.meeting_at)));
  const upcoming = dated.filter((r) => time(r.meeting_at) >= nowMs).sort((a, b) => time(a.meeting_at) - time(b.meeting_at));
  const past = dated
    .filter((r) => time(r.meeting_at) < nowMs && time(r.meeting_at) >= since)
    .sort((a, b) => time(b.meeting_at) - time(a.meeting_at));
  const undated = rows
    .filter((r) => !Number.isFinite(time(r.meeting_at)) && Date.parse(r.created_at) >= since)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  return [
    ...upcoming.map((r) => toMeeting(r, "upcoming")),
    ...past.map((r) => toMeeting(r, "past")),
    ...undated.map((r) => toMeeting(r, "undated")),
  ].slice(0, Math.max(0, limit));
}

/** 0.0483 -> "4.8%". */
export function formatPercent(value: number): string {
  return `${(Number.isFinite(value) ? value * 100 : 0).toFixed(1)}%`;
}

const numberFormat = new Intl.NumberFormat("en-GB");
export const formatCount = (value: number) => numberFormat.format(value);

const relative = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" });

/** "just now", "5 minutes ago", "3 hours ago", "yesterday", "12 days ago". */
export function relativeTime(iso: string, now: Date): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "unknown";
  const seconds = Math.round((now.getTime() - then) / 1000);
  if (seconds < 60) return "just now"; // also covers small clock skew into the future
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return relative.format(-minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return relative.format(-hours, "hour");
  return relative.format(-Math.floor(hours / 24), "day");
}

/** A round axis maximum at or above `value`: 1, 2, 5 or 10 times a power of ten (minimum 1). */
export function niceMax(value: number): number {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 5, 10]) if (step * power >= value) return step * power;
  return 10 * power;
}
