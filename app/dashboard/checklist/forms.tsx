"use client";

import { useActionState } from "react";
import type { HqActionState } from "@/lib/hq-actions";
import { formatHqDate } from "@/lib/hq-format";
import type { ChecklistItem } from "@/lib/hq-tasks";
import { saveChecklistItemAction } from "./actions";
import { DateInput } from "../date-input";

const IDLE: HqActionState = { status: "idle" };

const input =
  "block w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-teal-500 focus:outline-none";
const button =
  "rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 disabled:cursor-wait disabled:opacity-60";

/** One checklist row: label, status, "Done on" (empty = open), note, Save. */
export function ChecklistRow({ item }: { item: ChecklistItem }) {
  const [state, action, pending] = useActionState(saveChecklistItemAction, IDLE);
  const typed = state.status === "error" ? state.values : undefined;

  return (
    <li className="px-4 py-3">
      <form action={action} className="grid gap-3 md:grid-cols-[1.4fr_1fr_2fr_auto] md:items-end">
        <input type="hidden" name="key" value={item.key} />
        <div>
          <p className="text-sm text-zinc-100">{item.label}</p>
          <p className={`mt-0.5 text-xs ${item.doneOn ? "text-zinc-400" : "text-amber-300"}`}>
            {item.doneOn ? (
              <>
                Done <time dateTime={item.doneOn}>{formatHqDate(item.doneOn)}</time>
              </>
            ) : (
              "Open"
            )}
          </p>
        </div>
        <label className="text-sm text-zinc-400">
          Done on
          <DateInput name="doneOn" typed={typed?.doneOn} stored={item.doneOn} className={`mt-1 ${input}`} />
        </label>
        <label className="text-sm text-zinc-400">
          Note
          <input name="note" maxLength={500} defaultValue={typed?.note ?? item.note} className={`mt-1 ${input}`} />
        </label>
        <button type="submit" disabled={pending} className={button}>
          {pending ? "Saving…" : "Save"}
        </button>
        {state.status !== "idle" && (
          <p role={state.status === "error" ? "alert" : "status"} className={`text-sm md:col-span-4 ${state.status === "error" ? "text-rose-300" : "text-teal-300"}`}>
            {state.message}
          </p>
        )}
      </form>
    </li>
  );
}
