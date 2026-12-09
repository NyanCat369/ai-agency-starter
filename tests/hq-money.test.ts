import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addMonths,
  daysBetween,
  expectedNextMonth,
  firstOfNextMonth,
  formatEurApprox,
  formatMoney,
  hqToday,
  mrrEur,
  ratesFreshness,
  setupFeesThisMonth,
  sumEur,
  toCents,
  toEur,
  type BillingAccount,
  type Rates,
} from "../lib/hq-money.ts";

const RATES: Rates = { EUR: 1, USD: "0.923456", GBP: 1.17 };

const account = (over: Partial<BillingAccount>): BillingAccount => ({
  monthlyFee: "0",
  currency: "EUR",
  setupFee: "0",
  setupFeeDueOn: null,
  setupFeePaidOn: null,
  status: "active",
  endsOn: null,
  ...over,
});

// ---------------------------------------------------------------------------
// Parsing and conversion
// ---------------------------------------------------------------------------
test("toCents: stored amounts become integer cents; anything else is null", () => {
  assert.equal(toCents("1500.00"), 150000);
  assert.equal(toCents(1500), 150000);
  assert.equal(toCents("12.5"), 1250);
  assert.equal(toCents(0.29), 29); // 0.28999… as a float, printed back exactly
  assert.equal(toCents(1234.56), 123456);
  assert.equal(toCents("12.340"), 1234);
  assert.equal(toCents("0"), 0);
  for (const bad of ["12.345", "-1", "abc", "", "1e3", "1,500", null, undefined, -1, Number.NaN, Infinity]) {
    assert.equal(toCents(bad as never), null, String(bad));
  }
});

test("toEur: EUR passes through, others use the rate, a missing rate is null (never 0)", () => {
  assert.equal(toEur(150000, "EUR", {}), 150000);
  assert.equal(toEur(150000, "GBP", RATES), 175500);
  assert.equal(toEur(150000, "USD", { GBP: 1.17 }), null);
  assert.equal(toEur(150000, "USD", { USD: null }), null);
  assert.equal(toEur(150000, "USD", { USD: "0" }), null);
  assert.equal(toEur(150000, "USD", { USD: "-0.9" }), null);
  assert.equal(toEur(0, "USD", {}), null);
});

test("toEur: rounds half up once, from exact integer maths", () => {
  assert.equal(toEur(1999, "USD", RATES), 1846); // 1999 × 0.923456 = 1845.988544
  assert.equal(toEur(1, "USD", { USD: "0.5" }), 1); // 0.5 → 1
  assert.equal(toEur(1, "USD", { USD: "0.499999" }), 0);
  assert.equal(toEur(3, "GBP", { GBP: "0.5" }), 2); // 1.5 → 2
  // The largest numeric(10,2) amount at the largest numeric(12,6) rate stays exact.
  const cents = 9_999_999_999;
  const expected = Number((BigInt(cents) * BigInt(999_999_999_999) + BigInt(500_000)) / BigInt(1_000_000));
  assert.equal(toEur(cents, "USD", { USD: "999999.999999" }), expected);
});

test("sumEur: converts each currency's total once, then adds", () => {
  // Three 1-cent GBP amounts at 1.5: per row that would be 2+2+2 = 6, the exact value is 4.5 → 5.
  assert.deepEqual(sumEur({ GBP: 3, USD: 0, EUR: 0 }, { GBP: "1.5" }), { eurCents: 5, missing: [] });
  assert.deepEqual(sumEur({ GBP: 100, USD: 100, EUR: 100 }, RATES), { eurCents: 117 + 92 + 100, missing: [] });
  // A currency with nothing in it doesn't need a rate.
  assert.deepEqual(sumEur({ GBP: 0, USD: 0, EUR: 500 }, {}), { eurCents: 500, missing: [] });
  assert.deepEqual(sumEur({ GBP: 100, USD: 100, EUR: 0 }, { EUR: 1 }), { eurCents: null, missing: ["USD", "GBP"] });
});

// ---------------------------------------------------------------------------
// MRR
// ---------------------------------------------------------------------------
test("MRR: active and notice accounts only, mixed currencies", () => {
  const accounts = [
    account({ monthlyFee: "1500.00", currency: "GBP", status: "active" }),
    account({ monthlyFee: "2000", currency: "USD", status: "notice" }),
    account({ monthlyFee: 1000, currency: "EUR", status: "active" }),
    account({ monthlyFee: "9999", currency: "EUR", status: "onboarding" }),
    account({ monthlyFee: "9999", currency: "EUR", status: "paused" }),
    account({ monthlyFee: "9999", currency: "EUR", status: "ended" }),
  ];
  // 1755.00 + 1846.91 (2000 × 0.923456 = 1846.912) + 1000.00
  assert.deepEqual(mrrEur(accounts, RATES), { eurCents: 175500 + 184691 + 100000, missing: [] });
});

test("MRR: a missing rate makes it null and names the currency", () => {
  const accounts = [account({ monthlyFee: "1500", currency: "GBP" }), account({ monthlyFee: "100", currency: "EUR" })];
  assert.deepEqual(mrrEur(accounts, { USD: 0.9 }), { eurCents: null, missing: ["GBP"] });
  assert.equal(formatEurApprox(mrrEur(accounts, { USD: 0.9 })), "rate missing");
  // …but a missing rate for a currency nobody pays in doesn't matter.
  assert.deepEqual(mrrEur([account({ monthlyFee: "100", currency: "EUR" })], {}), { eurCents: 10000, missing: [] });
});

test("MRR: no accounts is a real zero", () => {
  assert.deepEqual(mrrEur([], {}), { eurCents: 0, missing: [] });
});

// ---------------------------------------------------------------------------
// Setup fees this month
// ---------------------------------------------------------------------------
test("setup fees this month: paid by paid date, due by due date when unpaid", () => {
  const now = new Date("2026-12-09T10:00:00Z");
  const result = setupFeesThisMonth(
    [
      account({ setupFee: "500", currency: "GBP", setupFeePaidOn: "2026-12-02", setupFeeDueOn: "2026-11-25" }), // paid this month
      account({ setupFee: "700", currency: "EUR", setupFeePaidOn: "2026-11-28", setupFeeDueOn: "2026-12-01" }), // paid last month: not counted
      account({ setupFee: "300", currency: "USD", setupFeeDueOn: "2026-12-20" }), // due this month
      account({ setupFee: "300", currency: "USD", setupFeeDueOn: "2027-01-05" }), // due next month
      account({ setupFee: "0", currency: "EUR", setupFeeDueOn: "2026-12-10" }), // nothing to pay
      account({ setupFee: "400", currency: "EUR" }), // no dates
    ],
    now,
  );
  assert.deepEqual(result.paid, { USD: 0, GBP: 50000, EUR: 0 });
  assert.deepEqual(result.due, { USD: 30000, GBP: 0, EUR: 0 });
});

test("setup fees this month: the month is Ljubljana's, not UTC's", () => {
  const fees = [account({ setupFee: "100", currency: "EUR", setupFeeDueOn: "2026-12-05" }), account({ setupFee: "200", currency: "EUR", setupFeeDueOn: "2026-11-20" })];
  // 23:30 UTC on 30 Nov is 00:30 on 1 Dec in Ljubljana (UTC+1).
  assert.deepEqual(setupFeesThisMonth(fees, new Date("2026-11-30T23:30:00Z")).due, { USD: 0, GBP: 0, EUR: 10000 });
  // 22:30 UTC on 30 Nov is still 23:30 on 30 Nov in Ljubljana.
  assert.deepEqual(setupFeesThisMonth(fees, new Date("2026-11-30T22:30:00Z")).due, { USD: 0, GBP: 0, EUR: 20000 });
});

// ---------------------------------------------------------------------------
// Expected next month
// ---------------------------------------------------------------------------
test("expected next month: running accounts on the 1st, plus unpaid setup fees due next month", () => {
  const now = new Date("2026-12-09T10:00:00Z"); // next month starts 2027-01-01
  const result = expectedNextMonth(
    [
      account({ monthlyFee: "1000", currency: "EUR", status: "active" }),
      account({ monthlyFee: "800", currency: "EUR", status: "onboarding" }),
      account({ monthlyFee: "500", currency: "GBP", status: "notice", endsOn: "2026-12-15" }), // notice ends mid-December: gone
      account({ monthlyFee: "600", currency: "EUR", status: "notice", endsOn: "2027-01-15" }), // ends mid-January: still billed
      account({ monthlyFee: "700", currency: "EUR", status: "active", endsOn: "2027-01-01" }), // ends on the 1st itself: not after it
      account({ monthlyFee: "900", currency: "EUR", status: "paused" }),
      account({ monthlyFee: "900", currency: "EUR", status: "ended" }),
      account({ setupFee: "250", currency: "EUR", status: "onboarding", setupFeeDueOn: "2027-01-10" }), // setup due next month
      account({ setupFee: "250", currency: "EUR", status: "onboarding", setupFeeDueOn: "2027-01-10", setupFeePaidOn: "2026-12-01" }), // already paid
      account({ setupFee: "250", currency: "EUR", status: "ended", setupFeeDueOn: "2027-01-10" }), // ended: won't pay
      account({ setupFee: "250", currency: "EUR", status: "active", setupFeeDueOn: "2027-02-10" }), // the month after
    ],
    RATES,
    now,
  );
  assert.deepEqual(result.monthly, { eurCents: 100000 + 80000 + 60000, missing: [] });
  assert.deepEqual(result.setup, { eurCents: 25000, missing: [] });
  assert.deepEqual(result.total, { eurCents: 265000, missing: [] });
});

test("expected next month: mixed currencies, and a missing rate is null, not a smaller number", () => {
  const now = new Date("2026-12-09T10:00:00Z");
  const accounts = [account({ monthlyFee: "1500", currency: "GBP" }), account({ monthlyFee: "2000", currency: "USD" })];
  assert.deepEqual(expectedNextMonth(accounts, RATES, now).total, { eurCents: 175500 + 184691, missing: [] });
  const missing = expectedNextMonth(accounts, { GBP: 1.17 }, now);
  assert.deepEqual(missing.total, { eurCents: null, missing: ["USD"] });
  assert.deepEqual(missing.monthly, { eurCents: null, missing: ["USD"] });
});

test("expected next month: around New Year's midnight in Ljubljana", () => {
  const accounts = [account({ monthlyFee: "100", currency: "EUR", status: "notice", endsOn: "2027-01-20" })];
  // 22:30 UTC on 31 Dec is 23:30 in Ljubljana: next month is January, the account still runs on 1 Jan.
  assert.equal(expectedNextMonth(accounts, {}, new Date("2026-12-31T22:30:00Z")).total.eurCents, 10000);
  // 23:30 UTC on 31 Dec is already 1 Jan in Ljubljana: next month is February, and it has ended by then.
  assert.equal(expectedNextMonth(accounts, {}, new Date("2026-12-31T23:30:00Z")).total.eurCents, 0);
});

test("prospects never count: only BillingAccount rows go in, and pipeline values have no field here", () => {
  // The function only knows hq_client_accounts fields; a prospect-shaped object adds nothing.
  const prospect = { monthlyValue: "5000", currency: "EUR", stage: "proposal_sent" } as unknown as BillingAccount;
  assert.equal(expectedNextMonth([prospect], {}, new Date("2026-12-09T10:00:00Z")).total.eurCents, 0);
});

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------
test("Ljubljana dates around midnight UTC, in winter and in summer time", () => {
  assert.equal(hqToday(new Date("2026-11-30T22:59:59Z")), "2026-11-30");
  assert.equal(hqToday(new Date("2026-11-30T23:00:00Z")), "2026-12-01"); // UTC+1
  assert.equal(hqToday(new Date("2026-03-31T21:59:59Z")), "2026-03-31");
  assert.equal(hqToday(new Date("2026-03-31T22:00:00Z")), "2026-04-01"); // UTC+2 (CEST)
});

test("calendar helpers", () => {
  assert.equal(firstOfNextMonth("2026-12-09"), "2027-01-01");
  assert.equal(firstOfNextMonth("2026-01-31"), "2026-02-01");
  assert.equal(addMonths("2026-05-15", 3), "2026-08-15");
  assert.equal(addMonths("2026-11-30", 3), "2027-02-28");
  assert.equal(addMonths("2027-11-30", 3), "2028-02-29"); // leap year
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2026-10-31", 12), "2027-10-31");
  assert.equal(daysBetween("2026-12-09", "2027-01-08"), 30);
  assert.equal(daysBetween("2026-12-09", "2026-12-01"), -8);
});

test("exchange rates are stale after 35 days", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  assert.equal(ratesFreshness(null, now), "missing");
  assert.equal(ratesFreshness("2026-11-04T12:00:00Z", now), "fresh"); // exactly 35 days
  assert.equal(ratesFreshness("2026-11-04T11:00:00Z", now), "stale");
  assert.equal(ratesFreshness("garbage", now), "stale");
});

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------
test("money is formatted in its own currency, EUR totals with ≈", () => {
  assert.equal(formatMoney(150000, "GBP"), "£1,500.00");
  assert.equal(formatMoney(184691, "USD"), "US$1,846.91");
  assert.equal(formatMoney(5, "EUR"), "€0.05");
  assert.equal(formatEurApprox({ eurCents: 360191, missing: [] }), "≈ €3,601.91");
  assert.equal(formatEurApprox({ eurCents: 0, missing: [] }), "≈ €0.00");
  assert.equal(formatEurApprox({ eurCents: null, missing: ["USD"] }), "rate missing");
});
