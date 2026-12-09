// JKM HQ formatting: day before month, 24-hour, Europe/Ljubljana. Also checks
// that nothing under app/dashboard (except the client portal preview) formats
// dates any other way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  formatHqDate,
  formatHqDateTime,
  formatHqDayOfMonth,
  formatHqTime,
  formatHqWeekday,
  hqToday,
  isCalendarDate,
  parseHqDate,
} from "../lib/hq-format.ts";

test("winter time (UTC+1): long and short dates, 24-hour time", () => {
  const t = "2026-12-09T13:30:00Z";
  assert.equal(formatHqDate(t), "9 Dec 2026");
  assert.equal(formatHqDate(t, "short"), "09.12.2026");
  assert.equal(formatHqTime(t), "14:30");
  assert.equal(formatHqDateTime(t), "9 Dec 2026, 14:30");
  assert.equal(formatHqDateTime(new Date(t)), "9 Dec 2026, 14:30");
});

test("summer time (UTC+2), and the spring-forward hour", () => {
  assert.equal(formatHqDateTime("2026-07-05T12:05:00Z"), "5 Jul 2026, 14:05");
  // Clocks go from 02:00 to 03:00 CET on 29 Mar 2026 (01:00 UTC).
  assert.equal(formatHqTime("2026-03-29T00:59:00Z"), "01:59");
  assert.equal(formatHqTime("2026-03-29T01:00:00Z"), "03:00");
  // …and back from 03:00 to 02:00 CEST on 25 Oct 2026 (01:00 UTC).
  assert.equal(formatHqTime("2026-10-25T00:30:00Z"), "02:30");
  assert.equal(formatHqTime("2026-10-25T01:30:00Z"), "02:30");
});

test("around midnight: the Ljubljana date, and 00:xx rather than 24:xx", () => {
  assert.equal(formatHqDateTime("2026-12-31T22:59:00Z"), "31 Dec 2026, 23:59");
  assert.equal(formatHqDateTime("2026-12-31T23:00:00Z"), "1 Jan 2027, 00:00");
  assert.equal(formatHqDate("2026-12-31T23:30:00Z", "short"), "01.01.2027");
  assert.equal(formatHqDate("2026-06-30T22:15:00Z"), "1 Jul 2026"); // UTC+2
  assert.equal(hqToday(new Date("2026-12-08T22:59:59Z")), "2026-12-08");
  assert.equal(hqToday(new Date("2026-12-08T23:00:00Z")), "2026-12-09");
});

test("single-digit days and months are not padded in the long form, padded in the short form", () => {
  assert.equal(formatHqDate("2027-01-01"), "1 Jan 2027");
  assert.equal(formatHqDate("2027-01-01", "short"), "01.01.2027");
  assert.equal(formatHqDate("2026-09-03"), "3 Sep 2026"); // never "Sept"
  assert.equal(formatHqDate("2026-09-03", "short"), "03.09.2026");
  assert.equal(formatHqDayOfMonth("2026-12-09T13:30:00Z"), "9");
});

test("calendar dates (date columns) are shown as is, never shifted by time zone", () => {
  assert.equal(formatHqDate("2026-12-31"), "31 Dec 2026");
  assert.equal(formatHqDateTime("2026-12-31"), "31 Dec 2026");
  assert.equal(formatHqTime("2026-12-31"), "—");
  assert.equal(formatHqWeekday("2026-12-09"), "Wed");
  assert.equal(formatHqWeekday("2026-12-31T23:30:00Z"), "Fri"); // 1 Jan 2027 in Ljubljana
});

test("every hour of a day prints as HH:MM with no AM/PM", () => {
  for (let h = 0; h < 24; h++) {
    const text = formatHqTime(new Date(Date.UTC(2026, 11, 9, h, 7)));
    assert.match(text, /^([01]\d|2[0-3]):07$/, text);
  }
});

test("invalid values show a dash instead of a wrong date", () => {
  for (const bad of ["", "garbage", "2026-02-30", "2026-13-01"]) {
    assert.equal(formatHqDate(bad), "—", bad);
    assert.equal(formatHqDateTime(bad), "—", bad);
  }
  assert.equal(formatHqDate(new Date(Number.NaN)), "—");
});

test("typed dates: day first or ISO, real dates only, never month first", () => {
  assert.equal(parseHqDate("9.12.2026"), "2026-12-09");
  assert.equal(parseHqDate("09.12.2026"), "2026-12-09");
  assert.equal(parseHqDate(" 1.1.2027 "), "2027-01-01");
  assert.equal(parseHqDate("2026-12-09"), "2026-12-09");
  assert.equal(parseHqDate("29.02.2028"), "2028-02-29");
  for (const bad of ["30.02.2026", "29.02.2027", "12/09/2026", "12-09-2026", "2026-02-30", "9.12.26", "9.13.2026", "", "tomorrow"]) {
    assert.equal(parseHqDate(bad), null, bad);
  }
  assert.ok(isCalendarDate("2026-12-09"));
  assert.ok(!isCalendarDate("2026-02-29"));
});

// ---------------------------------------------------------------------------
// Source check: HQ pages format dates only through lib/hq-format.ts
// ---------------------------------------------------------------------------
const root = fileURLToPath(new URL("../", import.meta.url));
const dashboard = join(root, "app", "dashboard");
const PREVIEW = join(dashboard, "clients", "[slug]");
const rel = (file: string) => relative(root, file).split(sep).join("/");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (path === PREVIEW) return []; // the client portal preview must look like the portal
    return statSync(path).isDirectory() ? walk(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

test("no HQ file formats dates month-first, 12-hour, or outside lib/hq-format.ts", () => {
  const files = [...walk(dashboard), join(root, "lib", "hq-format.ts"), join(root, "lib", "hq-money.ts")];
  assert.ok(files.length > 20, `found only ${files.length}`);
  assert.ok(!files.some((f) => f.startsWith(PREVIEW)), "the preview is excluded");
  const forbidden: [string, RegExp][] = [
    ["en-US", /en-US/],
    ["hour12: true", /hour12:\s*true/],
    ["h:mm a", /h:mm a/],
    ["toLocaleDateString/TimeString/String", /\.toLocale(Date|Time)?String\(/],
    ['native <input type="date">', /type="date"/],
  ];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const [name, pattern] of forbidden) assert.doesNotMatch(source, pattern, `${rel(file)} uses ${name}`);
    if (!file.endsWith(join("lib", "hq-format.ts"))) {
      assert.doesNotMatch(source, /Intl\.DateTimeFormat/, `${rel(file)} formats dates itself; use lib/hq-format.ts`);
    }
  }
});

test("the archive uses the HQ helpers and Ljubljana time", () => {
  const source = readFileSync(join(dashboard, "archive", "page.tsx"), "utf8");
  assert.match(source, /from "@\/lib\/hq-format"/);
  assert.match(source, /startOfDayInZone\(new Date\(\), HQ_TIMEZONE\)/);
  assert.doesNotMatch(source, /getDisplayLocale|getDefaultTimezone/);
});

test("the client portal and its preview are untouched by HQ formatting", () => {
  for (const file of [join(root, "app", "portal", "portal-view.tsx"), join(PREVIEW, "page.tsx")]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /hq-format/, rel(file));
  }
});
