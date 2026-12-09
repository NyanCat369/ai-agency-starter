import Link from "next/link";
import type { BillingRow, FxRates } from "@/lib/hq-data";
import { formatHqDate } from "@/lib/hq-format";
import {
  expectedNextMonth,
  formatEurApprox,
  FX_STALE_DAYS,
  mrrEur,
  ratesFreshness,
  setupFeesThisMonth,
  sumEur,
  type BillingAccount,
  type EurTotal,
} from "@/lib/hq-money";

// MRR and expected income in EUR, converted with the hand-set rates.
// One primary number: MRR. A missing rate shows "rate missing", never 0.
export function MoneySection({ rows, fx, now }: { rows: BillingRow[]; fx: FxRates; now: Date }) {
  const accounts: BillingAccount[] = rows.flatMap((r) => (r.account ? [r.account] : []));
  const mrr = mrrEur(accounts, fx.rates);
  const setup = setupFeesThisMonth(accounts, now);
  const paid = sumEur(setup.paid, fx.rates);
  const due = sumEur(setup.due, fx.rates);
  const next = expectedNextMonth(accounts, fx.rates, now);
  const freshness = ratesFreshness(fx.oldestUpdate, now);

  return (
    <section aria-labelledby="money" className="rounded-md border border-zinc-800 md:col-span-2">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-zinc-800 px-4 py-3">
        <div>
          <h2 id="money" className="text-sm font-medium text-zinc-200">
            Money
          </h2>
          <p className="text-xs text-zinc-500">Signed clients only, converted to EUR with the rates in Settings.</p>
        </div>
        <Link href="/dashboard/settings" className="text-sm text-zinc-400 hover:text-white">
          Rates →
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-px bg-zinc-800 lg:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="col-span-2 bg-zinc-950 p-4 lg:col-span-1">
          <p className="text-sm text-zinc-400">MRR</p>
          <Amount total={mrr} className="mt-2 text-5xl font-semibold tracking-tight text-zinc-50" />
        </div>
        <Figure label="Setup fees paid this month" total={paid} />
        <Figure label="Setup fees due this month" total={due} />
        <Figure label="Expected next month" total={next.total} note={next.total.eurCents === null ? undefined : `Monthly ${formatEurApprox(next.monthly)} · setup ${formatEurApprox(next.setup)}`} />
      </div>
      <p className={`border-t border-zinc-800 px-4 py-2 text-xs ${freshness === "fresh" ? "text-zinc-500" : "text-amber-300"}`}>
        {fx.oldestUpdate ? (
          <>
            Rates updated <time dateTime={fx.oldestUpdate}>{formatHqDate(fx.oldestUpdate)}</time>
            {freshness === "stale" && <>, more than {FX_STALE_DAYS} days ago. Update them in Settings.</>}
          </>
        ) : (
          <>USD or GBP rate not set yet. Set them in Settings.</>
        )}
      </p>
    </section>
  );
}

function Amount({ total, className }: { total: EurTotal; className: string }) {
  if (total.eurCents === null) {
    return (
      <p className={`${className} text-amber-300`} title={`Missing: ${total.missing.join(", ")}`}>
        rate missing
      </p>
    );
  }
  return <p className={`${className} tabular-nums`}>{formatEurApprox(total)}</p>;
}

function Figure({ label, total, note }: { label: string; total: EurTotal; note?: string }) {
  return (
    <div className="bg-zinc-950 p-4">
      <p className="text-sm text-zinc-400">{label}</p>
      <Amount total={total} className="mt-2 text-2xl font-semibold text-zinc-100" />
      {total.eurCents === null ? (
        <p className="mt-1 text-xs text-amber-300">No rate for {total.missing.join(", ")}</p>
      ) : (
        note && <p className="mt-1 text-xs text-zinc-500 tabular-nums">{note}</p>
      )}
    </div>
  );
}
