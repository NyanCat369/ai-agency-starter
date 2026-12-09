// JKM HQ date and time formatting: European, day before month, 24-hour,
// Europe/Ljubljana. Used everywhere under /dashboard except the client portal
// preview (/dashboard/clients/[slug]), which must look exactly like the portal.
//
// Pure and client-safe. Strings are assembled by hand from formatToParts with
// a fixed month list, so the output doesn't depend on the runtime's ICU data
// (some versions write "Sept" for en-GB) or on anyone's browser locale.
//
// - Long date:  "9 Dec 2026"
// - Short date: "09.12.2026"
// - Time:       "14:30"
// - Date+time:  "9 Dec 2026, 14:30"
//
// A value may be a Date, an ISO timestamp (shown in Ljubljana time) or a
// calendar date "YYYY-MM-DD" from a `date` column (shown as is, no shifting).

export const HQ_TIMEZONE = "Europe/Ljubljana";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

const wallClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: HQ_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

interface Wall {
  year: number;
  month: number; // 1-12
  day: number;
  /** Null for a calendar date, which has no time. */
  hour: number | null;
  minute: number | null;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** True if `day` (YYYY-MM-DD) is a date that exists (rejects 2026-02-30). */
export function isCalendarDate(day: string): boolean {
  if (!CALENDAR_DATE.test(day)) return false;
  const t = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(day);
}

function wall(value: Date | string): Wall | null {
  if (typeof value === "string" && CALENDAR_DATE.test(value)) {
    if (!isCalendarDate(value)) return null;
    return { year: Number(value.slice(0, 4)), month: Number(value.slice(5, 7)), day: Number(value.slice(8, 10)), hour: null, minute: null };
  }
  const t = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(t)) return null;
  const parts = wallClock.formatToParts(new Date(t));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour") % 24, minute: get("minute") };
}

/** "9 Dec 2026" (long, default) or "09.12.2026" (short); "—" if the value isn't a date. */
export function formatHqDate(value: Date | string, style: "long" | "short" = "long"): string {
  const w = wall(value);
  if (!w) return "—";
  return style === "short" ? `${pad(w.day)}.${pad(w.month)}.${w.year}` : `${w.day} ${MONTHS[w.month - 1]} ${w.year}`;
}

/** "14:30" in Ljubljana; "—" for a calendar date or an invalid value. */
export function formatHqTime(value: Date | string): string {
  const w = wall(value);
  if (!w || w.hour === null || w.minute === null) return "—";
  return `${pad(w.hour)}:${pad(w.minute)}`;
}

/** "9 Dec 2026, 14:30" in Ljubljana; just the date for a calendar date. */
export function formatHqDateTime(value: Date | string): string {
  const w = wall(value);
  if (!w) return "—";
  const date = formatHqDate(value);
  return w.hour === null ? date : `${date}, ${formatHqTime(value)}`;
}

/** "Wed": the weekday in Ljubljana. */
export function formatHqWeekday(value: Date | string): string {
  const w = wall(value);
  if (!w) return "—";
  return WEEKDAYS[new Date(Date.UTC(w.year, w.month - 1, w.day)).getUTCDay()];
}

/** Today's calendar date in Ljubljana, YYYY-MM-DD. */
export function hqToday(now: Date): string {
  const w = wall(now)!;
  return `${w.year}-${pad(w.month)}-${pad(w.day)}`;
}

/**
 * A date typed into an HQ form, as YYYY-MM-DD: "9.12.2026", "09.12.2026" or
 * "2026-12-09". Null if it isn't a real date. Month-first input isn't accepted.
 */
export function parseHqDate(input: string): string | null {
  const text = input.trim();
  const european = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text);
  const day = european ? `${european[3]}-${pad(Number(european[2]))}-${pad(Number(european[1]))}` : text;
  return isCalendarDate(day) ? day : null;
}

/** "9": the day of the month in Ljubljana (for compact calendar badges). */
export function formatHqDayOfMonth(value: Date | string): string {
  const w = wall(value);
  return w ? String(w.day) : "—";
}
