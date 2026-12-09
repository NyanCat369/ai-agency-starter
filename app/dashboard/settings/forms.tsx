"use client";

import { useActionState, type FormEvent } from "react";
import type { AdminActionState } from "@/lib/admin-clients";
import type { HqActionState } from "@/lib/hq-actions";
import { rotateInternalSyncTokenAction, saveFxRatesAction } from "./actions";
import { TokenNotice } from "../token-notice";

const IDLE: AdminActionState = { status: "idle" };
const HQ_IDLE: HqActionState = { status: "idle" };

const input =
  "block w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-sm tabular-nums text-zinc-100 placeholder:text-zinc-600 focus:border-teal-500 focus:outline-none";
const button =
  "rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 disabled:cursor-wait disabled:opacity-60";

export function RotateInternalTokenForm({ hasToken }: { hasToken: boolean }) {
  const [state, action, pending] = useActionState(rotateInternalSyncTokenAction, IDLE);
  const token = state.status === "ok" ? state.token : undefined;
  const existing = hasToken || Boolean(token);

  const confirmFirst = (event: FormEvent<HTMLFormElement>) => {
    const message = existing
      ? "Rotate JKM's sync token? The current token stops working at once; update JKM_SYNC_TOKEN_JKM before the next sync."
      : "Create JKM's sync token? It is shown once.";
    if (!window.confirm(message)) event.preventDefault();
  };

  return (
    <div className="space-y-3">
      <form action={action} onSubmit={confirmFirst}>
        <button type="submit" disabled={pending} className={button}>
          {pending ? "Working…" : existing ? "Rotate sync token" : "Create sync token"}
        </button>
      </form>
      {state.status === "error" && (
        <p role="alert" className="text-sm text-rose-300">
          {state.message}
        </p>
      )}
      {token && <TokenNotice token={token} />}
    </div>
  );
}

/** EUR per 1 USD and per 1 GBP. EUR itself is fixed at 1 and isn't editable. */
export function FxRatesForm({ usd, gbp }: { usd: string; gbp: string }) {
  const [state, action, pending] = useActionState(saveFxRatesAction, HQ_IDLE);
  // After an error, show what was typed rather than the stored values.
  const typed = state.status === "error" ? state.values : undefined;

  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <label className="text-sm text-zinc-400">
        EUR per 1 USD
        <input name="usd" required inputMode="decimal" pattern="\d{1,6}(\.\d{1,6})?" defaultValue={typed?.usd ?? usd} placeholder="0.923456" className={`mt-1 ${input}`} />
      </label>
      <label className="text-sm text-zinc-400">
        EUR per 1 GBP
        <input name="gbp" required inputMode="decimal" pattern="\d{1,6}(\.\d{1,6})?" defaultValue={typed?.gbp ?? gbp} placeholder="1.170000" className={`mt-1 ${input}`} />
      </label>
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Saving…" : "Save rates"}
      </button>
      {state.status !== "idle" && (
        <p role={state.status === "error" ? "alert" : "status"} className={`text-sm sm:col-span-3 ${state.status === "error" ? "text-rose-300" : "text-teal-300"}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}
