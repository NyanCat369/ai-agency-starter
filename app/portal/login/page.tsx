import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { PortalLoginForm, type PortalLoginNotice } from "./login-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Client portal sign-in · JKM Growth",
  robots: { index: false, follow: false },
};

const knownNotices = new Set<PortalLoginNotice>(["no_access", "preview", "config", "link_expired"]);

export default async function PortalLoginPage(props: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await props.searchParams;
  const notice = knownNotices.has(error as PortalLoginNotice) ? (error as PortalLoginNotice) : undefined;

  return (
    <main className="grid min-h-screen place-items-center bg-obsidian px-4 py-16 text-zinc-100">
      <div className="w-full max-w-sm">
        <Link href="/" className="mx-auto mb-8 block w-fit rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400">
          <Image src="/logo-jkm-growth.png" alt="JKM Growth" width={2030} height={384} priority className="h-8 w-auto" />
        </Link>
        <div className="rounded-2xl border border-zinc-800/60 bg-zinc-900/50 p-6 backdrop-blur-xl sm:p-8">
          <h1 className="text-lg font-semibold text-zinc-50">Client portal sign-in</h1>
          <p className="mt-1 text-sm text-zinc-400">We&apos;ll email you a one-time sign-in link.</p>
          <div className="mt-6">
            <PortalLoginForm notice={notice} />
          </div>
        </div>
      </div>
    </main>
  );
}
