import type { Metadata } from "next";
import { getChecklist } from "@/lib/hq-data";
import { checklistProgress } from "@/lib/hq-tasks";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { ChecklistRow } from "./forms";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Checklist",
};

export default async function ChecklistPage() {
  // Server-side check in addition to the proxy; the action checks again.
  await requireDashboardUser();
  const items = await getChecklist();
  const progress = checklistProgress(items);

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">Checklist</h1>
        <p className="text-xs text-zinc-500">
          Business setup. <span className="tabular-nums">{progress.done}</span> of <span className="tabular-nums">{progress.total}</span> done. Leave &quot;Done on&quot; empty while an item is open.
        </p>
      </div>
      <section aria-label="Business setup checklist" className="rounded-md border border-zinc-800">
        {items.length === 0 ? (
          <p className="px-4 py-6 text-sm text-amber-300">No checklist rows. Run supabase/migrations/003_jkm_hq_tables.sql, which seeds them.</p>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {items.map((item) => (
              <ChecklistRow key={item.key} item={item} />
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
