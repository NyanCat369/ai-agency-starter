import type { Metadata } from "next";
import Link from "next/link";
import { getClientsForAdmin } from "@/lib/admin-portal-data";
import { getBillingOverview } from "@/lib/hq-data";
import { formatHqDateTime } from "@/lib/hq-format";
import { formatMoney, toCents } from "@/lib/hq-money";
import { relativeTime } from "@/lib/portal-data";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { AddMemberForm, BillingForm, CreateClientForm, RemoveMemberForm, RotateTokenForm, SetActiveForm } from "./forms";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Clients",
};

export default async function ClientsPage() {
  // Server-side check in addition to the proxy; every action checks again.
  await requireDashboardUser();
  const [clients, billing] = await Promise.all([getClientsForAdmin(), getBillingOverview()]);
  const accountOf = new Map(billing.map((b) => [b.client.id, b.account]));
  const now = new Date();

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">Clients</h1>
        <p className="text-xs text-zinc-500">Portal access, members, sync tokens and billing</p>
      </div>
      <section className="rounded-md border border-zinc-800 p-4">
        <h2 className="text-sm font-medium text-zinc-200">New client</h2>
        <div className="mt-3">
          <CreateClientForm />
        </div>
      </section>

      <section className="rounded-md border border-zinc-800">
        <div className="hidden grid-cols-[2fr_1.2fr_1.3fr_1fr_0.8fr_1.2fr] gap-4 border-b border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-500 md:grid">
          <span>Name</span>
          <span>Slug</span>
          <span className="text-right">Monthly fee</span>
          <span>Status</span>
          <span className="text-right">Members</span>
          <span>Last synced</span>
        </div>
        {clients.length === 0 ? (
          <p className="px-4 py-8 text-sm text-zinc-500">No clients yet. Create one above.</p>
        ) : (
          <ul>
            {clients.map((c) => {
              const account = accountOf.get(c.id) ?? null;
              const fee = account ? toCents(account.monthlyFee) : null;
              return (
                <li key={c.id} className="border-t border-zinc-800 first:border-t-0">
                  <details className="group">
                    <summary className="grid cursor-pointer list-none grid-cols-2 gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-zinc-900/60 md:grid-cols-[2fr_1.2fr_1.3fr_1fr_0.8fr_1.2fr]">
                      <span className="font-medium text-zinc-100">{c.name}</span>
                      <span className="font-mono text-zinc-400">{c.slug}</span>
                      <span className="tabular-nums text-zinc-300 md:text-right">
                        {account && fee !== null ? (
                          <>
                            {formatMoney(fee, account.currency)}
                            <span className="text-zinc-500"> /mo</span>
                          </>
                        ) : (
                          <span className="text-zinc-500">No billing</span>
                        )}
                      </span>
                      <span className={c.active ? "text-zinc-300" : "text-zinc-500"}>{c.active ? "Active" : "Inactive"}</span>
                      <span className="tabular-nums text-zinc-300 md:text-right">
                        {c.members.length} <span className="text-zinc-500 md:hidden">members</span>
                      </span>
                      <span className="text-zinc-400">
                        {c.lastSyncedAt ? (
                          <time dateTime={c.lastSyncedAt} title={formatHqDateTime(c.lastSyncedAt)}>
                            {relativeTime(c.lastSyncedAt, now)}
                          </time>
                        ) : (
                          "Never"
                        )}
                      </span>
                    </summary>
  
                    <div className="grid gap-6 border-t border-zinc-800/70 bg-zinc-900/30 px-4 py-4 md:grid-cols-2">
                      <div>
                        <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Members</h3>
                        {c.members.length === 0 ? (
                          <p className="mt-2 text-sm text-zinc-500">No members yet.</p>
                        ) : (
                          <ul className="mt-2 divide-y divide-zinc-800/70">
                            {c.members.map((m) => (
                              <li key={m.userId} className="flex items-start justify-between gap-3 py-2 text-sm">
                                <span className="break-all text-zinc-200">{m.email}</span>
                                <RemoveMemberForm clientId={c.id} userId={m.userId} email={m.email} />
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="mt-3">
                          <AddMemberForm clientId={c.id} />
                        </div>
                      </div>
                      <div className="space-y-5">
                        <div>
                          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Sync token</h3>
                          <p className="mt-2 text-sm text-zinc-400">{c.hasSyncToken ? "A token is set. Only its hash is stored." : "No token yet."}</p>
                          <div className="mt-2">
                            <RotateTokenForm clientId={c.id} clientName={c.name} hasToken={c.hasSyncToken} />
                          </div>
                        </div>
                        <div>
                          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Portal access</h3>
                          <div className="mt-2 flex flex-wrap items-center gap-3">
                            <SetActiveForm clientId={c.id} clientName={c.name} active={c.active} />
                            {c.active && (
                              <Link href={`/dashboard/clients/${c.slug}`} className="text-sm text-zinc-400 hover:text-white">
                                View as client →
                              </Link>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="border-t border-zinc-800/70 pt-4 md:col-span-2">
                        <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Billing</h3>
                        <div className="mt-2">
                          <BillingForm clientId={c.id} account={account} />
                        </div>
                      </div>
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
