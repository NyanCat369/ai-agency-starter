import { test } from "node:test";
import assert from "node:assert/strict";
import { findDuplicateSubmission, normaliseEmail, type RecentLeadRow } from "../lib/lead-dedupe.ts";

const now = new Date("2026-10-28T12:00:00Z");
const row = (id: string, minutesAgo: number, message: unknown): RecentLeadRow => ({
  id,
  status: "qualified",
  created_at: new Date(now.getTime() - minutesAgo * 60_000).toISOString(),
  raw_payload: { message },
});

test("normaliseEmail trims and lower-cases", () => {
  assert.equal(normaliseEmail("  Jane.Doe@Example.CO.UK "), "jane.doe@example.co.uk");
  assert.equal(normaliseEmail(""), null);
  assert.equal(normaliseEmail(undefined), null);
});

test("same message within the window is a duplicate", () => {
  const dup = findDuplicateSubmission([row("a", 3, "We need more MSP clients")], "we need  more MSP clients ", now);
  assert.equal(dup?.id, "a");
});

test("returns the most recent matching lead", () => {
  const dup = findDuplicateSubmission([row("old", 10, "hi"), row("new", 1, "hi")], "hi", now);
  assert.equal(dup?.id, "new");
});

test("different message is not a duplicate", () => {
  assert.equal(findDuplicateSubmission([row("a", 1, "first enquiry")], "second enquiry", now), null);
});

test("same message outside the window is not a duplicate", () => {
  assert.equal(findDuplicateSubmission([row("a", 16, "hi")], "hi", now), null);
});

test("rows without a stored message never match", () => {
  assert.equal(findDuplicateSubmission([row("a", 1, undefined)], "hi", now), null);
  assert.equal(
    findDuplicateSubmission([{ id: "b", status: "new", created_at: now.toISOString(), raw_payload: null }], "hi", now),
    null,
  );
});
