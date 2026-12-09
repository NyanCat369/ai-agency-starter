// JKM HQ tasks and checklist: pure ordering and counting, no I/O.
// "Today" is the Ljubljana calendar date (hqToday in lib/hq-format.ts);
// due dates are calendar dates compared as YYYY-MM-DD strings.

export type TaskBucket = "overdue" | "today" | "upcoming" | "undated";

export interface TaskItem {
  id: string;
  title: string;
  dueOn: string | null;
  doneAt: string | null;
  createdAt: string;
  clientId: string | null;
  prospectId: string | null;
  /** The linked client's or prospect's name, if any and still there. */
  linkName: string | null;
  linkKind: "client" | "prospect" | null;
}

export type OpenTask = TaskItem & { bucket: TaskBucket };

const BUCKET_ORDER: Record<TaskBucket, number> = { overdue: 0, today: 1, upcoming: 2, undated: 3 };

export function taskBucket(dueOn: string | null, today: string): TaskBucket {
  if (!dueOn) return "undated";
  if (dueOn < today) return "overdue";
  return dueOn === today ? "today" : "upcoming";
}

/**
 * Open tasks in the order to work through them: overdue (oldest first), due
 * today, upcoming by date, then those with no date. Ties go to the older task.
 */
export function sortOpenTasks(tasks: TaskItem[], today: string): OpenTask[] {
  return tasks
    .filter((t) => t.doneAt === null)
    .map((t) => ({ ...t, bucket: taskBucket(t.dueOn, today) }))
    .sort(
      (a, b) =>
        BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket] ||
        (a.dueOn ?? "").localeCompare(b.dueOn ?? "") ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
}

/** Done tasks, most recently done first. */
export function sortDoneTasks(tasks: TaskItem[]): TaskItem[] {
  return tasks.filter((t) => t.doneAt !== null).sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? "") || a.id.localeCompare(b.id));
}

export interface ChecklistItem {
  key: string;
  label: string;
  sort: number;
  doneOn: string | null;
  note: string;
}

/** How much of the business checklist is done; `open` keeps the sort order. */
export function checklistProgress(items: ChecklistItem[]): { done: number; total: number; open: ChecklistItem[]; complete: boolean } {
  const sorted = [...items].sort((a, b) => a.sort - b.sort || a.key.localeCompare(b.key));
  const open = sorted.filter((i) => !i.doneOn);
  return { done: sorted.length - open.length, total: sorted.length, open, complete: sorted.length > 0 && open.length === 0 };
}
