import type { Metadata } from "next";
import { DONE_TASK_DAYS, getTasks } from "@/lib/hq-data";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { AddTaskForm, DoneTaskRow, OpenTaskRow } from "./forms";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tasks",
};

export default async function TasksPage() {
  // Server-side check in addition to the proxy; every action checks again.
  await requireDashboardUser();
  const { open, done, clients, prospects } = await getTasks();
  const overdue = open.filter((t) => t.bucket === "overdue").length;

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">Tasks</h1>
        <p className="text-xs text-zinc-500">Dates are day.month.year, Ljubljana time.</p>
      </div>

      <section aria-labelledby="add-task" className="rounded-md border border-zinc-800 p-4">
        <h2 id="add-task" className="text-sm font-medium text-zinc-200">
          New task
        </h2>
        <div className="mt-3">
          <AddTaskForm clients={clients} prospects={prospects} />
        </div>
      </section>

      <section aria-labelledby="open-tasks" className="rounded-md border border-zinc-800">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-zinc-800 px-4 py-3">
          <h2 id="open-tasks" className="text-sm font-medium text-zinc-200">
            Open <span className="tabular-nums text-zinc-500">{open.length}</span>
          </h2>
          {overdue > 0 && (
            <p className="text-xs text-rose-300">
              <span className="tabular-nums">{overdue}</span> overdue
            </p>
          )}
        </div>
        {open.length === 0 ? (
          <p className="px-4 py-6 text-sm text-zinc-500">Nothing open.</p>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {open.map((t) => (
              <OpenTaskRow key={t.id} task={t} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="done-tasks" className="rounded-md border border-zinc-800">
        <h2 id="done-tasks" className="border-b border-zinc-800 px-4 py-3 text-sm font-medium text-zinc-400">
          Done in the last <span className="tabular-nums">{DONE_TASK_DAYS}</span> days
        </h2>
        {done.length === 0 ? (
          <p className="px-4 py-6 text-sm text-zinc-600">Nothing done yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {done.map((t) => (
              <DoneTaskRow key={t.id} task={t} />
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
