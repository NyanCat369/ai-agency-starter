import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getActiveClients, previewPath } from "@/lib/admin-portal-data";
import { requireDashboardUser } from "@/lib/supabase-auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Today",
};

// The morning page, in the order it will be read. Each block is built in the
// step shown (see docs/jkm-hq.md).
const BLOCKS = [
  { title: "Today", step: 8, note: "Replies waiting, calls today and this week, tasks due." },
  { title: "Outreach", step: 3, note: "JKM's own campaign from Sellbird: sent, replies, positive replies, meetings, bounce rate." },
  { title: "Pipeline", step: 7, note: "Prospects by stage, next actions and value." },
  { title: "Clients", step: 5, note: "Paying clients with plan, fee, term and status." },
  { title: "Money", step: 5, note: "MRR in EUR, setup fees this month, expected next month." },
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

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <h1 className="text-lg font-semibold tracking-tight">Today</h1>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {BLOCKS.map((b) => (
          <section key={b.title} className="rounded-md border border-zinc-800 p-4">
            <h2 className="text-sm font-medium text-zinc-200">{b.title}</h2>
            <p className="mt-1 text-xs text-zinc-500">{b.note}</p>
            <p className="mt-3 text-sm text-zinc-400">
              Coming in step <span className="tabular-nums">{b.step}</span>
            </p>
          </section>
        ))}
      </div>
    </main>
  );
}
