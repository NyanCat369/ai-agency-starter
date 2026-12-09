// JKM HQ sales pipeline: pure ordering, grouping and value maths, no I/O.
// Values use the same integer-cent maths as lib/hq-money.ts; next-action dates
// are calendar dates compared with the Ljubljana "today" (hqToday).

import { CURRENCIES, sumEur, toCents, type ByCurrency, type Currency, type EurTotal, type Rates } from "@/lib/hq-money";

export const STAGES = ["replied", "call_booked", "call_held", "proposal_sent", "won", "lost"] as const;
export type Stage = (typeof STAGES)[number];

/** Stages still in play, in pipeline order. */
export const OPEN_STAGES = ["replied", "call_booked", "call_held", "proposal_sent"] as const satisfies readonly Stage[];
/** Won and lost prospects stay on the pipeline page this long after their stage changed. */
export const CLOSED_DAYS = 90;

export const STAGE_LABELS: Record<Stage, string> = {
  replied: "Replied",
  call_booked: "Call booked",
  call_held: "Call held",
  proposal_sent: "Proposal sent",
  won: "Won",
  lost: "Lost",
};

export const SOURCES = ["outreach", "referral", "inbound", "other"] as const;
export type Source = (typeof SOURCES)[number];

export const MEETING_STATUSES = ["booked", "held", "no_show", "cancelled", "rescheduled"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export interface Prospect {
  id: string;
  company: string;
  contactName: string;
  email: string | null;
  source: Source;
  stage: Stage;
  stageChangedAt: string;
  callAt: string | null;
  nextAction: string;
  nextActionOn: string | null;
  monthlyValue: string | null;
  setupValue: string | null;
  currency: Currency;
  lostReason: string;
  meetingId: string | null;
  clientId: string | null;
  notes: string;
  createdAt: string;
  /** Status of the linked JKM meeting, if any (from the sync). */
  meetingStatus: MeetingStatus | null;
}

export const isOpenStage = (stage: Stage) => (OPEN_STAGES as readonly Stage[]).includes(stage);

/** Within a stage: next action date first (empty last), then call time, then oldest. */
function compareInStage(a: Prospect, b: Prospect): number {
  const byAction = (a.nextActionOn ?? "9999-12-31").localeCompare(b.nextActionOn ?? "9999-12-31");
  if (byAction) return byAction;
  const byCall = (a.callAt ?? "9999").localeCompare(b.callAt ?? "9999");
  return byCall || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

/** Open prospects grouped in pipeline order (empty stages included), and won/lost, most recent first. */
export function groupPipeline(prospects: Prospect[]): { open: { stage: Stage; prospects: Prospect[] }[]; won: Prospect[]; lost: Prospect[] } {
  const open = OPEN_STAGES.map((stage) => ({ stage, prospects: prospects.filter((p) => p.stage === stage).sort(compareInStage) }));
  const recent = (stage: Stage) =>
    prospects.filter((p) => p.stage === stage).sort((a, b) => b.stageChangedAt.localeCompare(a.stageChangedAt) || a.id.localeCompare(b.id));
  return { open, won: recent("won"), lost: recent("lost") };
}

/** How many prospects are in each stage. */
export function stageCounts(prospects: Prospect[]): Record<Stage, number> {
  const counts = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  for (const p of prospects) counts[p.stage] += 1;
  return counts;
}

/** Monthly value of open prospects (replied … proposal_sent), per currency in cents. */
export function openMonthlyByCurrency(prospects: Prospect[]): ByCurrency {
  const sums: ByCurrency = { USD: 0, GBP: 0, EUR: 0 };
  for (const p of prospects) {
    if (!isOpenStage(p.stage) || !CURRENCIES.includes(p.currency)) continue;
    sums[p.currency] += toCents(p.monthlyValue) ?? 0;
  }
  return sums;
}

/** Open pipeline value per month in EUR; null with the missing currencies when a rate is missing. */
export function openPipelineEur(prospects: Prospect[], rates: Rates): EurTotal {
  return sumEur(openMonthlyByCurrency(prospects), rates);
}

/** Open prospects with a next-action date, soonest first (overdue flagged), up to `limit`. */
export function nextActions(prospects: Prospect[], today: string, limit = 5): (Prospect & { overdue: boolean })[] {
  return prospects
    .filter((p) => isOpenStage(p.stage) && p.nextActionOn)
    .sort((a, b) => (a.nextActionOn as string).localeCompare(b.nextActionOn as string) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((p) => ({ ...p, overdue: (p.nextActionOn as string) < today }));
}

/** True when the linked JKM call was held but the prospect still says call booked. Only ever a suggestion. */
export function suggestCallHeld(p: Prospect): boolean {
  return p.stage === "call_booked" && p.meetingStatus === "held";
}

export interface JkmMeeting {
  id: string;
  company: string;
  contactName: string;
  meetingAt: string | null;
  status: MeetingStatus;
}

/** Synced JKM calls that no prospect links to yet, soonest first (undated last). */
export function unlinkedMeetings(meetings: JkmMeeting[], linkedMeetingIds: Iterable<string>): JkmMeeting[] {
  const linked = new Set(linkedMeetingIds);
  return meetings
    .filter((m) => !linked.has(m.id))
    .sort((a, b) => (a.meetingAt ?? "9999").localeCompare(b.meetingAt ?? "9999") || a.id.localeCompare(b.id));
}
