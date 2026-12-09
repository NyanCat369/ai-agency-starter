import { formatHqDate } from "@/lib/hq-format";
import type { TaskBucket } from "@/lib/hq-tasks";

/** A task's due date: overdue in red, "Today", the date, or "No date". */
export function TaskDue({ dueOn, bucket }: { dueOn: string | null; bucket: TaskBucket }) {
  if (bucket === "undated" || !dueOn) return <span className="text-zinc-600">No date</span>;
  if (bucket === "today") return <span className="text-zinc-100">Today</span>;
  return (
    <time dateTime={dueOn} className={`tabular-nums ${bucket === "overdue" ? "text-rose-300" : "text-zinc-400"}`}>
      {formatHqDate(dueOn)}
      {bucket === "overdue" && <span className="sr-only"> (overdue)</span>}
    </time>
  );
}
