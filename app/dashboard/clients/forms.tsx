"use client";

import { useActionState, useState, type FormEvent } from "react";
import type { AdminActionState } from "@/lib/admin-clients";
import {
  addMemberAction,
  createClientAction,
  removeMemberAction,
  rotateSyncTokenAction,
  setClientActiveAction,
} from "./actions";

const IDLE: AdminActionState = { status: "idle" };

const input =
  "block w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-teal-500 focus:outline-none";
const button =
  "rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 disabled:cursor-wait disabled:opacity-60";
const dangerButton =
  "rounded-md border border-rose-900/60 px-3 py-1.5 text-sm text-rose-300 transition-colors hover:border-rose-700 hover:text-rose-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:cursor-wait disabled:opacity-60";

/** Asks the browser's native confirm() first; cancelling stops the action. */
const confirmFirst = (message: string) => (event: FormEvent<HTMLFormElement>) => {
  if (!window.confirm(message)) event.preventDefault();
};

function Result({ state }: { state: AdminActionState }) {
  if (state.status === "idle" || (state.status === "ok" && state.token)) return null;
  return (
    <p role={state.status === "error" ? "alert" : "status"} className={`text-sm ${state.status === "error" ? "text-rose-300" : "text-teal-300"}`}>
      {state.message}
    </p>
  );
}

export function CreateClientForm() {
  const [state, action, pending] = useActionState(createClientAction, IDLE);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <label className="text-sm text-zinc-400">
        Name
        <input name="name" required maxLength={120} placeholder="Acme IT Ltd" className={`mt-1 ${input}`} />
      </label>
      <label className="text-sm text-zinc-400">
        Slug
        <input
          name="slug"
          required
          minLength={2}
          maxLength={40}
          pattern="[a-z0-9\-]{2,40}"
          title="2–40 lowercase letters, digits or hyphens"
          placeholder="acme-it"
          className={`mt-1 font-mono ${input}`}
        />
      </label>
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Creating…" : "Create client"}
      </button>
      <div className="sm:col-span-3">
        <Result state={state} />
      </div>
    </form>
  );
}

export function SetActiveForm({ clientId, clientName, active }: { clientId: string; clientName: string; active: boolean }) {
  const [state, action, pending] = useActionState(setClientActiveAction, IDLE);
  return (
    <form
      action={action}
      onSubmit={active ? confirmFirst(`Deactivate ${clientName}? Its members will lose portal access until you reactivate it.`) : undefined}
      className="space-y-2"
    >
      <input type="hidden" name="clientId" value={clientId} />
      <input type="hidden" name="active" value={active ? "false" : "true"} />
      <button type="submit" disabled={pending} className={active ? dangerButton : button}>
        {active ? "Deactivate client" : "Activate client"}
      </button>
      <Result state={state} />
    </form>
  );
}

export function AddMemberForm({ clientId }: { clientId: string }) {
  const [state, action, pending] = useActionState(addMemberAction, IDLE);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="clientId" value={clientId} />
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor={`add-member-${clientId}`}>
          Member email
        </label>
        <input id={`add-member-${clientId}`} name="email" type="email" required maxLength={320} placeholder="name@client.example" className={`min-w-0 flex-1 ${input}`} />
        <button type="submit" disabled={pending} className={button}>
          {pending ? "Adding…" : "Add member"}
        </button>
      </div>
      <Result state={state} />
    </form>
  );
}

export function RemoveMemberForm({ clientId, userId, email }: { clientId: string; userId: string; email: string }) {
  const [state, action, pending] = useActionState(removeMemberAction, IDLE);
  return (
    <form action={action} onSubmit={confirmFirst(`Remove ${email} from this client? They will lose access to its portal immediately.`)}>
      <input type="hidden" name="clientId" value={clientId} />
      <input type="hidden" name="userId" value={userId} />
      <button type="submit" disabled={pending} className="text-sm text-rose-300 hover:text-rose-200 disabled:opacity-60">
        Remove
      </button>
      <Result state={state} />
    </form>
  );
}

export function RotateTokenForm({ clientId, clientName, hasToken }: { clientId: string; clientName: string; hasToken: boolean }) {
  const [state, action, pending] = useActionState(rotateSyncTokenAction, IDLE);
  const [copied, setCopied] = useState(false);
  const token = state.status === "ok" ? state.token : undefined;

  return (
    <div className="space-y-3">
      <form
        action={action}
        onSubmit={
          hasToken || token
            ? confirmFirst(`Rotate the sync token for ${clientName}? The current token stops working at once; update the sync script before its next run.`)
            : undefined
        }
      >
        <input type="hidden" name="clientId" value={clientId} />
        <button type="submit" disabled={pending} className={button}>
          {hasToken || token ? "Rotate sync token" : "Create sync token"}
        </button>
      </form>
      <Result state={state} />
      {token && (
        <div role="status" className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
          <p className="font-medium text-amber-200">Copy this token now. It won&apos;t be shown again.</p>
          <p className="mt-1 text-amber-100/70">Only a hash is stored. If you lose it, rotate again.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="break-all rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100">{token}</code>
            <button
              type="button"
              className={button}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(token);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
