// JKM HQ money maths: pure functions, no I/O.
//
// - Money is integer cents throughout; exchange rates are integer millionths
//   (numeric(12,6) in the database). Conversion multiplies with BigInt and
//   rounds half up once, so there is no floating-point money anywhere.
// - A missing exchange rate is never treated as 0: totals that need it are null
//   and the missing currencies are listed, so the page can say "rate missing".
// - Month boundaries are Europe/Ljubljana (docs/jkm-hq.md). Database `date`
//   values are calendar dates and are compared as YYYY-MM-DD strings.

export const CURRENCIES = ["USD", "GBP", "EUR"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const ACCOUNT_STATUSES = ["onboarding", "active", "paused", "notice", "ended"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const HQ_TIMEZONE = "Europe/Ljubljana";
/** Months added to the start date when no minimum term end is given. */
export const DEFAULT_MIN_TERM_MONTHS = 3;
/** Exchange rates older than this are flagged. */
export const FX_STALE_DAYS = 35;

/** EUR per 1 unit of each currency, as stored (number or numeric string). EUR is always 1. */
export type Rates = Partial<Record<Currency, number | string | null>>;

/** The parts of an hq_client_accounts row the maths needs. Amounts as stored (number or numeric string). */
export interface BillingAccount {
  monthlyFee: number | string;
  currency: Currency;
  setupFee: number | string;
  setupFeeDueOn: string | null;
  setupFeePaidOn: string | null;
  status: AccountStatus;
  endsOn: string | null;
}

/** An amount per currency, in cents. */
export type ByCurrency = Record<Currency, number>;

/** A EUR total in cents, or null when a rate it needs is missing (listed in `missing`). */
export interface EurTotal {
  eurCents: number | null;
  missing: Currency[];
}

const emptyByCurrency = (): ByCurrency => ({ USD: 0, GBP: 0, EUR: 0 });

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/** A fixed-point decimal as an integer scaled by 10^places; null if it isn't a plain non-negative decimal. */
function toScaled(value: number | string | null | undefined, places: number): number | null {
  if (value === null || value === undefined) return null;
  let text: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    text = value.toFixed(places); // a numeric(…, places) value printed back exactly
  } else {
    text = value.trim();
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const fraction = match[2] ?? "";
  if (fraction.length > places && /[^0]/.test(fraction.slice(places))) return null;
  const scaled = Number(match[1] + fraction.slice(0, places).padEnd(places, "0"));
  return Number.isSafeInteger(scaled) ? scaled : null;
}

/** Cents from a stored amount ("1500.00", 1500, "12.5"); null if it isn't a valid non-negative amount. */
export function toCents(value: number | string | null | undefined): number | null {
  return toScaled(value, 2);
}

/** A rate in millionths of a EUR per unit; null if missing, invalid or not positive. */
export function rateMicros(currency: Currency, rates: Rates): number | null {
  if (currency === "EUR") return 1_000_000;
  const micros = toScaled(rates[currency], 6);
  return micros && micros > 0 ? micros : null;
}

// ---------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------

/** `cents` in `currency` as EUR cents, rounded half up; null if the rate is missing (never 0). */
export function toEur(cents: number, currency: Currency, rates: Rates): number | null {
  const micros = rateMicros(currency, rates);
  if (micros === null) return null;
  const product = BigInt(cents) * BigInt(micros);
  return Number((product + BigInt(500_000)) / BigInt(1_000_000));
}

/** Converts each currency's sum once (not each row), then adds. Null if any non-zero amount lacks a rate. */
export function sumEur(amounts: ByCurrency, rates: Rates): EurTotal {
  let total = 0;
  const missing: Currency[] = [];
  for (const currency of CURRENCIES) {
    if (amounts[currency] === 0) continue;
    const eur = toEur(amounts[currency], currency, rates);
    if (eur === null) missing.push(currency);
    else total += eur;
  }
  return { eurCents: missing.length ? null : total, missing };
}

// ---------------------------------------------------------------------------
// Dates (Europe/Ljubljana)
// ---------------------------------------------------------------------------

const ljubljanaDay = new Intl.DateTimeFormat("en-CA", { timeZone: HQ_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** Today's calendar date in Ljubljana, YYYY-MM-DD. */
export function hqToday(now: Date): string {
  return ljubljanaDay.format(now);
}

/** YYYY-MM of a YYYY-MM-DD date. */
const monthOf = (day: string) => day.slice(0, 7);

/** The first day of the month after `day`'s month, YYYY-MM-DD. */
export function firstOfNextMonth(day: string): string {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
}

/** `day` plus `months` calendar months, clamped to the end of the target month (Nov 30 + 3 = Feb 28). */
export function addMonths(day: string, months: number): string {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7)) - 1 + months;
  const targetYear = year + Math.floor(month / 12);
  const targetMonth = ((month % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const d = Math.min(Number(day.slice(8, 10)), lastDay);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Whole days from `from` to `to` (YYYY-MM-DD), negative if `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

// ---------------------------------------------------------------------------
// The numbers on the Money section
// ---------------------------------------------------------------------------

const MRR_STATUSES: AccountStatus[] = ["active", "notice"];
const RUNNING_STATUSES: AccountStatus[] = ["onboarding", "active", "notice"];

/** Monthly fees of active and notice accounts, in EUR. */
export function mrrEur(accounts: BillingAccount[], rates: Rates): EurTotal {
  const sums = emptyByCurrency();
  for (const a of accounts) {
    if (!MRR_STATUSES.includes(a.status)) continue;
    sums[a.currency] += toCents(a.monthlyFee) ?? 0;
  }
  return sumEur(sums, rates);
}

/** Monthly fees of active and notice accounts per currency, in cents (for display in their own currency). */
export function mrrByCurrency(accounts: BillingAccount[]): ByCurrency {
  const sums = emptyByCurrency();
  for (const a of accounts) if (MRR_STATUSES.includes(a.status)) sums[a.currency] += toCents(a.monthlyFee) ?? 0;
  return sums;
}

/**
 * Setup fees in this Ljubljana month, per currency in cents: `paid` if paid
 * this month, `due` if unpaid and due this month.
 */
export function setupFeesThisMonth(accounts: BillingAccount[], now: Date): { paid: ByCurrency; due: ByCurrency } {
  const month = monthOf(hqToday(now));
  const paid = emptyByCurrency();
  const due = emptyByCurrency();
  for (const a of accounts) {
    const cents = toCents(a.setupFee) ?? 0;
    if (cents === 0) continue;
    if (a.setupFeePaidOn) {
      if (monthOf(a.setupFeePaidOn) === month) paid[a.currency] += cents;
    } else if (a.setupFeeDueOn && monthOf(a.setupFeeDueOn) === month) {
      due[a.currency] += cents;
    }
  }
  return { paid, due };
}

/**
 * Expected income next Ljubljana month, in EUR: the monthly fee of every
 * onboarding, active or notice account still running on the 1st of next month
 * (ends_on empty or after that day), plus unpaid setup fees due next month on
 * accounts that haven't ended. Signed clients only; prospects are never counted.
 */
export function expectedNextMonth(
  accounts: BillingAccount[],
  rates: Rates,
  now: Date,
): { monthly: EurTotal; setup: EurTotal; total: EurTotal } {
  const first = firstOfNextMonth(hqToday(now));
  const month = monthOf(first);
  const monthly = emptyByCurrency();
  const setup = emptyByCurrency();
  for (const a of accounts) {
    if (RUNNING_STATUSES.includes(a.status) && (a.endsOn === null || a.endsOn > first)) {
      monthly[a.currency] += toCents(a.monthlyFee) ?? 0;
    }
    if (a.status !== "ended" && !a.setupFeePaidOn && a.setupFeeDueOn && monthOf(a.setupFeeDueOn) === month) {
      setup[a.currency] += toCents(a.setupFee) ?? 0;
    }
  }
  const both = emptyByCurrency();
  for (const c of CURRENCIES) both[c] = monthly[c] + setup[c];
  return { monthly: sumEur(monthly, rates), setup: sumEur(setup, rates), total: sumEur(both, rates) };
}

/** "missing" with no date, "stale" if older than FX_STALE_DAYS (or unreadable), else "fresh". */
export function ratesFreshness(updatedAt: string | null, now: Date): "missing" | "stale" | "fresh" {
  if (!updatedAt) return "missing";
  const then = Date.parse(updatedAt);
  if (!Number.isFinite(then)) return "stale";
  return now.getTime() - then > FX_STALE_DAYS * 86_400_000 ? "stale" : "fresh";
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const moneyFormats = new Map<Currency, Intl.NumberFormat>();

/** "£1,500.00": cents in their own currency. */
export function formatMoney(cents: number, currency: Currency): string {
  let format = moneyFormats.get(currency);
  if (!format) {
    format = new Intl.NumberFormat("en-GB", { style: "currency", currency });
    moneyFormats.set(currency, format);
  }
  // The only division: for display, after all the maths is done in cents.
  return format.format(cents / 100);
}

/** "≈ €1,500.00" for a converted total, or "rate missing" when it couldn't be converted. */
export function formatEurApprox(total: EurTotal): string {
  return total.eurCents === null ? "rate missing" : `≈ ${formatMoney(total.eurCents, "EUR")}`;
}

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const timestampDayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: HQ_TIMEZONE });

/** "9 Dec 2026" for a calendar date (YYYY-MM-DD). */
export function formatDay(day: string): string {
  return dayFormat.format(new Date(`${day}T00:00:00Z`));
}

/** "9 Dec 2026" for a timestamp, as the date in Ljubljana. */
export function formatTimestampDay(iso: string): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? timestampDayFormat.format(new Date(t)) : "unknown date";
}
