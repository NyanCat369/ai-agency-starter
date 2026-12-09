import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getActiveClients, previewPath } from "@/lib/admin-portal-data";
import { getBillingOverview, getChecklist, getFxRates, getOutreachStats, getPipeline, getTasks } from "@/lib/hq-data";
import { hqToday } from "@/lib/hq-format";
import { parseRange } from "@/lib/portal-data";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { ChecklistSection } from "./checklist-section";
import { ClientsSection } from "./clients-section";
import { MoneySection } from "./money-section";
import { OutreachSection } from "./outreach-section";
import { PipelineSection } from "./pipeline-section";
import { TasksSection } from "./tasks-section";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Today",
};

// The morning page, in the order it will be read. Blocks not built yet show
// the step that builds them (see docs/jkm-hq.md).
const NEEDS_YOU = { title: "Needs you", step: 8, note: "Replies waiting, calls today and this week, tasks due." };

export default async function TodayPage(props: { searchParams: Promise<{ client?: string | string[]; range?: string | string[] }> }) {
  // Server-side check in addition to the proxy: no data loads without it.
  await requireDashboardUser();
  const searchParams = await props.searchParams;

  // The old portal preview URL. Redirects only for a slug from the
  // non-internal client list; anything else lands on plain /dashboard.
  if (searchParams.client !== undefined) {
    redirect(previewPath(searchParams.client, await getActiveClients(), searchParams.range));
  }

  const range = parseRange(searchParams.range);
  const [outreach, billing, fx, tasks, checklist, pipeline] = await Promise.all([
    getOutreachStats(range),
    getBillingOverview(),
    getFxRates(),
    getTasks(),
    getChecklist(),
    getPipeline(),
  ]);
  const now = new Date();

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <h1 className="text-lg font-semibold tracking-tight">Today</h1>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Placeholder {...NEEDS_YOU} wide />
        <OutreachSection stats={outreach} range={range} now={now} />
        <PipelineSection prospects={pipeline.prospects} fx={fx} today={hqToday(now)} />
        <ClientsSection rows={billing} today={hqToday(now)} />
        <MoneySection rows={billing} fx={fx} now={now} />
        <TasksSection open={tasks.open} />
        <ChecklistSection items={checklist} />
      </div>
    </main>
  );
}

function Placeholder({ title, step, note, wide = false }: { title: string; step: number; note: string; wide?: boolean }) {
  return (
    <section className={`rounded-md border border-zinc-800 p-4 ${wide ? "md:col-span-2" : ""}`}>
      <h2 className="text-sm font-medium text-zinc-200">{title}</h2>
      <p className="mt-1 text-xs text-zinc-500">{note}</p>
      <p className="mt-3 text-sm text-zinc-400">
        Coming in step <span className="tabular-nums">{step}</span>
      </p>
    </section>
  );
}
