import type { Metadata } from "next";
import { getActiveClients } from "@/lib/admin-portal-data";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { signOut } from "@/app/login/actions";
import { ClientSwitcher } from "./client-switcher";
import { DashboardNav } from "./nav";

export const metadata: Metadata = {
  title: { template: "%s · JKM HQ", default: "JKM HQ" },
  robots: { index: false, follow: false },
};

// The JKM HQ shell. Every page under /dashboard also calls
// requireDashboardUser() itself: a layout is not a guard for its pages.
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireDashboardUser();
  const clients = await getActiveClients();

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6">
          <p className="text-sm font-semibold tracking-tight">JKM HQ</p>
          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
            <ClientSwitcher clients={clients} />
            <span className="hidden sm:inline">{user.email}</span>
            <form action={signOut}>
              <button
                type="submit"
                className="rounded-md border border-zinc-800 px-2.5 py-1.5 font-medium text-zinc-300 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
        <DashboardNav />
      </header>
      {children}
    </div>
  );
}
