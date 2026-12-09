import Link from "next/link";
import type { OpenTask } from "@/lib/hq-tasks";
import { TaskDue } from "./task-due";

/** How many open tasks the Today page lists. */
const TODAY_TASK_LIMIT = 7;

// Open tasks. One primary number: overdue.
export function TasksSection({ open }: { open: OpenTask[] }) {
  const overdue = open.filter((t) => t.bucket === "overdue").length;
  const next = open.slice(0, TODAY_TASK_LIMIT);

  return (
    <section aria-labelledby="tasks" className="rounded-md border border-zinc-800">
      <div className="flex items-end justify-between gap-3 border-b border-zinc-800 px-4 py-3">
        <h2 id="tasks" className="text-sm font-medium text-zinc-200">
          Tasks
        </h2>
        <Link href="/dashboard/tasks" className="text-sm text-zinc-400 hover:text-white">
          Manage →
        </Link>
      </div>
      <div className="p-4">
        <p className="text-sm text-zinc-400">Overdue</p>
        <p className={`mt-1 text-5xl font-semibold tracking-tight tabular-nums ${overdue > 0 ? "text-rose-300" : "text-zinc-50"}`}>{overdue}</p>
        <p className="mt-1 text-xs text-zinc-500">
          <span className="tabular-nums">{open.length}</span> open
        </p>
      </div>
      {next.length === 0 ? (
        <p className="border-t border-zinc-800 px-4 py-4 text-sm text-zinc-500">Nothing open.</p>
      ) : (
        <ul className="divide-y divide-zinc-800 border-t border-zinc-800">
          {next.map((t) => (
            <li key={t.id} className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm">
              <div className="min-w-0">
                <p className={`truncate ${t.bucket === "overdue" ? "text-rose-200" : "text-zinc-100"}`}>{t.title}</p>
                {t.linkKind && <p className="truncate text-xs text-zinc-500">{t.linkName ?? "(removed)"}</p>}
              </div>
              <span className="shrink-0 text-xs">
                <TaskDue dueOn={t.dueOn} bucket={t.bucket} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
