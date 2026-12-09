import type { Metadata } from "next";
import { getFxRates, getInternalSyncStatus } from "@/lib/hq-data";
import { formatHqDate, formatHqDateTime } from "@/lib/hq-format";
import { FX_STALE_DAYS, ratesFreshness } from "@/lib/hq-money";
import { relativeTime } from "@/lib/portal-data";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { FxRatesForm, RotateInternalTokenForm } from "./forms";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Settings",
};

export default async function SettingsPage() {
  // Server-side check in addition to the proxy: no data loads without it.
  await requireDashboardUser();
  const [status, fx] = await Promise.all([getInternalSyncStatus(), getFxRates()]);
  const now = new Date();
  const when = (iso: string | null, empty: string) =>
    iso ? (
      <time dateTime={iso} title={formatHqDateTime(iso)} className="tabular-nums">
        {relativeTime(iso, now)}
      </time>
    ) : (
      <span className="text-zinc-500">{empty}</span>
    );

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      <h1 className="text-lg font-semibold tracking-tight">Settings</h1>

      <section aria-labelledby="sync-token" className="rounded-md border border-zinc-800 p-4">
        <h2 id="sync-token" className="text-sm font-medium text-zinc-200">
          JKM sync token
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          Used by <code className="font-mono">scripts/sync_sellbird.py --client jkm</code> to send JKM&apos;s own Sellbird numbers. See docs/jkm-hq.md.
        </p>
        {status === null ? (
          <p role="alert" className="mt-3 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-amber-200">
            There is no internal JKM client yet. Run supabase/migrations/002_jkm_hq_internal_client.sql first.
          </p>
        ) : (
          <>
            <dl className="mt-3 grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
              <dt className="text-zinc-500">Token</dt>
              <dd className="text-zinc-200">{status.hasToken ? "Exists" : "None yet"}</dd>
              <dt className="text-zinc-500">Created</dt>
              <dd className="text-zinc-200">{when(status.tokenCreatedAt, "—")}</dd>
              <dt className="text-zinc-500">Last used</dt>
              <dd className="text-zinc-200">{when(status.lastUsedAt, "Never")}</dd>
            </dl>
            <div className="mt-4">
              <RotateInternalTokenForm hasToken={status.hasToken} />
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="fx" className="rounded-md border border-zinc-800 p-4">
        <h2 id="fx" className="text-sm font-medium text-zinc-200">
          Exchange rates
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          Used to show MRR and expected income in EUR. EUR is fixed at 1. Update them by hand about once a month.
        </p>
        <ul className="mt-3 space-y-1 text-sm">
          {fx.editable.map((r) => {
            const freshness = ratesFreshness(r.updatedAt, now);
            return (
              <li key={r.currency} className={freshness === "fresh" ? "text-zinc-400" : "text-amber-300"}>
                <span className="tabular-nums">{r.currency}</span>:{" "}
                {r.updatedAt ? (
                  <>
                    updated <time dateTime={r.updatedAt}>{formatHqDate(r.updatedAt)}</time>
                    {freshness === "stale" && <>, more than {FX_STALE_DAYS} days ago</>}
                  </>
                ) : (
                  "not set yet"
                )}
              </li>
            );
          })}
        </ul>
        <div className="mt-4">
          <FxRatesForm usd={fx.editable[0].eurPerUnit} gbp={fx.editable[1].eurPerUnit} />
        </div>
      </section>
    </main>
  );
}
