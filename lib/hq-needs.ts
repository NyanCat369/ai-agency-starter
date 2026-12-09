// JKM HQ "Needs you": pure helpers, no I/O. Calls this week (merged from JKM's
// synced meetings and the pipeline), overdue setup fees, and short ages.
// Weeks run Monday 00:00 to Monday 00:00 in Europe/Ljubljana.

import { hqToday, ljubljanaToUtc } from "@/lib/hq-format";
import { toCents, type BillingAccount, type Currency } from "@/lib/hq-money";
import type { MeetingStatus } from "@/lib/hq-pipeline";

const DAY_MS = 86_400_000;

/** Calendar date `day` (YYYY-MM-DD) plus `n` days. */
function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/**
 * This Ljubljana week, Monday 00:00 to the next Monday 00:00, as UTC instants.
 * Midnight always exists in Ljubljana (clocks change at 02:00/03:00), so each
 * bound has exactly one instant, in summer and in winter time.
 */
export function hqWeek(now: Date): { monday: string; nextMonday: string; start: string; end: string } {
  const today = hqToday(now);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const monday = addDays(today, -((weekday + 6) % 7));
  const nextMonday = addDays(monday, 7);
  return { monday, nextMonday, start: ljubljanaToUtc(monday, "00:00")!, end: ljubljanaToUtc(nextMonday, "00:00")! };
}

export interface WeekMeeting {
  id: string;
  company: string;
  contactName: string;
  meetingAt: string;
  status: MeetingStatus;
}

export interface WeekProspectCall {
  id: string;
  company: string;
  contactName: string;
  callAt: string;
  meetingId: string | null;
}

export interface CallItem {
  /** Stable key: the meeting id when there is one, else the prospect id. */
  key: string;
  at: string;
  /** The Ljubljana calendar date of the call. */
  day: string;
  company: string;
  contactName: string;
  meetingId: string | null;
  prospectId: string | null;
}

/** Meetings that are off don't need you. */
const OFF: MeetingStatus[] = ["cancelled", "no_show"];

/**
 * One list of this week's calls: JKM's synced meetings plus prospects' call
 * times, merged into one entry when a prospect links that meeting. A merged
 * call takes the synced time and the prospect's (hand-edited) names.
 */
export function mergeCalls(meetings: WeekMeeting[], prospects: WeekProspectCall[], week: { start: string; end: string }): CallItem[] {
  const inWeek = (iso: string) => {
    const t = Date.parse(iso);
    return t >= Date.parse(week.start) && t < Date.parse(week.end);
  };
  const byMeeting = new Map(prospects.filter((p) => p.meetingId).map((p) => [p.meetingId as string, p]));
  const merged = new Set<string>();
  const calls: CallItem[] = [];

  for (const m of meetings) {
    if (OFF.includes(m.status) || !inWeek(m.meetingAt)) continue;
    const p = byMeeting.get(m.id);
    if (p) merged.add(p.id);
    calls.push({
      key: m.id,
      at: m.meetingAt,
      day: hqToday(new Date(m.meetingAt)),
      company: p?.company || m.company,
      contactName: p?.contactName || m.contactName,
      meetingId: m.id,
      prospectId: p?.id ?? null,
    });
  }
  // A prospect whose linked meeting is in this week's synced list follows the
  // meeting (so a cancelled call disappears and nothing is listed twice). A
  // prospect call with no meeting this week is listed on its own.
  const syncedIds = new Set(meetings.map((m) => m.id));
  for (const p of prospects) {
    if (merged.has(p.id) || (p.meetingId && syncedIds.has(p.meetingId)) || !inWeek(p.callAt)) continue;
    calls.push({ key: p.id, at: p.callAt, day: hqToday(new Date(p.callAt)), company: p.company, contactName: p.contactName, meetingId: p.meetingId, prospectId: p.id });
  }
  return calls.sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key));
}

/** Calls today, and the rest of the week after today (earlier days of the week are past). */
export function splitCalls(calls: CallItem[], today: string): { today: CallItem[]; later: CallItem[] } {
  return { today: calls.filter((c) => c.day === today), later: calls.filter((c) => c.day > today) };
}

export interface OverdueFee {
  clientId: string;
  clientName: string;
  cents: number;
  currency: Currency;
  dueOn: string;
}

/** Unpaid setup fees whose due date has passed (before today in Ljubljana), oldest first. */
export function overdueSetupFees(
  rows: { client: { id: string; name: string }; account: (BillingAccount & { setupFeeDueOn: string | null }) | null }[],
  today: string,
): OverdueFee[] {
  return rows
    .flatMap(({ client, account }) => {
      if (!account || account.setupFeePaidOn || !account.setupFeeDueOn || account.setupFeeDueOn >= today) return [];
      const cents = toCents(account.setupFee) ?? 0;
      return cents > 0 ? [{ clientId: client.id, clientName: client.name, cents, currency: account.currency, dueOn: account.setupFeeDueOn }] : [];
    })
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.clientName.localeCompare(b.clientName));
}

/** "45m", "5h", "2d": how long ago, for "oldest 2d" and "synced 5h ago". */
export function shortAge(iso: string, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / (24 * 60))}d`;
}
