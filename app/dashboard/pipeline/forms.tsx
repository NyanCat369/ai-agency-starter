"use client";

import Link from "next/link";
import { useActionState, useState, type FormEvent } from "react";
import type { HqActionState } from "@/lib/hq-actions";
import type { LinkOption } from "@/lib/hq-data";
import { CURRENCIES } from "@/lib/hq-money";
import { SOURCES, STAGE_LABELS, STAGES, type Prospect, type Stage } from "@/lib/hq-pipeline";
import { addProspectFromMeetingAction, deleteProspectAction, saveProspectAction, setProspectStageAction } from "./actions";
import { DateInput, TimeInput } from "../date-input";

const IDLE: HqActionState = { status: "idle" };

const input =
  "block w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-teal-500 focus:outline-none";
const button =
  "rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 disabled:cursor-wait disabled:opacity-60";

const SOURCE_LABELS: Record<(typeof SOURCES)[number], string> = { outreach: "Outreach", referral: "Referral", inbound: "Inbound", other: "Other" };

function Message({ state, showOk = false }: { state: HqActionState; showOk?: boolean }) {
  if (state.status === "idle" || (state.status === "ok" && !showOk)) return null;
  return (
    <p role={state.status === "error" ? "alert" : "status"} className={`text-sm ${state.status === "error" ? "text-rose-300" : "text-teal-300"}`}>
      {state.message}
    </p>
  );
}

/** "Which client did it become?" with a pointer to create one first. */
function WonClientPicker({ clients, defaultValue }: { clients: LinkOption[]; defaultValue: string }) {
  return (
    <label className="text-sm text-zinc-400">
      Became client (optional)
      <select name="clientId" defaultValue={defaultValue} className={`mt-1 ${input}`}>
        <option value="">— not linked —</option>
        {clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-xs text-zinc-500">
        Not a client yet?{" "}
        <Link href="/dashboard/clients" className="text-zinc-300 underline-offset-2 hover:underline">
          Create it on Clients
        </Link>
        , then link it here.
      </span>
    </label>
  );
}

/** Add (no prospect) or edit a prospect. Calls are entered in Ljubljana time, 24-hour. */
export function ProspectForm({ prospect, clients }: { prospect?: Prospect; clients: LinkOption[] }) {
  const [state, action, pending] = useActionState(saveProspectAction, IDLE);
  const typed = state.status === "error" ? state.values : undefined;
  const value = (key: string, stored: string | null | undefined) => typed?.[key] ?? stored ?? "";
  const [stage, setStage] = useState<Stage>((typed?.stage as Stage | undefined) ?? prospect?.stage ?? "replied");

  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {prospect && <input type="hidden" name="id" value={prospect.id} />}
      <label className="text-sm text-zinc-400 sm:col-span-2">
        Company
        <input name="company" required maxLength={200} defaultValue={value("company", prospect?.company)} className={`mt-1 ${input}`} />
      </label>
      <label className="text-sm text-zinc-400">
        Contact name
        <input name="contactName" maxLength={200} defaultValue={value("contactName", prospect?.contactName)} className={`mt-1 ${input}`} />
      </label>
      <label className="text-sm text-zinc-400">
        Email
        <input name="email" type="email" maxLength={320} defaultValue={value("email", prospect?.email)} className={`mt-1 ${input}`} />
      </label>
      <label className="text-sm text-zinc-400">
        Source
        <select name="source" defaultValue={value("source", prospect?.source ?? "outreach")} className={`mt-1 ${input}`}>
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {SOURCE_LABELS[s]}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm text-zinc-400">
        Stage
        <select name="stage" value={stage} onChange={(e) => setStage(e.currentTarget.value as Stage)} className={`mt-1 ${input}`}>
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {STAGE_LABELS[s]}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm text-zinc-400">
        Call date
        <DateInput name="callDate" typed={typed?.callDate} stored={prospect?.callAt} className={`mt-1 ${input}`} />
      </label>
      <label className="text-sm text-zinc-400">
        Call time (24h, Ljubljana)
        <TimeInput name="callTime" typed={typed?.callTime} stored={prospect?.callAt} className={`mt-1 ${input}`} />
      </label>
      <label className="text-sm text-zinc-400 sm:col-span-2 lg:col-span-3">
        Next action
        <input name="nextAction" maxLength={500} defaultValue={value("nextAction", prospect?.nextAction)} placeholder="Send proposal" className={`mt-1 ${input}`} />
      </label>
      <label className="text-sm text-zinc-400">
        Next action date
        <DateInput name="nextActionOn" typed={typed?.nextActionOn} stored={prospect?.nextActionOn} className={`mt-1 ${input}`} />
      </label>
      <label className="text-sm text-zinc-400">
        Monthly value
        <input
          name="monthlyValue"
          inputMode="decimal"
          pattern="[0-9]{1,8}([.][0-9]{1,2})?"
          defaultValue={value("monthlyValue", prospect?.monthlyValue)}
          placeholder="1500"
          className={`mt-1 font-mono tabular-nums ${input}`}
        />
      </label>
      <label className="text-sm text-zinc-400">
        Setup value
        <input
          name="setupValue"
          inputMode="decimal"
          pattern="[0-9]{1,8}([.][0-9]{1,2})?"
          defaultValue={value("setupValue", prospect?.setupValue)}
          placeholder="500"
          className={`mt-1 font-mono tabular-nums ${input}`}
        />
      </label>
      <label className="text-sm text-zinc-400">
        Currency
        <select name="currency" defaultValue={value("currency", prospect?.currency ?? "USD")} className={`mt-1 ${input}`}>
          {CURRENCIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      {stage === "won" ? (
        <WonClientPicker clients={clients} defaultValue={value("clientId", prospect?.clientId)} />
      ) : (
        <input type="hidden" name="clientId" value="" />
      )}
      {stage === "lost" ? (
        <label className="text-sm text-zinc-400 sm:col-span-2">
          Lost reason
          <input name="lostReason" required maxLength={500} defaultValue={value("lostReason", prospect?.lostReason)} className={`mt-1 ${input}`} />
        </label>
      ) : (
        <input type="hidden" name="lostReason" value="" />
      )}
      <label className="text-sm text-zinc-400 sm:col-span-2 lg:col-span-4">
        Notes
        <textarea name="notes" rows={2} maxLength={4000} defaultValue={value("notes", prospect?.notes)} className={`mt-1 ${input}`} />
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
        <button type="submit" disabled={pending} className={button}>
          {pending ? "Saving…" : prospect ? "Save prospect" : "Add prospect"}
        </button>
        <Message state={state} showOk />
      </div>
    </form>
  );
}

/** The quick stage change on each row. Won asks for the client; lost asks for a reason. */
export function StageChange({ prospect, clients }: { prospect: Prospect; clients: LinkOption[] }) {
  const [state, action, pending] = useActionState(setProspectStageAction, IDLE);
  const [stage, setStage] = useState<Stage>(prospect.stage);

  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="id" value={prospect.id} />
      <label className="text-xs text-zinc-500">
        <span className="sr-only">Stage of {prospect.company}</span>
        <select name="stage" value={stage} onChange={(e) => setStage(e.currentTarget.value as Stage)} className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-200 focus:border-teal-500 focus:outline-none">
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {STAGE_LABELS[s]}
            </option>
          ))}
        </select>
      </label>
      {stage === "won" && (
        <div className="min-w-[14rem]">
          <WonClientPicker clients={clients} defaultValue={prospect.clientId ?? ""} />
        </div>
      )}
      {stage === "lost" && (
        <label className="text-sm text-zinc-400">
          Lost reason
          <input name="lostReason" required maxLength={500} defaultValue={prospect.lostReason} className={`mt-1 ${input}`} />
        </label>
      )}
      <button type="submit" disabled={pending || stage === prospect.stage} className={button}>
        {pending ? "Saving…" : "Save"}
      </button>
      <Message state={state} />
    </form>
  );
}

/** One click, never automatic: the linked JKM call was held, so move the prospect on. */
export function MarkCallHeld({ id }: { id: string }) {
  const [state, action, pending] = useActionState(setProspectStageAction, IDLE);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 text-sm text-amber-200">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="stage" value="call_held" />
      <span>The synced call was held. Mark call held?</span>
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Saving…" : "Mark call held"}
      </button>
      <Message state={state} />
    </form>
  );
}

export function AddFromMeeting({ meetingId }: { meetingId: string }) {
  const [state, action, pending] = useActionState(addProspectFromMeetingAction, IDLE);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="meetingId" value={meetingId} />
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Adding…" : "Add to pipeline"}
      </button>
      <Message state={state} />
    </form>
  );
}

export function DeleteProspect({ id, company }: { id: string; company: string }) {
  const [state, action, pending] = useActionState(deleteProspectAction, IDLE);
  const confirmFirst = (event: FormEvent<HTMLFormElement>) => {
    if (!window.confirm(`Delete ${company} from the pipeline? Its tasks stay, without the link.`)) event.preventDefault();
  };
  return (
    <form action={action} onSubmit={confirmFirst}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="text-sm text-rose-300 hover:text-rose-200 disabled:opacity-60">
        Delete
      </button>
      <Message state={state} />
    </form>
  );
}
