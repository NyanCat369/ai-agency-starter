import type { Metadata } from "next";
import { getPipeline, UNLINKED_MEETING_DAYS, type LinkOption } from "@/lib/hq-data";
import { formatHqDate, formatHqDateTime } from "@/lib/hq-format";
import { formatMoney, toCents } from "@/lib/hq-money";
import { CLOSED_DAYS, groupPipeline, STAGE_LABELS, suggestCallHeld, type Prospect } from "@/lib/hq-pipeline";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { AddFromMeeting, DeleteProspect, MarkCallHeld, ProspectForm, StageChange } from "./forms";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pipeline",
};

export default async function PipelinePage() {
  // Server-side check in addition to the proxy; every action checks again.
  await requireDashboardUser();
  const { today, prospects, unlinked, clients } = await getPipeline();
  const groups = groupPipeline(prospects);
  const clientName = new Map(clients.map((c) => [c.id, c.name]));

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">Pipeline</h1>
        <p className="text-xs text-zinc-500">Prospects who replied or booked. Dates day.month.year, call times 24-hour in Ljubljana time.</p>
      </div>

      <details className="rounded-md border border-zinc-800">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-zinc-200 hover:bg-zinc-900/60">New prospect</summary>
        <div className="border-t border-zinc-800 p-4">
          <ProspectForm clients={clients} />
        </div>
      </details>

      {unlinked.length > 0 && (
        <section aria-labelledby="unlinked" className="rounded-md border border-zinc-800">
          <div className="border-b border-zinc-800 px-4 py-3">
            <h2 id="unlinked" className="text-sm font-medium text-zinc-200">
              Synced JKM calls not in pipeline <span className="tabular-nums text-zinc-500">{unlinked.length}</span>
            </h2>
            <p className="text-xs text-zinc-500">From JKM&apos;s own Sellbird: the last {UNLINKED_MEETING_DAYS} days and everything upcoming.</p>
          </div>
          <ul className="divide-y divide-zinc-800">
            {unlinked.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="text-zinc-100">{m.company || "Unknown company"}</p>
                  <p className="text-xs text-zinc-500">
                    {m.contactName && <>{m.contactName} · </>}
                    {m.meetingAt ? (
                      <time dateTime={m.meetingAt} className="tabular-nums">
                        {formatHqDateTime(m.meetingAt)}
                      </time>
                    ) : (
                      "Date to be confirmed"
                    )}{" "}
                    · {m.status.replace("_", " ")}
                  </p>
                </div>
                <AddFromMeeting meetingId={m.id} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {groups.open.map(({ stage, prospects: rows }) => (
        <section key={stage} aria-labelledby={`stage-${stage}`} className="rounded-md border border-zinc-800">
          <h2 id={`stage-${stage}`} className="border-b border-zinc-800 px-4 py-3 text-sm font-medium text-zinc-200">
            {STAGE_LABELS[stage]} <span className="tabular-nums text-zinc-500">{rows.length}</span>
          </h2>
          {rows.length === 0 ? (
            <p className="px-4 py-4 text-sm text-zinc-600">None.</p>
          ) : (
            <ul className="divide-y divide-zinc-800">
              {rows.map((p) => (
                <ProspectRow key={p.id} prospect={p} today={today} clients={clients} />
              ))}
            </ul>
          )}
        </section>
      ))}

      {(["won", "lost"] as const).map((stage) => {
        const rows = stage === "won" ? groups.won : groups.lost;
        return (
          <details key={stage} className="rounded-md border border-zinc-800">
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-zinc-400 hover:bg-zinc-900/60">
              {STAGE_LABELS[stage]} in the last {CLOSED_DAYS} days <span className="tabular-nums text-zinc-500">{rows.length}</span>
            </summary>
            {rows.length === 0 ? (
              <p className="border-t border-zinc-800 px-4 py-4 text-sm text-zinc-600">None.</p>
            ) : (
              <ul className="divide-y divide-zinc-800 border-t border-zinc-800">
                {rows.map((p) => (
                  <ProspectRow key={p.id} prospect={p} today={today} clients={clients} closedNote={stage === "won" ? (p.clientId ? `Client: ${clientName.get(p.clientId) ?? "(removed)"}` : "Not linked to a client") : p.lostReason} />
                ))}
              </ul>
            )}
          </details>
        );
      })}
    </main>
  );
}

function ProspectRow({ prospect: p, today, clients, closedNote }: { prospect: Prospect; today: string; clients: LinkOption[]; closedNote?: string }) {
  const monthly = toCents(p.monthlyValue);
  const setup = toCents(p.setupValue);
  const overdue = p.nextActionOn !== null && p.nextActionOn < today;

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="grid gap-x-4 gap-y-1 text-sm md:grid-cols-[1.6fr_1.2fr_1.6fr_1fr]">
        <div className="min-w-0">
          <p className="truncate text-zinc-100">{p.company}</p>
          <p className="truncate text-xs text-zinc-500">{[p.contactName, p.email].filter(Boolean).join(" · ") || "No contact yet"}</p>
          {closedNote && <p className="truncate text-xs text-zinc-400">{closedNote}</p>}
        </div>
        <div className="text-xs text-zinc-400">
          {p.callAt ? (
            <>
              Call{" "}
              <time dateTime={p.callAt} className="tabular-nums">
                {formatHqDateTime(p.callAt)}
              </time>
            </>
          ) : (
            <span className="text-zinc-600">No call set</span>
          )}
        </div>
        <div className="min-w-0 text-xs">
          {p.nextAction || p.nextActionOn ? (
            <>
              <p className="truncate text-zinc-300">{p.nextAction || "Next action"}</p>
              {p.nextActionOn && (
                <time dateTime={p.nextActionOn} className={`tabular-nums ${overdue ? "text-rose-300" : "text-zinc-500"}`}>
                  {formatHqDate(p.nextActionOn)}
                  {overdue && <span className="sr-only"> (overdue)</span>}
                </time>
              )}
            </>
          ) : (
            <span className="text-zinc-600">No next action</span>
          )}
        </div>
        <div className="text-right text-xs tabular-nums md:text-sm">
          {monthly !== null ? (
            <p className="text-zinc-200">
              {formatMoney(monthly, p.currency)}
              <span className="text-zinc-500"> /mo</span>
            </p>
          ) : (
            <p className="text-zinc-600">No value</p>
          )}
          {setup !== null && setup > 0 && <p className="text-xs text-zinc-500">+ {formatMoney(setup, p.currency)} setup</p>}
        </div>
      </div>
      {suggestCallHeld(p) && <MarkCallHeld id={p.id} />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <StageChange prospect={p} clients={clients} />
        <DeleteProspect id={p.id} company={p.company} />
      </div>
      <details>
        <summary className="cursor-pointer list-none text-sm text-zinc-400 hover:text-white">Edit</summary>
        <div className="mt-3">
          <ProspectForm prospect={p} clients={clients} />
        </div>
      </details>
    </li>
  );
}
