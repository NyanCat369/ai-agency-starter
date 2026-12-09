import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getActiveClients, previewPath } from "@/lib/admin-portal-data";
import { getBillingOverview, getFxRates, getOutreachStats } from "@/lib/hq-data";
import { hqToday } from "@/lib/hq-money";
import { parseRange } from "@/lib/portal-data";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { ClientsSection } from "./clients-section";
import { MoneySection } from "./money-section";
import { OutreachSection } from "./outreach-section";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Today",
};

// The morning page, in the order it will be read. Blocks not built yet show
// the step that builds them (see docs/jkm-hq.md).
const NEEDS_YOU = { title: "Needs you", step: 8, note: "Replies waiting, calls today and this week, tasks due." };
const PIPELINE = { title: "Pipeline", step: 7, note: "Prospects by stage, next actions and value." };
const LATER = [
  { title: "Tasks", step: 6, note: "Open and overdue to-dos." },
  { title: "Checklist", step: 6, note: "Business setup items still open." },
] as const;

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
  const [outreach, billing, fx] = await Promise.all([getOutreachStats(range), getBillingOverview(), getFxRates()]);
  const now = new Date();

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <h1 className="text-lg font-semibold tracking-tight">Today</h1>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Placeholder {...NEEDS_YOU} wide />
        <OutreachSection stats={outreach} range={range} now={now} />
        <Placeholder {...PIPELINE} wide />
        <ClientsSection rows={billing} today={hqToday(now)} />
        <MoneySection rows={billing} fx={fx} now={now} />
        {LATER.map((b) => (
          <Placeholder key={b.title} {...b} />
        ))}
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
