"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { signIn, type LoginState } from "./actions";

const inputClass =
  "mt-1.5 block w-full rounded-lg border-0 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 ring-1 ring-inset ring-zinc-800 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-teal-500";

const errorMessages: Record<NonNullable<LoginState["error"]>, string> = {
  invalid: "Incorrect email or password.",
  rate_limited: "Too many sign-in attempts. Please wait 15 minutes and try again.",
  config: "Dashboard sign-in is not configured yet. See the setup notes in .env.example.",
  server: "Sign-in is unavailable right now. Please try again shortly.",
  preview: "Dashboard sign-in is disabled on preview deployments.",
};

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded-lg bg-gradient-to-r from-cyan-500 via-teal-500 to-blue-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 disabled:cursor-wait disabled:opacity-60"
    >
      {pending ? "Signing in…" : "Sign in"}
    </button>
  );
}

export function LoginForm({ next, initialError }: { next?: string; initialError?: LoginState["error"] }) {
  const [state, formAction] = useActionState<LoginState, FormData>(signIn, { error: initialError });

  return (
    <form action={formAction} className="space-y-4">
      {next && <input type="hidden" name="next" value={next} />}
      <label className="block text-sm font-medium text-zinc-300">
        Email
        <input name="email" type="email" required autoComplete="username" className={inputClass} />
      </label>
      <label className="block text-sm font-medium text-zinc-300">
        Password
        <input name="password" type="password" required autoComplete="current-password" className={inputClass} />
      </label>
      {state.error && (
        <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-300 ring-1 ring-inset ring-rose-500/30">
          {errorMessages[state.error]}
        </p>
      )}
      <SubmitButton />
    </form>
  );
}
