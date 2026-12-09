import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getActiveClients, previewPath } from "@/lib/admin-portal-data";
import { getBillingOverview, getChecklist, getFxRates, getNeedsYou, getOutreachStats, getPipeline, getTasks } from "@/lib/hq-data";
import { hqToday } from "@/lib/hq-format";
import { overdueSetupFees } from "@/lib/hq-needs";
import { parseRange } from "@/lib/portal-data";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { ChecklistSection } from "./checklist-section";
import { ClientsSection } from "./clients-section";
import { MoneySection } from "./money-section";
import { NeedsYouSection } from "./needs-you-section";
import { OutreachSection } from "./outreach-section";
import { PipelineSection } from "./pipeline-section";
import { TasksSection } from "./tasks-section";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Today",
};

// The morning page, in the order it will be read (see docs/jkm-hq.md).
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
  const [outreach, billing, fx, tasks, checklist, pipeline, needs] = await Promise.all([
    getOutreachStats(range),
    getBillingOverview(),
    getFxRates(),
    getTasks(),
    getChecklist(),
    getPipeline(),
    getNeedsYou(),
  ]);
  const now = new Date();
  const today = hqToday(now);

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <h1 className="text-lg font-semibold tracking-tight">Today</h1>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <NeedsYouSection
          inbox={needs.inbox}
          calls={needs.calls}
          tasksDue={tasks.open.filter((t) => t.bucket === "overdue" || t.bucket === "today")}
          fees={overdueSetupFees(billing, today)}
          today={today}
          now={now}
        />
        <OutreachSection stats={outreach} range={range} now={now} />
        <PipelineSection prospects={pipeline.prospects} fx={fx} today={today} />
        <ClientsSection rows={billing} today={today} />
        <MoneySection rows={billing} fx={fx} now={now} />
        <TasksSection open={tasks.open} />
        <ChecklistSection items={checklist} />
      </div>
    </main>
  );
}
