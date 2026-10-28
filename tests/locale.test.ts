import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getDefaultTimezone,
  getDisplayLocale,
  getOutputLanguage,
  isValidTimezone,
  startOfDayInZone,
} from "../lib/locale.ts";

test("output language defaults to British English", () => {
  assert.equal(getOutputLanguage(undefined), "en-GB");
  assert.equal(getOutputLanguage(""), "en-GB");
  assert.equal(getOutputLanguage("fr"), "en-GB");
  assert.equal(getOutputLanguage("en"), "en-GB");
});

test("Slovenian remains selectable", () => {
  assert.equal(getOutputLanguage("sl"), "sl");
  assert.equal(getOutputLanguage(" SL-si "), "sl");
  assert.equal(getDisplayLocale("sl"), "sl-SI");
  assert.equal(getDisplayLocale("en-GB"), "en-GB");
});

test("default time zone is Europe/London and rejects invalid zones", () => {
  assert.equal(getDefaultTimezone(undefined), "Europe/London");
  assert.equal(getDefaultTimezone("Not/AZone"), "Europe/London");
  assert.equal(getDefaultTimezone("Europe/Ljubljana"), "Europe/Ljubljana");
  assert.equal(isValidTimezone("GMT+1 London"), false);
});

test("start of day uses London time in BST", () => {
  // 23:30 UTC on 14 Oct 2026 is 00:30 BST on 15 Oct.
  const start = startOfDayInZone(new Date("2026-10-14T23:30:00Z"), "Europe/London");
  assert.equal(start.toISOString(), "2026-10-14T23:00:00.000Z");
});

test("start of day uses London time in GMT", () => {
  const start = startOfDayInZone(new Date("2026-12-01T09:15:00Z"), "Europe/London");
  assert.equal(start.toISOString(), "2026-12-01T00:00:00.000Z");
});

test("start of day is correct on the BST-to-GMT changeover day", () => {
  // Clocks go back at 02:00 BST on 25 Oct 2026; midnight that day was still BST.
  const start = startOfDayInZone(new Date("2026-10-25T12:00:00Z"), "Europe/London");
  assert.equal(start.toISOString(), "2026-10-24T23:00:00.000Z");
});
