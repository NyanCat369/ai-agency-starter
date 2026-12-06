import Link from "next/link";
import {
  formatCount,
  formatPercent,
  relativeTime,
  type MeetingStatus,
  type PortalMeeting,
  type PortalRange,
  type PortalStats,
} from "@/lib/portal-data";
import { ActivityChart, ActivityLegend } from "./activity-chart";
import { LocalTime } from "./local-time";
import { signOutPortal } from "./actions";

// The portal page's markup, separate from data loading (page.tsx) so it only
// ever renders what it is given.

const statusLabels: Record<MeetingStatus, string> = {
  booked: "Booked",
  held: "Held",
  no_show: "No-show",
  cancelled: "Cancelled",
  rescheduled: "Rescheduled",
};

const shortDate = (day: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

export type PortalViewProps = {
  clientName: string;
  range: PortalRange;
  stats: PortalStats;
  meetings: PortalMeeting[];
  now: Date;
} & (
  // The client's own portal: their email and a sign-out button in the header.
  | { mode: "portal"; email: string }
  // Inside the admin dashboard: no account controls, range links stay on /dashboard.
  | { mode: "admin"; rangeHref: (range: PortalRange) => string }
);

export function PortalView(props: PortalViewProps) {
  const { clientName, range, stats, meetings, now } = props;
  const { totals } = stats;
  const rangeLabel = `last ${range} days`;
  const hasActivity = stats.days.some((d) => d.sent > 0 || d.replies > 0);
  const rangeHref = props.mode === "admin" ? props.rangeHref : (value: PortalRange) => `/portal?range=${value}`;
  const Outer = props.mode === "portal" ? "main" : "div";

  return (
    <Outer className={props.mode === "portal" ? "min-h-screen bg-obsidian px-4 py-8 text-zinc-100 sm:px-6 sm:py-10" : "text-zinc-100"}>
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-800 pb-6">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
              {props.mode === "portal" ? "JKM Growth client portal" : "Client view: what this client sees in their portal"}
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-50">{clientName}</h1>
            <p className="mt-1 text-sm text-zinc-400">
              {stats.lastSyncedAt ? (
                <>
                  Last updated{" "}
                  <time dateTime={stats.lastSyncedAt}>{relativeTime(stats.lastSyncedAt, now)}</time>
                </>
              ) : (
                "No data yet"
              )}
            </p>
          </div>
          {props.mode === "portal" && (
            <div className="flex items-center gap-3">
              <span className="hidden text-sm text-zinc-500 sm:inline">{props.email}</span>
              <form action={signOutPortal}>
                <button
                  type="submit"
                  className="rounded-md border border-zinc-800 px-3 py-1.5 text-sm text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                >
                  Sign out
                </button>
              </form>
            </div>
          )}
        </header>

        <div className="mt-8 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-medium text-zinc-200">Campaign results, {rangeLabel}</h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              {shortDate(stats.from)} – {shortDate(stats.to)} (UTC days)
            </p>
          </div>
          <RangeToggle current={range} href={rangeHref} />
        </div>

        <section aria-label="Key figures" className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-zinc-800 bg-zinc-800 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
          <div className="col-span-2 bg-obsidian p-5 lg:col-span-1">
            <p className="text-sm text-zinc-400">Meetings booked</p>
            <p className="mt-2 text-5xl font-semibold tracking-tight text-zinc-50 tabular-nums">{formatCount(totals.meetingsBooked)}</p>
          </div>
          <Figure label="Sent" value={formatCount(totals.sent)} note={`${formatCount(totals.delivered)} sent minus bounces`} />
          <Figure label="Reply rate" value={formatPercent(totals.replyRate)} note={`${formatCount(totals.replies)} ${totals.replies === 1 ? "reply" : "replies"}`} />
          <Figure label="Positive replies" value={formatCount(totals.positiveReplies)} note="Interested or accepted" />
          <Figure
            label="Bounce rate"
            value={formatPercent(totals.bounceRate)}
            note={`${formatCount(totals.bounces)} ${totals.bounces === 1 ? "bounce" : "bounces"} · ${formatCount(totals.optOuts)} ${totals.optOuts === 1 ? "opt-out" : "opt-outs"}`}
          />
        </section>

        <section aria-labelledby="activity-heading" className="mt-6 rounded-md border border-zinc-800">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-5 py-3">
            <h2 id="activity-heading" className="text-sm font-medium text-zinc-200">
              Daily activity
            </h2>
            {hasActivity && <ActivityLegend />}
          </div>
          {hasActivity ? (
            <>
              <div className="overflow-x-auto px-3 py-4 sm:px-5">
                <ActivityChart days={stats.days} rangeLabel={rangeLabel} />
              </div>
              <details className="border-t border-zinc-800 px-5 py-3 text-sm">
                <summary className="cursor-pointer text-zinc-400 hover:text-zinc-200">View as table</summary>
                <div className="mt-3 max-h-80 overflow-auto">
                  <table className="w-full text-left text-sm tabular-nums">
                    <thead className="text-xs text-zinc-500">
                      <tr>
                        <th className="py-1.5 pr-4 font-medium">Day (UTC)</th>
                        <th className="py-1.5 pr-4 text-right font-medium">Sent</th>
                        <th className="py-1.5 pr-4 text-right font-medium">Replies</th>
                        <th className="py-1.5 pr-4 text-right font-medium">Positive</th>
                        <th className="py-1.5 pr-4 text-right font-medium">Meetings</th>
                        <th className="py-1.5 pr-4 text-right font-medium">Bounces</th>
                        <th className="py-1.5 text-right font-medium">Opt-outs</th>
                      </tr>
                    </thead>
                    <tbody className="text-zinc-300">
                      {stats.days.map((d) => (
                        <tr key={d.day} className="border-t border-zinc-800/70">
                          <td className="py-1.5 pr-4">{shortDate(d.day)}</td>
                          <td className="py-1.5 pr-4 text-right">{formatCount(d.sent)}</td>
                          <td className="py-1.5 pr-4 text-right">{formatCount(d.replies)}</td>
                          <td className="py-1.5 pr-4 text-right">{formatCount(d.positiveReplies)}</td>
                          <td className="py-1.5 pr-4 text-right">{formatCount(d.meetingsBooked)}</td>
                          <td className="py-1.5 pr-4 text-right">{formatCount(d.bounces)}</td>
                          <td className="py-1.5 text-right">{formatCount(d.optOuts)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <p className="px-5 py-10 text-sm text-zinc-500">
              No campaign activity in the {rangeLabel} yet. Figures appear here after the first sync.
            </p>
          )}
        </section>

        <section aria-labelledby="meetings-heading" className="mt-6 rounded-md border border-zinc-800">
          <div className="border-b border-zinc-800 px-5 py-3">
            <h2 id="meetings-heading" className="text-sm font-medium text-zinc-200">
              Meetings
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">Upcoming, then the last 30 days. Times are in your local time zone.</p>
          </div>
          {meetings.length > 0 ? <MeetingsTable meetings={meetings} /> : <p className="px-5 py-10 text-sm text-zinc-500">No meetings to show yet. Booked meetings will appear here.</p>}
        </section>
      </div>
    </Outer>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="min-w-0 bg-obsidian p-4 sm:p-5">
      <p className="text-sm text-zinc-400">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-zinc-100 tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-zinc-500 tabular-nums">{note}</p>
    </div>
  );
}

function RangeToggle({ current, href }: { current: PortalRange; href: (range: PortalRange) => string }) {
  return (
    <nav aria-label="Date range" className="flex rounded-md border border-zinc-800 p-0.5 text-sm">
      {([7, 30] as const).map((value) => (
        <Link
          key={value}
          href={href(value)}
          aria-current={value === current ? "page" : undefined}
          className={`rounded px-3 py-1 tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
            value === current ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          {value} days
        </Link>
      ))}
    </nav>
  );
}

const sectionLabels: Record<PortalMeeting["when"], string> = {
  upcoming: "Upcoming",
  past: "Last 30 days",
  undated: "Date to be confirmed",
};

function MeetingsTable({ meetings }: { meetings: PortalMeeting[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="text-xs text-zinc-500">
          <tr>
            <th className="px-5 py-2 font-medium">Company</th>
            <th className="px-5 py-2 font-medium">Contact</th>
            <th className="px-5 py-2 font-medium">Date</th>
            <th className="px-5 py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {meetings.map((m, i) => (
            <MeetingRows key={m.id} meeting={m} showSection={i === 0 || meetings[i - 1].when !== m.when} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MeetingRows({ meeting: m, showSection }: { meeting: PortalMeeting; showSection: boolean }) {
  return (
    <>
      {showSection && (
        <tr className="border-t border-zinc-800">
          <th colSpan={4} scope="colgroup" className="bg-zinc-900/40 px-5 py-1.5 text-xs font-medium text-zinc-500">
            {sectionLabels[m.when]}
          </th>
        </tr>
      )}
      <tr className="border-t border-zinc-800/70">
        <td className="px-5 py-2.5 text-zinc-200">{m.company}</td>
        <td className="px-5 py-2.5 text-zinc-300">{m.contactName}</td>
        <td className="px-5 py-2.5 text-zinc-300">
          <LocalTime iso={m.meetingAt} />
        </td>
        <td className={`px-5 py-2.5 ${m.status === "cancelled" || m.status === "no_show" ? "text-zinc-500" : "text-zinc-300"}`}>
          {statusLabels[m.status]}
        </td>
      </tr>
    </>
  );
}
