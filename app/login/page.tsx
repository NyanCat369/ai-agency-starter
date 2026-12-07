import type { Metadata } from "next";
import Image from "next/image";
import { LoginForm } from "./login-form";
import type { LoginState } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in · JKM Growth",
  robots: { index: false, follow: false },
};

const knownErrors = new Set(["config", "forbidden", "preview"]);

export default async function LoginPage(props: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const searchParams = await props.searchParams;
  const error = knownErrors.has(searchParams.error ?? "") ? searchParams.error : undefined;
  // "forbidden" (signed in but not allowlisted) is shown as a generic failure.
  const initialError: LoginState["error"] =
    error === "config" || error === "preview" ? error : error === "forbidden" ? "invalid" : undefined;

  return (
    <main className="grid min-h-screen place-items-center bg-obsidian px-4 py-16 text-zinc-100">
      <div className="w-full max-w-sm">
        <a href="/" className="mx-auto mb-8 block w-fit rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400">
          <Image src="/logo-jkm-growth.png" alt="JKM Growth" width={2030} height={384} priority className="h-8 w-auto" />
        </a>
        <div className="rounded-2xl border border-zinc-800/60 bg-zinc-900/50 p-6 backdrop-blur-xl sm:p-8">
          <h1 className="text-lg font-semibold text-zinc-50">Dashboard sign-in</h1>
          <p className="mt-1 text-sm text-zinc-400">For authorised JKM Growth team members only.</p>
          <div className="mt-6">
            <LoginForm next={searchParams.next} initialError={initialError} />
          </div>
        </div>
      </div>
    </main>
  );
}
