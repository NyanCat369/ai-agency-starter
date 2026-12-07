import type { Metadata } from "next";
import Link from "next/link";
import {
  getRecentLeads,
  getUpcomingMeetings,
  type LeadStatus,
  type MeetingStatus,
  type Temperature,
} from "@/lib/dashboard-data";
import { getDefaultTimezone, getDisplayLocale, startOfDayInZone } from "@/lib/locale";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { signOut } from "@/app/login/actions";
import { getActiveClients, getClientMeetingsForAdmin, getClientStatsForAdmin, resolveSelectedClient } from "@/lib/admin-portal-data";
import { parseRange } from "@/lib/portal-data";
import { PortalView } from "@/app/portal/portal-view";
import { ClientSwitcher } from "./client-switcher";

// Render per request so Supabase data and "received X ago" stay current.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dashboard · Lead Intake Agent",
  robots: { index: false, follow: false },
};

const statusStyles: Record<LeadStatus, string> = {
  new: "bg-sky-500/10 text-sky-300 ring-sky-500/30",
  qualifying: "bg-violet-500/10 text-violet-300 ring-violet-500/30",
  qualified: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30",
  booked: "bg-teal-500/10 text-teal-300 ring-teal-500/30",
  unqualified: "bg-zinc-500/10 text-zinc-400 ring-zinc-500/30",
  lost: "bg-rose-500/10 text-rose-300 ring-rose-500/30",
};

const temperatureStyles: Record<Temperature, string> = {
  hot: "text-orange-300",
  warm: "text-amber-200",
  cold: "text-sky-300",
};

const pipelineColors: Record<LeadStatus, string> = {
  new: "bg-sky-400",
  qualifying: "bg-violet-400",
  qualified: "bg-emerald-400",
  booked: "bg-teal-400",
  unqualified: "bg-zinc-500",
  lost: "bg-rose-400",
};

const meetingStatusStyles: Record<MeetingStatus, string> = {
  confirmed: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30",
  requested: "bg-amber-500/10 text-amber-300 ring-amber-500/30",
  rescheduled: "bg-violet-500/10 text-violet-300 ring-violet-500/30",
};

function Badge({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${className}`}
    >
      {children}
    </span>
  );
}

function formatRelative(iso: string) {
  const diffMin = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffMin < 60 * 24) return `${Math.round(diffMin / 60)}h ago`;
  return `${Math.round(diffMin / (60 * 24))}d ago`;
}

// Dates render in the configured business time zone (Europe/London by default),
// not the server's, so GMT/BST is handled correctly on UTC hosts.
const displayTimezone = getDefaultTimezone();
const displayLocale = getDisplayLocale();
const weekdayFmt = new Intl.DateTimeFormat(displayLocale, { weekday: "short", timeZone: displayTimezone });
const dayFmt = new Intl.DateTimeFormat(displayLocale, { day: "numeric", timeZone: displayTimezone });
const timeFmt = new Intl.DateTimeFormat(displayLocale, {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: displayTimezone,
  timeZoneName: "short",
});

export default async function DashboardPage(props: { searchParams: Promise<{ client?: string | string[]; range?: string | string[] }> }) {
  // Server-side check in addition to the proxy: no data loads without it.
  const user = await requireDashboardUser();
  const searchParams = await props.searchParams;
  const clients = await getActiveClients();
  // ?client= is honoured only if it names an active client from this list.
  const selected = resolveSelectedClient(searchParams.client, clients);

  const header = (
    <header className="border-b border-white/5 bg-zinc-950/80 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-indigo-500 to-teal-400 text-sm font-bold">
            AI
          </div>
          <div>
            <h1 className="text-sm font-semibold">Lead Intake Agent</h1>
            <p className="text-xs text-zinc-500">Qualification &amp; booking overview</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
          <ClientSwitcher clients={clients} selected={selected?.slug ?? null} />
          <Link href="/dashboard/clients" className="rounded-md px-2.5 py-1.5 font-medium text-zinc-300 ring-1 ring-inset ring-white/10 transition-colors hover:bg-white/5 hover:text-white">
            Clients
          </Link>
          <span className="hidden sm:inline">{user.email}</span>
          <form action={signOut}>
            <button
              type="submit"
              className="rounded-md px-2.5 py-1.5 font-medium text-zinc-300 ring-1 ring-inset ring-white/10 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              Sign out
            </button>
          </form>
        </div>
      </div>
    </header>
  );

  if (selected) {
    // The client's portal, exactly as they see it, read with the service-role
    // client filtered by the id from the validated list above.
    const range = parseRange(searchParams.range);
    const [stats, clientMeetings] = await Promise.all([getClientStatsForAdmin(selected.id, range), getClientMeetingsForAdmin(selected.id)]);
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100">
        {header}
        <main className="px-4 py-8 sm:px-6">
          <PortalView
            mode="admin"
            clientName={selected.name}
            range={range}
            stats={stats}
            meetings={clientMeetings}
            now={new Date()}
            rangeHref={(value) => `/dashboard?client=${selected.slug}&range=${value}`}
          />
        </main>
      </div>
    );
  }

  const [leads, meetings] = await Promise.all([getRecentLeads(), getUpcomingMeetings()]);

  const startOfToday = startOfDayInZone(new Date(), displayTimezone);
  const leadsToday = leads.filter((l) => new Date(l.receivedAt) >= startOfToday).length;

  const total = leads.length;
  const qualified = leads.filter((l) => l.status === "qualified" || l.status === "booked").length;
  const inProgress = leads.filter((l) => l.status === "new" || l.status === "qualifying").length;
  const scored = leads.filter((l) => l.score !== null);
  const avgScore = Math.round(scored.reduce((sum, l) => sum + (l.score ?? 0), 0) / (scored.length || 1));

  const stats = [
    { label: "Leads today", value: leadsToday, hint: `${inProgress} awaiting AI` },
    { label: "Qualified", value: qualified, hint: `${Math.round((qualified / (total || 1)) * 100)}% rate` },
    { label: "Upcoming meetings", value: meetings.length, hint: "next 7 days, incl. requested" },
    { label: "Avg. lead score", value: avgScore, hint: "out of 100" },
  ];

  const pipeline: LeadStatus[] = ["new", "qualifying", "qualified", "booked", "unqualified"];

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {header}

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="rounded-xl border border-white/5 bg-zinc-900/60 p-4">
              <p className="text-xs font-medium text-zinc-500">{s.label}</p>
              <p className="mt-2 text-3xl font-semibold tabular-nums">{s.value}</p>
              <p className="mt-1 text-xs text-zinc-500">{s.hint}</p>
            </div>
          ))}
        </section>

        <section className="rounded-xl border border-white/5 bg-zinc-900/60 p-4">
          <h2 className="text-sm font-semibold">Pipeline</h2>
          <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-zinc-800">
            {pipeline.map((status) => {
              const count = leads.filter((l) => l.status === status).length;
              return (
                <div
                  key={status}
                  className={pipelineColors[status]}
                  style={{ width: `${total ? (count / total) * 100 : 0}%` }}
                  title={`${status}: ${count}`}
                />
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
            {pipeline.map((status) => (
              <span key={status} className="flex items-center gap-1.5 capitalize">
                <span className={`h-2 w-2 rounded-full ${pipelineColors[status]}`} />
                {status}
                <span className="tabular-nums text-zinc-200">
                  {leads.filter((l) => l.status === status).length}
                </span>
              </span>
            ))}
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-3">
          <section className="overflow-hidden rounded-xl border border-white/5 bg-zinc-900/60 lg:col-span-2">
            <div className="flex items-center justify-between px-4 py-3">
              <h2 className="text-sm font-semibold">Active leads</h2>
              <span className="text-xs text-zinc-500">{total} most recent</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-y border-white/5 text-xs text-zinc-500">
                  <tr>
                    <th className="px-4 py-2 font-medium">Lead</th>
                    <th className="px-4 py-2 font-medium">Intent</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                    <th className="px-4 py-2 text-right font-medium">Score</th>
                    <th className="px-4 py-2 text-right font-medium">Received</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {leads.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-xs text-zinc-500">
                        No leads yet. New submissions to the webhook will appear here.
                      </td>
                    </tr>
                  )}
                  {leads.map((lead) => (
                    <tr key={lead.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <p className="font-medium text-zinc-100">{lead.name}</p>
                        <p className="text-xs text-zinc-500">
                          {lead.company} · {lead.source}
                        </p>
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 text-zinc-400">{lead.intent}</td>
                      <td className="px-4 py-3">
                        <Badge className={statusStyles[lead.status]}>{lead.status}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {lead.score !== null && lead.temperature ? (
                          <span className={temperatureStyles[lead.temperature]}>
                            {lead.score}
                            <span className="ml-1 text-xs capitalize text-zinc-500">{lead.temperature}</span>
                          </span>
                        ) : (
                          <span className="text-zinc-600">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-zinc-500">
                        {formatRelative(lead.receivedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-xl border border-white/5 bg-zinc-900/60">
            <div className="px-4 py-3">
              <h2 className="text-sm font-semibold">Scheduled meetings</h2>
            </div>
            <ul className="divide-y divide-white/5 border-t border-white/5">
              {meetings.length === 0 && (
                <li className="px-4 py-8 text-center text-xs text-zinc-500">
                  No meetings in the next 7 days.
                </li>
              )}
              {meetings.map((m) => {
                const start = new Date(m.startsAt);
                return (
                  <li key={m.id} className="flex gap-3 px-4 py-3">
                    <div className="w-14 shrink-0 rounded-lg bg-zinc-800/80 py-1.5 text-center">
                      <p className="text-[10px] uppercase tracking-wide text-zinc-500">
                        {weekdayFmt.format(start)}
                      </p>
                      <p className="text-lg font-semibold leading-tight tabular-nums">{dayFmt.format(start)}</p>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-sm font-medium">{m.leadName}</p>
                        <Badge className={meetingStatusStyles[m.status]}>{m.status}</Badge>
                      </div>
                      <p className="truncate text-xs text-zinc-500">
                        {m.title} · {m.company}
                      </p>
                      <p className="mt-1 text-xs text-zinc-400">
                        {timeFmt.format(start)} · {m.durationMin} min · {m.channel}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </main>
    </div>
  );
}
