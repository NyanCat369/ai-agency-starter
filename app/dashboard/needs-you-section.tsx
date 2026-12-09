import Link from "next/link";
import type { InboxStatus } from "@/lib/hq-data";
import { syncFreshness, SYNC_STALE_HOURS } from "@/lib/hq-data";
import { formatHqDate, formatHqDateTime, formatHqTime, formatHqWeekday } from "@/lib/hq-format";
import { formatMoney } from "@/lib/hq-money";
import { shortAge, splitCalls, type CallItem, type OverdueFee } from "@/lib/hq-needs";
import type { OpenTask } from "@/lib/hq-tasks";
import { TaskDue } from "./task-due";

// What needs you this morning, in order: replies waiting, calls (today, then
// the rest of this Ljubljana week), tasks due or overdue, overdue setup fees.
// One primary number: replies waiting.
export function NeedsYouSection({
  inbox,
  calls,
  tasksDue,
  fees,
  today,
  now,
}: {
  inbox: InboxStatus | null;
  calls: CallItem[];
  tasksDue: OpenTask[];
  fees: OverdueFee[];
  today: string;
  now: Date;
}) {
  const { today: callsToday, later } = splitCalls(calls, today);
  const freshness = syncFreshness(inbox?.syncedAt ?? null, now);
  const waiting = inbox?.waiting ?? 0;
  const nothing = waiting === 0 && callsToday.length === 0 && later.length === 0 && tasksDue.length === 0 && fees.length === 0;

  const syncNote =
    freshness === "fresh" && inbox?.syncedAt ? (
      <span className="text-zinc-500">
        synced{" "}
        <time dateTime={inbox.syncedAt} title={formatHqDateTime(inbox.syncedAt)}>
          {shortAge(inbox.syncedAt, now)}
        </time>{" "}
        ago
      </span>
    ) : (
      <span className="text-amber-300">
        {inbox?.syncedAt ? (
          <>
            synced{" "}
            <time dateTime={inbox.syncedAt} title={formatHqDateTime(inbox.syncedAt)}>
              {shortAge(inbox.syncedAt, now)}
            </time>{" "}
            ago, more than {SYNC_STALE_HOURS} hours
          </>
        ) : (
          "inbox never synced"
        )}
      </span>
    );

  if (nothing) {
    return (
      <section aria-label="Needs you" className="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-zinc-800 px-4 py-3 md:col-span-2">
        <p className="text-sm text-zinc-300">Nothing needs you right now.</p>
        <p className="text-xs">{syncNote}</p>
      </section>
    );
  }

  return (
    <section aria-labelledby="needs-you" className="rounded-md border border-zinc-800 md:col-span-2">
      <h2 id="needs-you" className="border-b border-zinc-800 px-4 py-3 text-sm font-medium text-zinc-200">
        Needs you
      </h2>
      <div className="p-4">
        <p className="text-sm text-zinc-400">Replies waiting</p>
        <p className="mt-1 text-5xl font-semibold tracking-tight text-zinc-50 tabular-nums">{waiting}</p>
        <p className="mt-1 flex flex-wrap gap-x-3 text-xs tabular-nums">
          {inbox?.oldestWaitingAt && waiting > 0 && (
            <span className="text-zinc-400">
              oldest{" "}
              <time dateTime={inbox.oldestWaitingAt} title={formatHqDateTime(inbox.oldestWaitingAt)}>
                {shortAge(inbox.oldestWaitingAt, now)}
              </time>
            </span>
          )}
          {syncNote}
        </p>
      </div>

      <div className="grid gap-px border-t border-zinc-800 bg-zinc-800 md:grid-cols-2">
        <Block title="Calls today" empty="No calls today.">
          {callsToday.map((c) => (
            <CallRow key={c.key} call={c} label={formatHqTime(c.at)} />
          ))}
        </Block>
        <Block title="Later this week" empty="Nothing else this week.">
          {later.map((c) => (
            <CallRow key={c.key} call={c} label={`${formatHqWeekday(c.at)} ${formatHqTime(c.at)}`} />
          ))}
        </Block>
        <Block title="Tasks due" empty="No tasks due." href="/dashboard/tasks">
          {tasksDue.map((t) => (
            <li key={t.id} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
              <span className={`truncate ${t.bucket === "overdue" ? "text-rose-200" : "text-zinc-100"}`}>{t.title}</span>
              <span className="shrink-0 text-xs">
                <TaskDue dueOn={t.dueOn} bucket={t.bucket} />
              </span>
            </li>
          ))}
        </Block>
        <Block title="Overdue setup fees" empty="No overdue setup fees." href="/dashboard/clients">
          {fees.map((f) => (
            <li key={f.clientId} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
              <span className="truncate text-zinc-100">{f.clientName}</span>
              <span className="shrink-0 text-right text-xs tabular-nums">
                <span className="text-zinc-200">{formatMoney(f.cents, f.currency)}</span>{" "}
                <span className="text-rose-300">
                  due <time dateTime={f.dueOn}>{formatHqDate(f.dueOn)}</time>
                </span>
              </span>
            </li>
          ))}
        </Block>
      </div>
    </section>
  );
}

function Block({ title, empty, href, children }: { title: string; empty: string; href?: string; children: React.ReactNode[] }) {
  return (
    <div className="bg-zinc-950 px-4 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">{title}</h3>
        {href && children.length > 0 && (
          <Link href={href} className="text-xs text-zinc-500 hover:text-white">
            Manage →
          </Link>
        )}
      </div>
      {children.length === 0 ? <p className="mt-2 text-sm text-zinc-600">{empty}</p> : <ul className="mt-1 divide-y divide-zinc-800/70">{children}</ul>}
    </div>
  );
}

function CallRow({ call, label }: { call: CallItem; label: string }) {
  return (
    <li className="flex items-baseline gap-3 py-1.5 text-sm">
      <time dateTime={call.at} title={formatHqDateTime(call.at)} className="w-20 shrink-0 tabular-nums text-zinc-300">
        {label}
      </time>
      <span className="min-w-0 truncate">
        <span className="text-zinc-100">{call.company || "Unknown company"}</span>
        {call.contactName && <span className="text-zinc-500"> · {call.contactName}</span>}
      </span>
    </li>
  );
}
