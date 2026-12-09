import "server-only";
// JKM HQ admin operations (server-only): exchange rates and client billing.
//
// Every operation starts with deps.requireAdmin() (requireDashboardUser() in
// the Server Actions) and only then asks for the service-role client, so
// nothing privileged runs for a non-admin. Every input is validated with zod
// here, including ids that arrive in hidden fields. Side effects are passed in
// so this can be tested without a request. Same pattern as lib/admin-clients.ts.

import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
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
}

const ok = (message: string): HqActionState => ({ status: "ok", message });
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

/** A calendar date, YYYY-MM-DD, that really exists (rejects 2026-02-30). */
const IsoDate = z
  .string()
  .trim()
  .refine((s) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const t = Date.parse(`${s}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().startsWith(s);
  }, "date");

/** An optional date: "" becomes null. */
const OptionalDate = z.union([z.literal("").transform(() => null), IsoDate]);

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
