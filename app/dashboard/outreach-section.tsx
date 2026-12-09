import Link from "next/link";
import { formatHqDateTime } from "@/lib/hq-format";
import { syncFreshness, SYNC_STALE_HOURS } from "@/lib/hq-data";
import { formatCount, formatPercent, relativeTime, type PortalRange, type PortalStats } from "@/lib/portal-data";
import { ActivityChart, ActivityLegend } from "@/app/portal/activity-chart";

// JKM's own campaign, from its Sellbird via the sync (internal client "jkm").
// One primary number: positive replies.
export function OutreachSection({ stats, range, now }: { stats: PortalStats | null; range: PortalRange; now: Date }) {
  return (
    <section aria-labelledby="outreach" className="rounded-md border border-zinc-800 md:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3">
        <div>
          <h2 id="outreach" className="text-sm font-medium text-zinc-200">
            Outreach
          </h2>
          <p className="text-xs text-zinc-500">JKM campaign, last {range} days (UTC days)</p>
        </div>
        <nav aria-label="Outreach range" className="flex rounded-md border border-zinc-800 p-0.5 text-sm">
          {([7, 30] as const).map((value) => (
            <Link
              key={value}
              href={`/dashboard?range=${value}`}
              aria-current={value === range ? "page" : undefined}
              className={`rounded px-3 py-1 tabular-nums transition-colors ${value === range ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:text-zinc-200"}`}
            >
              {value} days
            </Link>
          ))}
        </nav>
      </div>

      {stats === null ? (
        <p role="alert" className="m-4 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-amber-200">
          There is no internal JKM client yet. Run supabase/migrations/002_jkm_hq_internal_client.sql first.
        </p>
      ) : (
        <OutreachBody stats={stats} range={range} now={now} />
      )}
    </section>
  );
}

function OutreachBody({ stats, range, now }: { stats: PortalStats; range: PortalRange; now: Date }) {
  const { totals } = stats;
  const freshness = syncFreshness(stats.lastSyncedAt, now);
  const hasActivity = stats.days.some((d) => d.sent > 0 || d.replies > 0);

  return (
    <div className="space-y-4 p-4">
      {freshness === "fresh" && stats.lastSyncedAt ? (
        <p className="text-xs text-zinc-500">
          Last synced{" "}
          <time dateTime={stats.lastSyncedAt} title={formatHqDateTime(stats.lastSyncedAt)} className="tabular-nums">
            {relativeTime(stats.lastSyncedAt, now)}
          </time>
        </p>
      ) : (
        <p role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm text-amber-200">
          {freshness === "never" || !stats.lastSyncedAt ? (
            <>Never synced. Run the JKM sync (docs/jkm-hq.md).</>
          ) : (
            <>
              Last synced{" "}
              <time dateTime={stats.lastSyncedAt} title={formatHqDateTime(stats.lastSyncedAt)} className="tabular-nums">
                {relativeTime(stats.lastSyncedAt, now)}
              </time>
              , more than <span className="tabular-nums">{SYNC_STALE_HOURS}</span> hours ago. These numbers may be out of date.
            </>
          )}
        </p>
      )}

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-zinc-800 bg-zinc-800 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div className="col-span-2 bg-zinc-950 p-4 lg:col-span-1">
          <p className="text-sm text-zinc-400">Positive replies</p>
          <p className="mt-2 text-5xl font-semibold tracking-tight text-zinc-50 tabular-nums">{formatCount(totals.positiveReplies)}</p>
          <p className="mt-1 text-xs text-zinc-500">Interested or accepted</p>
        </div>
        <Figure label="Sent" value={formatCount(totals.sent)} />
        <Figure label="Replies" value={formatCount(totals.replies)} note={`${formatPercent(totals.replyRate)} reply rate`} />
        <Figure label="Meetings booked" value={formatCount(totals.meetingsBooked)} />
        <Figure label="Bounce rate" value={formatPercent(totals.bounceRate)} note={`${formatCount(totals.bounces)} ${totals.bounces === 1 ? "bounce" : "bounces"}`} />
      </div>

      <div className="rounded-md border border-zinc-800">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2">
          <h3 className="text-sm text-zinc-300">Daily activity</h3>
          {hasActivity && <ActivityLegend />}
        </div>
        {hasActivity ? (
          <div className="overflow-x-auto px-3 py-4">
            <ActivityChart days={stats.days} rangeLabel={`last ${range} days`} />
          </div>
        ) : (
          <p className="px-4 py-6 text-sm text-zinc-500">No emails sent or replies in this range.</p>
        )}
      </div>
    </div>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="bg-zinc-950 p-4">
      <p className="text-sm text-zinc-400">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-zinc-100 tabular-nums">{value}</p>
      {note && <p className="mt-1 text-xs text-zinc-500 tabular-nums">{note}</p>}
    </div>
  );
}
