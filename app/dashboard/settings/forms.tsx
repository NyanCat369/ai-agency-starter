"use client";

import { useActionState, type FormEvent } from "react";
import type { AdminActionState } from "@/lib/admin-clients";
import { rotateInternalSyncTokenAction } from "./actions";
import { TokenNotice } from "../token-notice";

const IDLE: AdminActionState = { status: "idle" };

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
