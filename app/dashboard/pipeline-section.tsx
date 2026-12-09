import Link from "next/link";
import type { FxRates } from "@/lib/hq-data";
import { formatHqDate } from "@/lib/hq-format";
import { formatEurApprox } from "@/lib/hq-money";
import { nextActions, openPipelineEur, STAGE_LABELS, STAGES, stageCounts, type Prospect } from "@/lib/hq-pipeline";

// The sales pipeline. One primary number: open pipeline value per month in EUR.
export function PipelineSection({ prospects, fx, today }: { prospects: Prospect[]; fx: FxRates; today: string }) {
  const value = openPipelineEur(prospects, fx.rates);
  const counts = stageCounts(prospects);
  const next = nextActions(prospects, today, 5);

  return (
    <section aria-labelledby="pipeline" className="rounded-md border border-zinc-800 md:col-span-2">
      <div className="flex items-end justify-between gap-3 border-b border-zinc-800 px-4 py-3">
        <h2 id="pipeline" className="text-sm font-medium text-zinc-200">
          Pipeline
        </h2>
        <Link href="/dashboard/pipeline" className="text-sm text-zinc-400 hover:text-white">
          Manage →
        </Link>
      </div>
      <div className="p-4">
        <p className="text-sm text-zinc-400">Open pipeline per month</p>
        {value.eurCents === null ? (
          <p className="mt-1 text-5xl font-semibold tracking-tight text-amber-300" title={`Missing: ${value.missing.join(", ")}`}>
            rate missing
          </p>
        ) : (
          <p className="mt-1 text-5xl font-semibold tracking-tight text-zinc-50 tabular-nums">{formatEurApprox(value)}</p>
        )}
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
          {STAGES.map((s) => (
            <span key={s}>
              {STAGE_LABELS[s]} <span className="tabular-nums text-zinc-300">{counts[s]}</span>
            </span>
          ))}
        </p>
      </div>
      {next.length === 0 ? (
        <p className="border-t border-zinc-800 px-4 py-4 text-sm text-zinc-500">No next actions with a date.</p>
      ) : (
        <ul className="divide-y divide-zinc-800 border-t border-zinc-800">
          {next.map((p) => (
            <li key={p.id} className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm">
              <div className="min-w-0">
                <p className="truncate text-zinc-100">{p.nextAction || "Next action"}</p>
                <p className="truncate text-xs text-zinc-500">
                  {p.company} · {STAGE_LABELS[p.stage]}
                </p>
              </div>
              <time dateTime={p.nextActionOn as string} className={`shrink-0 text-xs tabular-nums ${p.overdue ? "text-rose-300" : "text-zinc-400"}`}>
                {formatHqDate(p.nextActionOn as string)}
                {p.overdue && <span className="sr-only"> (overdue)</span>}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
