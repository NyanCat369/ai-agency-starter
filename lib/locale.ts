// Locale configuration shared by the AI qualifier, lead intake and dashboard.
// Defaults target the UK market; override per deployment via env vars so
// international clients can be served without code changes.
// Kept free of imports so it can be unit-tested with Node's test runner.

export type OutputLanguage = "en-GB" | "sl";

export const DEFAULT_OUTPUT_LANGUAGE: OutputLanguage = "en-GB";
export const FALLBACK_TIMEZONE = "Europe/London";

/** AI output language from AI_OUTPUT_LANGUAGE; unknown values fall back to British English. */
export function getOutputLanguage(value: string | undefined = process.env.AI_OUTPUT_LANGUAGE): OutputLanguage {
  const normalised = value?.trim().toLowerCase();
  if (normalised === "sl" || normalised === "sl-si") return "sl";
  return DEFAULT_OUTPUT_LANGUAGE;
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Default IANA time zone from DEFAULT_TIMEZONE; invalid values fall back to Europe/London. */
export function getDefaultTimezone(value: string | undefined = process.env.DEFAULT_TIMEZONE): string {
  const tz = value?.trim();
  return tz && isValidTimezone(tz) ? tz : FALLBACK_TIMEZONE;
}

/** Intl locale used for dates on the dashboard. */
export function getDisplayLocale(language: OutputLanguage = getOutputLanguage()): string {
  return language === "sl" ? "sl-SI" : "en-GB";
}

function wallClockParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}

/** Milliseconds the zone is ahead of UTC at `instant` (e.g. +3600000 during BST). */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const p = wallClockParts(instant, timeZone);
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wallAsUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * Start of the calendar day containing `now` in `timeZone`, as a UTC instant.
 * Used so "Leads today" means today in London, not today on the server.
 */
export function startOfDayInZone(now: Date, timeZone: string): Date {
  const p = wallClockParts(now, timeZone);
  const midnightWallAsUtc = Date.UTC(p.year, p.month - 1, p.day);
  // Two passes so the offset used is the one in force at midnight, not at `now`
  // (they differ on GMT/BST changeover days).
  const guess = midnightWallAsUtc - zoneOffsetMs(now, timeZone);
  return new Date(midnightWallAsUtc - zoneOffsetMs(new Date(guess), timeZone));
}
