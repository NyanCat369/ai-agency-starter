import "server-only";
// JKM HQ admin operations (server-only): exchange rates, client billing,
// tasks and the business checklist.
//
// Every operation starts with deps.requireAdmin() (requireDashboardUser() in
// the Server Actions) and only then asks for the service-role client, so
// nothing privileged runs for a non-admin. Every input is validated with zod
// here, including ids that arrive in hidden fields. Side effects are passed in
// so this can be tested without a request. Same pattern as lib/admin-clients.ts.

import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ljubljanaToUtc, parseHqDate, parseHqTime } from "@/lib/hq-format";
import { SOURCES, STAGE_LABELS, STAGES } from "@/lib/hq-pipeline";
import { ACCOUNT_STATUSES, addMonths, CURRENCIES, DEFAULT_MIN_TERM_MONTHS } from "@/lib/hq-money";

export type HqActionState =
  | { status: "idle" }
  | { status: "ok"; message: string }
  // `values` echoes what was submitted, so a form can show it again after an error.
  | { status: "error"; message: string; values?: Record<string, string> };

export interface HqActionDeps {
  /** Redirects (throws) unless the caller is a signed-in, allowlisted admin. */
  requireAdmin: () => Promise<unknown>;
  /** The service-role client. Only called after requireAdmin() has passed. */
  db: () => Pick<SupabaseClient, "from">;
  now?: () => Date;
}

const ok =(message: string): HqActionState => ({ status: "ok", message });
const fail = (message: string, values?: Record<string, string>): HqActionState =>
  values ? { status: "error", message, values } : { status: "error", message };

// Logs what went wrong without personal data.
function logError(context: string, error: unknown) {
  const e = (error ?? {}) as { name?: string; code?: string; message?: string };
  console.error(context, [e.name, e.code, e.message].filter(Boolean).join(" ") || String(error));
}

/** The named fields as strings (missing ones as ""), for validation and for echoing back. */
function strings(form: FormData, keys: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    keys.map((k) => {
      const v = form.get(k);
      return [k, typeof v === "string" ? v : ""];
    }),
  );
}

// ---------------------------------------------------------------------------
// Field schemas
// ---------------------------------------------------------------------------

/** A money amount for numeric(10,2): up to 8 digits and 2 decimals, never negative. Kept as a string. */
const Money = z
  .string()
  .trim()
  .regex(/^\d{1,8}(\.\d{1,2})?$/, "amount");

/**
 * A calendar date typed day first ("9.12.2026", "09.12.2026") or as
 * YYYY-MM-DD, that really exists (rejects 30.02.2026). Becomes YYYY-MM-DD.
 */
const HqDate = z
  .string()
  .trim()
  .transform((s, ctx) => {
    const day = parseHqDate(s);
    if (!day) {
      ctx.addIssue({ code: "custom", message: "date" });
      return z.NEVER;
    }
    return day;
  });

/** An optional date: "" becomes null. */
const OptionalDate = z.union([z.literal("").transform(() => null), HqDate]);

/** EUR per 1 unit for numeric(12,6): positive, up to 6 digits and 6 decimals. */
const Rate = z
  .string()
  .trim()
  .regex(/^\d{1,6}(\.\d{1,6})?$/, "rate")
  .refine((s) => /[1-9]/.test(s), "rate");

// ---------------------------------------------------------------------------
// Exchange rates
// ---------------------------------------------------------------------------

const FX_FIELDS = ["usd", "gbp"] as const;
const FxInput = z.object({ usd: Rate, gbp: Rate });

/** Saves EUR per USD and EUR per GBP. EUR is fixed at 1 and is never written. */
export async function saveFxRates(deps: HqActionDeps, form: FormData): Promise<HqActionState> {
  await deps.requireAdmin();
  const values = strings(form, FX_FIELDS);
  const parsed = FxInput.safeParse(values);
  if (!parsed.success) return fail("Enter each rate as a positive number with up to 6 decimals, e.g. 0.923456.", values);

  const { error } = await deps
    .db()
    .from("hq_fx_rates")
    .upsert(
      [
        { currency: "USD", eur_per_unit: parsed.data.usd },
        { currency: "GBP", eur_per_unit: parsed.data.gbp },
      ],
      { onConflict: "currency" },
    );
  if (error) {
    logError("hq: fx upsert failed", error);
    return fail("Couldn't save the rates. Please try again.", values);
  }
  return ok("Rates saved.");
}

// ---------------------------------------------------------------------------
// Client billing (hq_client_accounts)
// ---------------------------------------------------------------------------

export const BILLING_FIELDS = [
  "clientId",
  "plan",
  "monthlyFee",
  "currency",
  "setupFee",
  "setupFeeDueOn",
  "setupFeePaidOn",
  "startDate",
  "minTermEnd",
  "status",
  "endsOn",
  "notes",
] as const;

const BillingInput = z
  .object({
    clientId: z.uuid(),
    plan: z.string().trim().max(120),
    monthlyFee: Money,
    currency: z.enum(CURRENCIES),
    setupFee: z.union([z.literal("").transform(() => "0"), Money]),
    setupFeeDueOn: OptionalDate,
    setupFeePaidOn: OptionalDate,
    startDate: OptionalDate,
    minTermEnd: OptionalDate,
    status: z.enum(ACCOUNT_STATUSES),
    endsOn: OptionalDate,
    notes: z.string().trim().max(4000),
  })
  .transform((b) => ({
    ...b,
    minTermEnd: b.minTermEnd ?? (b.startDate ? addMonths(b.startDate, DEFAULT_MIN_TERM_MONTHS) : null),
  }))
  .refine((b) => !b.minTermEnd || !b.startDate || b.minTermEnd >= b.startDate, { message: "The minimum term can't end before the start date." })
  .refine((b) => !b.endsOn || !b.startDate || b.endsOn >= b.startDate, { message: "The end date can't be before the start date." });

/**
 * Creates or updates a client's billing row. Refuses JKM's internal client
 * before writing anything (the database refuses it too).
 */
export async function saveClientAccount(deps: HqActionDeps, form: FormData): Promise<HqActionState> {
  await deps.requireAdmin();
  const values = strings(form, BILLING_FIELDS);
  const parsed = BillingInput.safeParse(values);
  if (!parsed.success) {
    const refinement = parsed.error.issues.find((i) => i.code === "custom" && i.path.length === 0);
    return fail(refinement?.message ?? `Check ${fieldLabel(String(parsed.error.issues[0]?.path[0] ?? ""))}.`, values);
  }
  const b = parsed.data;
  const db = deps.db();

  const client = await db.from("clients").select("id, internal").eq("id", b.clientId).maybeSingle();
  if (client.error) {
    logError("hq: client lookup failed", client.error);
    return fail("Couldn't save the billing details. Please try again.", values);
  }
  const row = client.data as { internal?: unknown } | null;
  if (!row) return fail("That client no longer exists.", values);
  if (row.internal !== false) return fail("JKM's internal client can't have a billing record.", values);

  const { error } = await db.from("hq_client_accounts").upsert(
    {
      client_id: b.clientId,
      plan: b.plan,
      monthly_fee: b.monthlyFee,
      currency: b.currency,
      setup_fee: b.setupFee,
      setup_fee_due_on: b.setupFeeDueOn,
      setup_fee_paid_on: b.setupFeePaidOn,
      start_date: b.startDate,
      min_term_end: b.minTermEnd,
      status: b.status,
      ends_on: b.endsOn,
      notes: b.notes,
    },
    { onConflict: "client_id" },
  );
  if (error) {
    logError("hq: client account upsert failed", error);
    return fail("Couldn't save the billing details. Please try again.", values);
  }
  return ok("Billing saved.");
}

// ---------------------------------------------------------------------------
// Tasks (hq_tasks)
// ---------------------------------------------------------------------------

const TaskId = z.uuid();
const TaskTitle = z.string().trim().min(1).max(200);
const OptionalId = z.union([z.literal("").transform(() => null), z.uuid()]);

const TASK_FIELDS = ["title", "dueOn", "clientId", "prospectId"] as const;
const AddTaskInput = z
  .object({ title: TaskTitle, dueOn: OptionalDate, clientId: OptionalId, prospectId: OptionalId })
  .refine((t) => !(t.clientId && t.prospectId), { message: "Link the task to a client or a prospect, not both." });

/**
 * Null if `clientId` is an existing paying (non-internal) client; otherwise the
 * message to show. Used for every link from HQ data to a client.
 */
async function payingClientError(db: Pick<SupabaseClient, "from">, clientId: string, internalMessage: string, failedMessage: string): Promise<string | null> {
  const { data, error } = await db.from("clients").select("id, internal").eq("id", clientId).maybeSingle();
  if (error) {
    logError("hq: client link lookup failed", error);
    return failedMessage;
  }
  const row = data as { internal?: unknown } | null;
  if (!row) return "That client no longer exists.";
  if (row.internal !== false) return internalMessage;
  return null;
}

/**
 * Checks a task's link: a client must exist and not be JKM's internal client;
 * a prospect must exist. Returns an error message, or null if the link is fine.
 */
async function checkTaskLink(db: Pick<SupabaseClient, "from">, clientId: string | null, prospectId: string | null): Promise<string | null> {
  if (clientId) {
    const clientError = await payingClientError(db, clientId, "A task can't be linked to JKM's internal client.", "Couldn't save the task. Please try again.");
    if (clientError) return clientError;
  }
  if (prospectId) {
    const { data, error } = await db.from("hq_prospects").select("id").eq("id", prospectId).maybeSingle();
    if (error) {
      logError("hq: task prospect lookup failed", error);
      return "Couldn't save the task. Please try again.";
    }
    if (!data) return "That prospect no longer exists.";
  }
  return null;
}

export async function addTask(deps: HqActionDeps, form: FormData): Promise<HqActionState> {
  await deps.requireAdmin();
  const values = strings(form, TASK_FIELDS);
  const parsed = AddTaskInput.safeParse(values);
  if (!parsed.success) return fail(taskError(parsed.error.issues), values);
  const t = parsed.data;
  const db = deps.db();

  const linkError = await checkTaskLink(db, t.clientId, t.prospectId);
  if (linkError) return fail(linkError, values);

  const { error } = await db.from("hq_tasks").insert({ title: t.title, due_on: t.dueOn, client_id: t.clientId, prospect_id: t.prospectId });
  if (error) {
    logError("hq: task insert failed", error);
    return fail("Couldn't save the task. Please try again.", values);
  }
  return ok("Task added.");
}

const UPDATE_TASK_FIELDS = ["id", "title", "dueOn"] as const;
const UpdateTaskInput = z.object({ id: TaskId, title: TaskTitle, dueOn: OptionalDate });

/** Edits a task's title and due date. */
export async function updateTask(deps: HqActionDeps, form: FormData): Promise<HqActionState> {
  await deps.requireAdmin();
  const values = strings(form, UPDATE_TASK_FIELDS);
  const parsed = UpdateTaskInput.safeParse(values);
  if (!parsed.success) return fail(taskError(parsed.error.issues), values);
  const { data, error } = await deps
    .db()
    .from("hq_tasks")
    .update({ title: parsed.data.title, due_on: parsed.data.dueOn })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) {
    logError("hq: task update failed", error);
    return fail("Couldn't save the task. Please try again.", values);
  }
  if (!data || data.length === 0) return fail("That task no longer exists.", values);
  return ok("Task saved.");
}

const TaskDoneInput = z.object({ id: TaskId, done: z.enum(["true", "false"]) });

/** Marks a task done (now) or open again. */
export async function setTaskDone(deps: HqActionDeps, form: FormData): Promise<HqActionState> {
  await deps.requireAdmin();
  const parsed = TaskDoneInput.safeParse(strings(form, ["id", "done"]));
  if (!parsed.success) return fail("Invalid request.");
  const doneAt = parsed.data.done === "true" ? (deps.now ?? (() => new Date()))().toISOString() : null;
  const { data, error } = await deps.db().from("hq_tasks").update({ done_at: doneAt }).eq("id", parsed.data.id).select("id");
  if (error) {
    logError("hq: task done update failed", error);
    return fail("Couldn't update the task. Please try again.");
  }
  if (!data || data.length === 0) return fail("That task no longer exists.");
  return ok(doneAt ? "Task done." : "Task reopened.");
}

const DeleteTaskInput = z.object({ id: TaskId });

export async function deleteTask(deps: HqActionDeps, form: FormData): Promise<HqActionState> {
  await deps.requireAdmin();
  const parsed = DeleteTaskInput.safeParse(strings(form, ["id"]));
  if (!parsed.success) return fail("Invalid request.");
  const { data, error } = await deps.db().from("hq_tasks").delete().eq("id", parsed.data.id).select("id");
  if (error) {
    logError("hq: task delete failed", error);
    return fail("Couldn't delete the task. Please try again.");
  }
  if (!data || data.length === 0) return fail("That task no longer exists.");
  return ok("Task deleted.");
}

function taskError(issues: z.core.$ZodIssue[]): string {
  const refinement = issues.find((i) => i.code === "custom" && i.path.length === 0);
  if (refinement) return refinement.message;
  const field = String(issues[0]?.path[0] ?? "");
  if (field === "title") return "Enter a title of 1–200 characters.";
  if (field === "dueOn") return "Enter the due date as day.month.year, e.g. 09.12.2026.";
  if (field === "clientId" || field === "prospectId") return "Choose a client or prospect from the list.";
  return "Invalid request.";
}

// ---------------------------------------------------------------------------
// Business checklist (hq_checklist)
// ---------------------------------------------------------------------------

const CHECKLIST_FIELDS = ["key", "doneOn", "note"] as const;
const ChecklistInput = z.object({
  key: z.string().regex(/^[a-z0-9_]{2,40}$/),
  doneOn: OptionalDate,
  note: z.string().trim().max(500),
});

/** Saves one checklist row: "Done on" (empty = open) and a note. Rows are seeded; none are created here. */
export async function saveChecklistItem(deps: HqActionDeps, form: FormData): Promise<HqActionState> {
  await deps.requireAdmin();
  const values = strings(form, CHECKLIST_FIELDS);
  const parsed = ChecklistInput.safeParse(values);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "");
    const message =
      field === "doneOn"
        ? "Enter the date as day.month.year, e.g. 09.12.2026, or leave it empty."
        : field === "note"
          ? "Keep the note to 500 characters or fewer."
          : "Invalid request.";
    return fail(message, values);
  }
  const { data, error } = await deps
    .db()
    .from("hq_checklist")
    .update({ done_on: parsed.data.doneOn, note: parsed.data.note })
    .eq("key", parsed.data.key)
    .select("key");
  if (error) {
    logError("hq: checklist update failed", error);
    return fail("Couldn't save. Please try again.", values);
  }
  if (!data || data.length === 0) return fail("That checklist item no longer exists.", values);
  return ok("Saved.");
}

// ---------------------------------------------------------------------------
// Pipeline (hq_prospects)
// ---------------------------------------------------------------------------

const OptionalMoney = z.union([z.literal("").transform(() => null), Money]);

/** An optional email: "" becomes null; otherwise a valid address, lower-cased. */
const OptionalEmail = z
  .string()
  .trim()
  .max(320)
  .transform((s, ctx) => {
    if (!s) return null;
    if (!z.email().safeParse(s).success) {
      ctx.addIssue({ code: "custom", message: "email" });
      return z.NEVER;
    }
    return s.toLowerCase();
  });

export const PROSPECT_FIELDS = [
  "id",
  "company",
  "contactName",
  "email",
  "source",
  "stage",
  "callDate",
  "callTime",
  "nextAction",
  "nextActionOn",
  "monthlyValue",
  "setupValue",
  "currency",
  "notes",
  "lostReason",
  "clientId",
] as const;

const ProspectInput = z
  .object({
    id: OptionalId,
    company: z.string().trim().min(1).max(200),
    contactName: z.string().trim().max(200),
    email: OptionalEmail,
    source: z.enum(SOURCES),
    stage: z.enum(STAGES),
    callDate: z.string().trim(),
    callTime: z.string().trim(),
    nextAction: z.string().trim().max(500),
    nextActionOn: OptionalDate,
    monthlyValue: OptionalMoney,
    setupValue: OptionalMoney,
    currency: z.enum(CURRENCIES),
    notes: z.string().trim().max(4000),
    lostReason: z.string().trim().max(500),
    clientId: OptionalId,
  })
  .transform((p, ctx) => {
    const callAt = callInstant(p.callDate, p.callTime, ctx);
    if (p.stage === "lost" && !p.lostReason) ctx.addIssue({ code: "custom", message: "Give a reason when a prospect is lost.", path: [] });
    if (callAt === undefined || (p.stage === "lost" && !p.lostReason)) return z.NEVER;
    return {
      ...p,
      callAt,
      // A lost reason only belongs to a lost prospect; a client link only to a won one.
      lostReason: p.stage === "lost" ? p.lostReason : "",
      clientId: p.stage === "won" ? p.clientId : null,
    };
  });

/**
 * The call's instant from a Ljubljana date (dd.mm.yyyy) and 24-hour time.
 * Both empty: null. Problems are added to `ctx` and give undefined.
 */
function callInstant(callDate: string, callTime: string, ctx: z.RefinementCtx): string | null | undefined {
  if (!callDate && !callTime) return null;
  if (!callDate || !callTime) {
    ctx.addIssue({ code: "custom", message: "Enter both the call date and the time (24-hour, e.g. 14:30), or neither.", path: [] });
    return undefined;
  }
  const day = parseHqDate(callDate);
  if (!day) {
    ctx.addIssue({ code: "custom", message: "date", path: ["callDate"] });
    return undefined;
  }
  if (!parseHqTime(callTime)) {
    ctx.addIssue({ code: "custom", message: "time", path: ["callTime"] });
    return undefined;
  }
  const instant = ljubljanaToUtc(day, callTime);
  if (!instant) {
    ctx.addIssue({ code: "custom", message: "That time doesn't exist in Ljubljana: the clocks go forward an hour that night.", path: [] });
    return undefined;
  }
  return instant;
}

const PROSPECT_LABELS: Record<string, string> = {
  id: "Invalid request.",
  company: "Enter the company (1–200 characters).",
  contactName: "Keep the contact name to 200 characters.",
  email: "Enter a valid email address, or leave it empty.",
  source: "Choose a source.",
  stage: "Choose a stage.",
  callDate: "Enter the call date as day.month.year, e.g. 09.12.2026.",
  callTime: "Enter the call time as 24-hour HH:MM, e.g. 14:30.",
  nextAction: "Keep the next action to 500 characters.",
  nextActionOn: "Enter the next action date as day.month.year, e.g. 09.12.2026.",
  monthlyValue: "Enter the monthly value as a number, e.g. 1500 or 1500.00.",
  setupValue: "Enter the setup value as a number, e.g. 500 or 500.00.",
  currency: "Choose a currency.",
  notes: "Keep the notes to 4000 characters.",
  lostReason: "Keep the lost reason to 500 characters.",
  clientId: "Choose a client from the list.",
};

function prospectError(issues: z.core.$ZodIssue[]): string {
  const general = issues.find((i) => i.code === "custom" && i.path.length === 0);
  if (general) return general.message;
  return PROSPECT_LABELS[String(issues[0]?.path[0] ?? "")] ?? "Invalid request.";
}

/** Creates a prospect (no id) or updates one. A won prospect may link to a paying client. */
export async function saveProspect(deps: HqActionDeps, form: FormData): Promise<HqActionState> {
  await deps.requireAdmin();
  const values = strings(form, PROSPECT_FIELDS);
  const parsed = ProspectInput.safeParse(values);
  if (!parsed.success) return fail(prospectError(parsed.error.issues), values);
  const p = parsed.data;
  const db = deps.db();

  if (p.clientId) {
    const clientError = await payingClientError(db, p.clientId, "A prospect can't become JKM's internal client.", "Couldn't save the prospect. Please try again.");
    if (clientError) return fail(clientError, values);
  }

  const row = {
    company: p.company,
    contact_name: p.contactName,
    email: p.email,
    source: p.source,
    stage: p.stage,
    call_at: p.callAt,
    next_action: p.nextAction,
    next_action_on: p.nextActionOn,
    monthly_value: p.monthlyValue,
    setup_value: p.setupValue,
    currency: p.currency,
    notes: p.notes,
    lost_reason: p.lostReason,
    client_id: p.clientId,
  };

  if (!p.id) {
    const { error } = await db.from("hq_prospects").insert(row);
    if (error) {
      logError("hq: prospect insert failed", error);
      return fail("Couldn't save the prospect. Please try again.", values);
    }
    return ok("Prospect added.");
  }

  const { data, error } = await db.from("hq_prospects").update(row).eq("id", p.id).select("id");
  if (error) {
    logError("hq: prospect update failed", error);
    return fail("Couldn't save the prospect. Please try again.", values);
  }
  if (!data || data.length === 0) return fail("That prospect no longer exists.", values);
  return ok("Prospect saved.");
}

const STAGE_FIELDS = ["id", "stage", "lostReason", "clientId"] as const;
const StageInput = z
  .object({ id: TaskId, stage: z.enum(STAGES), lostReason: z.string().trim().max(500), clientId: OptionalId })
  .refine((s) => s.stage !== "lost" || s.lostReason.length > 0, { message: "Give a reason when a prospect is lost." })
  .transform((s) => ({ ...s, lostReason: s.stage === "lost" ? s.lostReason : "", clientId: s.stage === "won" ? s.clientId : null }));

/** The quick stage change on each row (also "Mark call held"). Never runs on its own. */
export async function setProspectStage(deps: HqActionDeps, form: FormData): Promise<HqActionState> {
  await deps.requireAdmin();
  const values = strings(form, STAGE_FIELDS);
  const parsed = StageInput.safeParse(values);
  if (!parsed.success) {
    const general = parsed.error.issues.find((i) => i.code === "custom" && i.path.length === 0);
    return fail(general?.message ?? "Invalid request.", values);
  }
  const s = parsed.data;
  const db = deps.db();
  if (s.clientId) {
    const clientError = await payingClientError(db, s.clientId, "A prospect can't become JKM's internal client.", "Couldn't change the stage. Please try again.");
    if (clientError) return fail(clientError, values);
  }
  const { data, error } = await db
    .from("hq_prospects")
    .update({ stage: s.stage, lost_reason: s.lostReason, client_id: s.clientId })
    .eq("id", s.id)
    .select("id");
  if (error) {
    logError("hq: prospect stage update failed", error);
    return fail("Couldn't change the stage. Please try again.", values);
  }
  if (!data || data.length === 0) return fail("That prospect no longer exists.", values);
  return ok(`Moved to ${STAGE_LABELS[s.stage].toLowerCase()}.`);
}

const FromMeetingInput = z.object({ meetingId: z.uuid() });

/**
 * "Add to pipeline" for a synced JKM call: creates a call_booked prospect from
 * the meeting's own company, contact and time, linked by meeting_id. Only JKM's
 * internal client's meetings are accepted (checked here before the database
 * trigger would refuse it); nothing about the meeting is taken from the form.
 */
export async function addProspectFromMeeting(deps: HqActionDeps, form: FormData): Promise<HqActionState> {
  await deps.requireAdmin();
  const parsed = FromMeetingInput.safeParse(strings(form, ["meetingId"]));
  if (!parsed.success) return fail("Invalid request.");
  const meetingId = parsed.data.meetingId;
  const db = deps.db();

  const meeting = await db.from("client_meetings").select("id, client_id, company, contact_name, meeting_at").eq("id", meetingId).maybeSingle();
  if (meeting.error) {
    logError("hq: meeting lookup failed", meeting.error);
    return fail("Couldn't add the call. Please try again.");
  }
  const m = meeting.data as { client_id?: unknown; company?: unknown; contact_name?: unknown; meeting_at?: unknown } | null;
  if (!m) return fail("That call is no longer in the sync.");

  const owner = await db.from("clients").select("id, internal").eq("id", String(m.client_id)).maybeSingle();
  if (owner.error) {
    logError("hq: meeting client lookup failed", owner.error);
    return fail("Couldn't add the call. Please try again.");
  }
  if ((owner.data as { internal?: unknown } | null)?.internal !== true) return fail("Only JKM's own synced calls can be added to the pipeline.");

  const linked = await db.from("hq_prospects").select("id").eq("meeting_id", meetingId).maybeSingle();
  if (linked.error) {
    logError("hq: meeting link lookup failed", linked.error);
    return fail("Couldn't add the call. Please try again.");
  }
  if (linked.data) return fail("That call is already in the pipeline.");

  const company = (typeof m.company === "string" ? m.company.trim() : "").slice(0, 200) || "Unknown company";
  const { error } = await db.from("hq_prospects").insert({
    company,
    contact_name: (typeof m.contact_name === "string" ? m.contact_name.trim() : "").slice(0, 200),
    call_at: typeof m.meeting_at === "string" ? m.meeting_at : null,
    stage: "call_booked",
    source: "outreach",
    currency: "USD",
    meeting_id: meetingId,
  });
  if (error) {
    if ((error as { code?: string }).code === "23505") return fail("That call is already in the pipeline.");
    logError("hq: prospect from meeting insert failed", error);
    return fail("Couldn't add the call. Please try again.");
  }
  return ok(`Added ${company} to the pipeline.`);
}

const DeleteProspectInput = z.object({ id: z.uuid() });

/** Deletes a prospect. Its tasks stay; the database sets their prospect_id to null. */
export async function deleteProspect(deps: HqActionDeps, form: FormData): Promise<HqActionState> {
  await deps.requireAdmin();
  const parsed = DeleteProspectInput.safeParse(strings(form, ["id"]));
  if (!parsed.success) return fail("Invalid request.");
  const { data, error } = await deps.db().from("hq_prospects").delete().eq("id", parsed.data.id).select("id");
  if (error) {
    logError("hq: prospect delete failed", error);
    return fail("Couldn't delete the prospect. Please try again.");
  }
  if (!data || data.length === 0) return fail("That prospect no longer exists.");
  return ok("Prospect deleted.");
}

const LABELS: Record<string, string> = {
  clientId: "the client",
  plan: "the plan (up to 120 characters)",
  monthlyFee: "the monthly fee (e.g. 1500 or 1500.00)",
  currency: "the currency",
  setupFee: "the setup fee (e.g. 500 or 500.00)",
  setupFeeDueOn: "the setup fee due date",
  setupFeePaidOn: "the setup fee paid date",
  startDate: "the start date",
  minTermEnd: "the minimum term end",
  status: "the status",
  endsOn: "the end date",
  notes: "the notes (up to 4000 characters)",
};
const fieldLabel = (key: string) => LABELS[key] ?? "the form";
