import Link from "next/link";
import { checklistProgress, type ChecklistItem } from "@/lib/hq-tasks";

// Business setup. One primary number: N / 8 done. Collapses to one line when
// everything is done.
export function ChecklistSection({ items }: { items: ChecklistItem[] }) {
  const progress = checklistProgress(items);

  if (progress.complete) {
    return (
      <section aria-label="Checklist" className="flex items-center justify-between gap-3 rounded-md border border-zinc-800 px-4 py-3">
        <p className="text-sm text-zinc-400">Business setup complete</p>
        <Link href="/dashboard/checklist" className="text-sm text-zinc-500 hover:text-white">
          View →
        </Link>
      </section>
    );
  }

  return (
    <section aria-labelledby="checklist" className="rounded-md border border-zinc-800">
      <div className="flex items-end justify-between gap-3 border-b border-zinc-800 px-4 py-3">
        <h2 id="checklist" className="text-sm font-medium text-zinc-200">
          Checklist
        </h2>
        <Link href="/dashboard/checklist" className="text-sm text-zinc-400 hover:text-white">
          Manage →
        </Link>
      </div>
      <div className="p-4">
        <p className="text-sm text-zinc-400">Business setup</p>
        <p className="mt-1 text-5xl font-semibold tracking-tight text-zinc-50 tabular-nums">
          {progress.done} <span className="text-2xl text-zinc-500">/ {progress.total} done</span>
        </p>
      </div>
      {progress.open.length > 0 && (
        <ul className="divide-y divide-zinc-800 border-t border-zinc-800">
          {progress.open.map((i) => (
            <li key={i.key} className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm">
              <span className="text-zinc-100">{i.label}</span>
              <span className="text-xs text-amber-300">Open</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
