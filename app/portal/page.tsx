import type { Metadata } from "next";
import Image from "next/image";
import { requirePortalUser } from "@/lib/portal-auth";
import { signOutPortal } from "./actions";

// Per-user data: render on every request, never from a cache.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Client portal · JKM Growth",
  robots: { index: false, follow: false },
};

export default async function PortalPage() {
  const user = await requirePortalUser();

  return (
    <main className="min-h-screen bg-obsidian px-4 py-10 text-zinc-100 sm:px-6">
      <div className="mx-auto max-w-3xl">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <Image src="/logo-jkm-growth.png" alt="JKM Growth" width={2030} height={384} priority className="h-7 w-auto" />
          <form action={signOutPortal}>
            <button
              type="submit"
              className="rounded-lg px-3 py-1.5 text-sm text-zinc-400 ring-1 ring-inset ring-zinc-800 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              Sign out
            </button>
          </form>
        </header>
        <div className="mt-10 rounded-2xl border border-zinc-800/60 bg-zinc-900/50 p-6 sm:p-8">
          <h1 className="text-lg font-semibold text-zinc-50">Client portal</h1>
          <p className="mt-2 text-sm text-zinc-400">
            Signed in as {user.email} — {user.clientName}
          </p>
          <p className="mt-6 text-sm text-zinc-500">Your campaign results will appear here.</p>
        </div>
      </div>
    </main>
  );
}
