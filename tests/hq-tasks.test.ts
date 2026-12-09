import { test } from "node:test";
import assert from "node:assert/strict";
import { hqToday } from "../lib/hq-format.ts";
import { checklistProgress, sortDoneTasks, sortOpenTasks, taskBucket, type ChecklistItem, type TaskItem } from "../lib/hq-tasks.ts";

const task = (id: string, over: Partial<TaskItem> = {}): TaskItem => ({
  id,
  title: id,
  dueOn: null,
  doneAt: null,
  createdAt: "2026-12-01T10:00:00Z",
  clientId: null,
  prospectId: null,
  linkName: null,
  linkKind: null,
  ...over,
});

test("buckets: overdue before today, today, upcoming after, undated without a date", () => {
  assert.equal(taskBucket("2026-12-08", "2026-12-09"), "overdue");
  assert.equal(taskBucket("2026-12-09", "2026-12-09"), "today");
  assert.equal(taskBucket("2026-12-10", "2026-12-09"), "upcoming");
  assert.equal(taskBucket(null, "2026-12-09"), "undated");
});

test("open tasks: overdue (oldest first), today, upcoming by date, then no date; done ones left out", () => {
  const sorted = sortOpenTasks(
    [
      task("undated-new", { createdAt: "2026-12-05T10:00:00Z" }),
      task("upcoming-late", { dueOn: "2026-12-20" }),
      task("today", { dueOn: "2026-12-09" }),
      task("overdue-recent", { dueOn: "2026-12-08" }),
      task("undated-old", { createdAt: "2026-11-01T10:00:00Z" }),
      task("upcoming-soon", { dueOn: "2026-12-10" }),
      task("overdue-old", { dueOn: "2026-11-30" }),
      task("done", { dueOn: "2026-11-01", doneAt: "2026-12-01T10:00:00Z" }),
    ],
    "2026-12-09",
  );
  assert.deepEqual(
    sorted.map((t) => `${t.id}:${t.bucket}`),
    ["overdue-old:overdue", "overdue-recent:overdue", "today:today", "upcoming-soon:upcoming", "upcoming-late:upcoming", "undated-old:undated", "undated-new:undated"],
  );
});

test("open tasks: same due date goes to the older task first", () => {
  const sorted = sortOpenTasks(
    [task("b", { dueOn: "2026-12-10", createdAt: "2026-12-02T10:00:00Z" }), task("a", { dueOn: "2026-12-10", createdAt: "2026-12-01T10:00:00Z" })],
    "2026-12-09",
  );
  assert.deepEqual(sorted.map((t) => t.id), ["a", "b"]);
});

test("open tasks: 'today' is Ljubljana's date, which changes at 23:00 UTC in winter", () => {
  const tasks = [task("due-8th", { dueOn: "2026-12-08" }), task("due-9th", { dueOn: "2026-12-09" })];
  // 22:30 UTC on the 8th is 23:30 in Ljubljana: the 8th is still today.
  const before = sortOpenTasks(tasks, hqToday(new Date("2026-12-08T22:30:00Z")));
  assert.deepEqual(before.map((t) => `${t.id}:${t.bucket}`), ["due-8th:today", "due-9th:upcoming"]);
  // 23:30 UTC on the 8th is 00:30 on the 9th in Ljubljana: the 8th is overdue.
  const after = sortOpenTasks(tasks, hqToday(new Date("2026-12-08T23:30:00Z")));
  assert.deepEqual(after.map((t) => `${t.id}:${t.bucket}`), ["due-8th:overdue", "due-9th:today"]);
});

test("done tasks: most recently done first, open ones left out", () => {
  const sorted = sortDoneTasks([
    task("open"),
    task("earlier", { doneAt: "2026-12-01T10:00:00Z" }),
    task("latest", { doneAt: "2026-12-08T10:00:00Z" }),
  ]);
  assert.deepEqual(sorted.map((t) => t.id), ["latest", "earlier"]);
});

const ITEMS: ChecklistItem[] = [
  { key: "domain", label: "Domain", sort: 10, doneOn: "2026-11-01", note: "" },
  { key: "workspace", label: "Google Workspace", sort: 20, doneOn: null, note: "" },
  { key: "warmup", label: "Mailbox warm-up", sort: 30, doneOn: "2026-11-15", note: "" },
  { key: "postal_address", label: "Postal address", sort: 40, doneOn: null, note: "" },
  { key: "verifier_credits", label: "Email verifier credits", sort: 50, doneOn: null, note: "" },
  { key: "company_registration", label: "Company registration", sort: 60, doneOn: null, note: "" },
  { key: "legal_pages", label: "Legal pages published", sort: 70, doneOn: "2026-12-01", note: "" },
  { key: "accountant", label: "Accountant", sort: 80, doneOn: null, note: "" },
];

test("checklist: done count, open items in sort order", () => {
  const p = checklistProgress([...ITEMS].reverse());
  assert.equal(p.done, 3);
  assert.equal(p.total, 8);
  assert.equal(p.complete, false);
  assert.deepEqual(p.open.map((i) => i.key), ["workspace", "postal_address", "verifier_credits", "company_registration", "accountant"]);
});

test("checklist: complete only when all rows are done, and an empty list is not complete", () => {
  const all = checklistProgress(ITEMS.map((i) => ({ ...i, doneOn: "2026-12-09" })));
  assert.deepEqual([all.done, all.total, all.complete, all.open.length], [8, 8, true, 0]);
  const none = checklistProgress([]);
  assert.deepEqual([none.done, none.total, none.complete], [0, 0, false]);
});
