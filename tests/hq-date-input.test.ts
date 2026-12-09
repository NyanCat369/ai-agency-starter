// The HQ date field's `pattern`, checked the way a browser uses it.
//
// The string is read from app/dashboard/date-input.tsx and evaluated as
// JavaScript (so escape handling is exactly what the browser receives), then
// compiled as HTML does: new RegExp(`^(?:${pattern})$`, "v"). An earlier
// version wrote "\d" in a plain string literal, which JavaScript turns into "d",
// so the browser refused every real date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseHqDate } from "../lib/hq-format.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = readFileSync(join(root, "app", "dashboard", "date-input.tsx"), "utf8");

/** The value of HQ_DATE_PATTERN at runtime: the source literal, evaluated as JS. */
function runtimePattern(): string {
  const literal = /export const HQ_DATE_PATTERN = (.+);/.exec(source)?.[1];
  assert.ok(literal, "HQ_DATE_PATTERN not found in date-input.tsx");
  const value = new Function(`return ${literal};`)() as unknown;
  assert.equal(typeof value, "string");
  return value as string;
}

/** How a browser applies a non-empty value to `pattern`. */
const browserRegExp = (pattern: string) => new RegExp(`^(?:${pattern})$`, "v");

const VALID = ["9.12.2026", "09.12.2026", "1.1.2027", "2026-12-09"];
const INVALID = ["12/09/2026", "9.12.26", "9-12-2026", "2026/12/09", "09.12.2026 ", "dd.dd.dddd", "9..2026", "tomorrow"];

test("the date pattern compiles under the browser's v flag", () => {
  assert.doesNotThrow(() => browserRegExp(runtimePattern()));
});

test("the date pattern accepts every format the server accepts", () => {
  const re = browserRegExp(runtimePattern());
  for (const value of VALID) {
    assert.ok(re.test(value), `${value} should pass the browser check`);
    assert.notEqual(parseHqDate(value), null, `${value} should also pass the server check`);
  }
});

test("the date pattern rejects month-first, two-digit years and other shapes", () => {
  const re = browserRegExp(runtimePattern());
  for (const value of INVALID) assert.ok(!re.test(value), `${value} should fail the browser check`);
});

test("an empty date is allowed: the field is not required, and browsers skip the pattern for empty values", () => {
  assert.doesNotMatch(source, /\brequired\b/);
  assert.match(source, /pattern=\{HQ_DATE_PATTERN\}/);
});

test("the server stays the real check: shape-valid but impossible dates pass the pattern and fail parseHqDate", () => {
  const re = browserRegExp(runtimePattern());
  for (const value of ["31.04.2026", "30.02.2026", "2026-02-30", "99.99.2026"]) {
    assert.ok(re.test(value), value);
    assert.equal(parseHqDate(value), null, value);
  }
});

// ---------------------------------------------------------------------------
// Every other `pattern` under app/dashboard must compile under the v flag too,
// and accept its own example value.
// ---------------------------------------------------------------------------
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : name.endsWith(".tsx") ? [path] : [];
  });
}

const EXAMPLES: Record<string, string[]> = {
  // A JSX attribute string is not a JS string literal: its backslashes reach the browser as written.
  "[a-z0-9\\-]{2,40}": ["acme-it", "test-msp"],
  "\\d{1,6}(\\.\\d{1,6})?": ["0.923456", "1.17", "1"],
  "\\d{1,8}(\\.\\d{1,2})?": ["1500.00", "1500", "0.5"],
  "[0-9]{1,8}([.][0-9]{1,2})?": ["1500.00", "1500", "0.5"],
};

test("every pattern attribute under app/dashboard compiles under the v flag and accepts its examples", () => {
  const found: string[] = [];
  for (const file of walk(join(root, "app", "dashboard"))) {
    for (const [, pattern] of readFileSync(file, "utf8").matchAll(/\bpattern="([^"]*)"/g)) {
      const where = relative(root, file).split(sep).join("/");
      found.push(pattern);
      assert.doesNotThrow(() => browserRegExp(pattern), `${where}: ${pattern}`);
      const examples = EXAMPLES[pattern];
      assert.ok(examples, `${where}: add examples for the pattern ${pattern} to this test`);
      for (const example of examples) assert.ok(browserRegExp(pattern).test(example), `${where}: ${pattern} rejects ${example}`);
    }
  }
  assert.ok(found.length >= 4, `found only ${found.length} pattern attributes`);
});

// ---------------------------------------------------------------------------
// The time field's pattern (24-hour), checked the same way.
// ---------------------------------------------------------------------------
function runtimeTimePattern(): string {
  const literal = /export const HQ_TIME_PATTERN = (.+);/.exec(source)?.[1];
  assert.ok(literal, "HQ_TIME_PATTERN not found in date-input.tsx");
  return new Function(`return ${literal};`)() as string;
}

test("the time pattern compiles under the v flag, accepts 24-hour times and rejects AM/PM", () => {
  const re = browserRegExp(runtimeTimePattern());
  for (const value of ["9:05", "09:05", "14:30", "00:00", "23:59"]) assert.ok(re.test(value), value);
  for (const value of ["2:30 PM", "2:30pm", "14.30", "1430", "14:3", ""]) assert.ok(!re.test(value), value);
  assert.match(source, /pattern=\{HQ_TIME_PATTERN\}/);
});
