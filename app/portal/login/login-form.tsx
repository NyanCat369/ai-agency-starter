"use client";

import { useActionState, useEffect } from "react";
import { useFormStatus } from "react-dom";
import { clearStaleSession, requestMagicLink } from "./actions";
import type { PortalLinkState } from "@/lib/portal-login";

const inputClass =
  "mt-1.5 block w-full rounded-lg border-0 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 ring-1 ring-inset ring-zinc-800 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-teal-500";

export type PortalLoginNotice = "no_access" | "preview" | "config" | "link_expired";

const notices: Record<PortalLoginNotice, string> = {
  no_access: "This account doesn't have access to a client portal. If you think it should, contact JKM Growth.",
  preview: "Portal sign-in is disabled on preview deployments.",
  config: "Portal sign-in isn't available right now. Please try again later.",
  link_expired: "That sign-in link has expired or was already used. Enter your email to get a new one.",
};

const errorMessages: Record<"invalid_email" | "rate_limited" | "preview" | "config", string> = {
  invalid_email: "Please enter a valid email address.",
  rate_limited: "Too many sign-in requests. Please wait a while and try again.",
  preview: notices.preview,
  config: notices.config,
};

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded-lg bg-gradient-to-r from-cyan-500 via-teal-500 to-blue-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 disabled:cursor-wait disabled:opacity-60"
    >
      {pending ? "Sending…" : "Email me a sign-in link"}
    </button>
  );
}

export function PortalLoginForm({ notice }: { notice?: PortalLoginNotice }) {
  const [state, formAction] = useActionState<PortalLinkState, FormData>(requestMagicLink, { status: "idle" });

  // The session behind no_access was revoked on the server; remove its cookie.
  useEffect(() => {
    if (notice === "no_access") void clearStaleSession();
  }, [notice]);

  if (state.status === "sent") {
    return (
      <p role="status" className="rounded-lg bg-teal-500/10 px-3 py-3 text-sm text-teal-200 ring-1 ring-inset ring-teal-500/30">
        {state.message}
      </p>
    );
  }

  const message = state.status === "error" ? errorMessages[state.error] : notice ? notices[notice] : undefined;

  return (
    <form action={formAction} className="space-y-4">
      <label className="block text-sm font-medium text-zinc-300">
        Work email
        <input name="email" type="email" required maxLength={320} autoComplete="email" className={inputClass} />
      </label>
      {message && (
        <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-300 ring-1 ring-inset ring-rose-500/30">
          {message}
        </p>
      )}
      <SubmitButton />
    </form>
  );
}
