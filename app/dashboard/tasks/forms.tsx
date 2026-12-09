"use client";

import { useActionState, type FormEvent } from "react";
import type { LinkOption } from "@/lib/hq-data";
import type { HqActionState } from "@/lib/hq-actions";
import { formatHqDate } from "@/lib/hq-format";
import type { OpenTask, TaskItem } from "@/lib/hq-tasks";
import { addTaskAction, deleteTaskAction, setTaskDoneAction, updateTaskAction } from "./actions";
import { DateInput } from "../date-input";
import { TaskDue } from "../task-due";

const IDLE: HqActionState = { status: "idle" };

const input =
  "block w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-teal-500 focus:outline-none";
const button =
  "rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 disabled:cursor-wait disabled:opacity-60";
const linkButton = "text-sm text-zinc-400 hover:text-white disabled:opacity-60";

function Message({ state }: { state: HqActionState }) {
  if (state.status !== "error") return null;
  return (
    <p role="alert" className="text-sm text-rose-300">
      {state.message}
    </p>
  );
}

export function AddTaskForm({ clients, prospects }: { clients: LinkOption[]; prospects: LinkOption[] }) {
  const [state, action, pending] = useActionState(addTaskAction, IDLE);
  // After an error, show what was typed rather than an empty form.
  const typed = state.status === "error" ? state.values : undefined;

  return (
    <form action={action} className="grid gap-3 md:grid-cols-[2fr_1fr_1fr_1fr_auto] md:items-end">
      <label className="text-sm text-zinc-400">
        Task
        <input name="title" required maxLength={200} defaultValue={typed?.title} placeholder="Send proposal to Acme IT" className={`mt-1 ${input}`} />
      </label>
      <label className="text-sm text-zinc-400">
        Due
        <DateInput name="dueOn" typed={typed?.dueOn} className={`mt-1 ${input}`} />
      </label>
      <label className="text-sm text-zinc-400">
        Client
        <select name="clientId" defaultValue={typed?.clientId ?? ""} className={`mt-1 ${input}`}>
          <option value="">—</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm text-zinc-400">
        or prospect
        <select name="prospectId" defaultValue={typed?.prospectId ?? ""} disabled={prospects.length === 0} className={`mt-1 ${input} disabled:text-zinc-600`}>
          <option value="">{prospects.length === 0 ? "No prospects yet" : "—"}</option>
          {prospects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Adding…" : "Add task"}
      </button>
      <div className="md:col-span-5">
        <Message state={state} />
      </div>
    </form>
  );
}

function DoneToggle({ id, done }: { id: string; done: boolean }) {
  const [state, action, pending] = useActionState(setTaskDoneAction, IDLE);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="done" value={done ? "false" : "true"} />
      <button type="submit" disabled={pending} className={done ? linkButton : button}>
        {done ? "Undo" : "Done"}
      </button>
      <Message state={state} />
    </form>
  );
}

function DeleteTask({ id, title }: { id: string; title: string }) {
  const [state, action, pending] = useActionState(deleteTaskAction, IDLE);
  const confirmFirst = (event: FormEvent<HTMLFormElement>) => {
    if (!window.confirm(`Delete the task "${title}"? This can't be undone.`)) event.preventDefault();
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

function EditTask({ task }: { task: OpenTask }) {
  const [state, action, pending] = useActionState(updateTaskAction, IDLE);
  const typed = state.status === "error" ? state.values : undefined;
  return (
    <details className="w-full">
      <summary className={`${linkButton} cursor-pointer list-none`}>Edit</summary>
      <form action={action} className="mt-2 grid gap-2 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
        <input type="hidden" name="id" value={task.id} />
        <label className="text-sm text-zinc-400">
          Task
          <input name="title" required maxLength={200} defaultValue={typed?.title ?? task.title} className={`mt-1 ${input}`} />
        </label>
        <label className="text-sm text-zinc-400">
          Due
          <DateInput name="dueOn" typed={typed?.dueOn} stored={task.dueOn} className={`mt-1 ${input}`} />
        </label>
        <button type="submit" disabled={pending} className={button}>
          {pending ? "Saving…" : "Save"}
        </button>
        <div className="sm:col-span-3">
          <Message state={state} />
        </div>
      </form>
    </details>
  );
}

function LinkName({ task }: { task: TaskItem }) {
  if (!task.linkKind) return null;
  return (
    <span className="text-xs text-zinc-500">
      {task.linkKind === "client" ? "Client" : "Prospect"}: {task.linkName ?? "(removed)"}
    </span>
  );
}

export function OpenTaskRow({ task }: { task: OpenTask }) {
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
      <DoneToggle id={task.id} done={false} />
      <div className="min-w-0 flex-1">
        <p className={`break-words text-sm ${task.bucket === "overdue" ? "text-rose-200" : "text-zinc-100"}`}>{task.title}</p>
        <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
          <TaskDue dueOn={task.dueOn} bucket={task.bucket} />
          <LinkName task={task} />
        </p>
      </div>
      <div className="flex items-start gap-4">
        <DeleteTask id={task.id} title={task.title} />
      </div>
      <div className="basis-full pl-[4.25rem]">
        <EditTask task={task} />
      </div>
    </li>
  );
}

export function DoneTaskRow({ task }: { task: TaskItem }) {
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-2 text-zinc-500">
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm line-through decoration-zinc-700">{task.title}</p>
        <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
          {task.doneAt && (
            <span className="tabular-nums">
              Done <time dateTime={task.doneAt}>{formatHqDate(task.doneAt)}</time>
            </span>
          )}
          <LinkName task={task} />
        </p>
      </div>
      <DoneToggle id={task.id} done />
      <DeleteTask id={task.id} title={task.title} />
    </li>
  );
}
