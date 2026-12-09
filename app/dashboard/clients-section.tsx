import Link from "next/link";
import type { BillingRow } from "@/lib/hq-data";
import { formatHqDate } from "@/lib/hq-format";
import { daysBetween, formatMoney, toCents, type AccountStatus } from "@/lib/hq-money";

const STATUS_LABELS: Record<AccountStatus, string> = {
  onboarding: "Onboarding",
  active: "Active",
  paused: "Paused",
  notice: "On notice",
  ended: "Ended",
};

const STATUS_STYLES: Record<AccountStatus, string> = {
  onboarding: "text-sky-300",
  active: "text-zinc-200",
  paused: "text-zinc-500",
  notice: "text-amber-300",
  ended: "text-zinc-500",
};

/** A minimum term ending within this many days is flagged. */
const TERM_WARNING_DAYS = 30;

// Paying clients. One primary number: active clients (active or on notice).
export function ClientsSection({ rows, today }: { rows: BillingRow[]; today: string }) {
  const billed = rows.filter((r): r is BillingRow & { account: NonNullable<BillingRow["account"]> } => r.account !== null && r.account.status !== "ended");
  const active = billed.filter((r) => r.account.status === "active" || r.account.status === "notice");
  const onNotice = active.filter((r) => r.account.status === "notice").length;

  return (
    <section aria-labelledby="clients" className="rounded-md border border-zinc-800 md:col-span-2">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-zinc-800 px-4 py-3">
        <div>
          <h2 id="clients" className="text-sm font-medium text-zinc-200">
            Clients
          </h2>
          <p className="text-xs text-zinc-500">Billing details are edited on Clients.</p>
        </div>
        <Link href="/dashboard/clients" className="text-sm text-zinc-400 hover:text-white">
          Manage →
        </Link>
      </div>
      <div className="p-4">
        <p className="text-sm text-zinc-400">Active clients</p>
        <p className="mt-1 text-5xl font-semibold tracking-tight text-zinc-50 tabular-nums">{active.length}</p>
        {onNotice > 0 && (
          <p className="mt-1 text-xs text-amber-300">
            <span className="tabular-nums">{onNotice}</span> on notice
          </p>
        )}
      </div>
      {billed.length === 0 ? (
        <p className="border-t border-zinc-800 px-4 py-6 text-sm text-zinc-500">No billing details yet. Add them per client on Clients.</p>
      ) : (
        <div className="overflow-x-auto border-t border-zinc-800">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-xs text-zinc-500">
              <tr>
                <th className="px-4 py-2 font-medium">Client</th>
                <th className="px-4 py-2 font-medium">Plan</th>
                <th className="px-4 py-2 text-right font-medium">Monthly fee</th>
                <th className="px-4 py-2 font-medium">Start</th>
                <th className="px-4 py-2 font-medium">Min. term ends</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium">
                  <span className="sr-only">Portal</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800 border-t border-zinc-800">
              {billed.map(({ client, account }) => {
                const fee = toCents(account.monthlyFee);
                const termDays = account.minTermEnd ? daysBetween(today, account.minTermEnd) : null;
                const termSoon = termDays !== null && termDays >= 0 && termDays <= TERM_WARNING_DAYS;
                return (
                  <tr key={client.id}>
                    <td className="px-4 py-2 text-zinc-100">{client.name}</td>
                    <td className="px-4 py-2 text-zinc-400">{account.plan || "—"}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-zinc-200">{fee === null ? "—" : formatMoney(fee, account.currency)}</td>
                    <td className="px-4 py-2 tabular-nums text-zinc-400">{account.startDate ? formatHqDate(account.startDate) : "—"}</td>
                    <td className={`px-4 py-2 tabular-nums ${termSoon ? "text-amber-300" : "text-zinc-400"}`}>
                      {account.minTermEnd ? formatHqDate(account.minTermEnd) : "—"}
                      {termSoon && <span className="sr-only"> (within {TERM_WARNING_DAYS} days)</span>}
                    </td>
                    <td className={`px-4 py-2 ${STATUS_STYLES[account.status]}`}>{STATUS_LABELS[account.status]}</td>
                    <td className="px-4 py-2 text-right">
                      {client.active ? (
                        <Link href={`/dashboard/clients/${client.slug}`} className="text-zinc-400 hover:text-white">
                          Portal →
                        </Link>
                      ) : (
                        <span className="text-xs text-zinc-600">Portal off</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
