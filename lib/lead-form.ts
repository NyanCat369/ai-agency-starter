// Public enquiry form. Off until NEXT_PUBLIC_ENABLE_LEAD_FORM=true, which should
// only be set once the privacy notice is published. The landing page hides the
// form (inlined at build time, so a rebuild is needed after changing it), and
// handleLeadForm refuses submissions on its own, so calling the server action
// directly cannot get round the flag. It also refuses every submission on a
// Vercel preview deployment (lib/deployment-guard.ts), whatever the flag says.
//
// The server action in app/actions.ts supplies the rate limiter and the lead
// pipeline, so this can be unit-tested with stand-ins.

import { z } from "zod";
import { leadIngestionBlocked } from "@/lib/deployment-guard";

export function leadFormEnabled(value: string | undefined = process.env.NEXT_PUBLIC_ENABLE_LEAD_FORM): boolean {
  return value?.trim().toLowerCase() === "true";
}

export type LeadFormState = {
  status: "idle" | "success" | "error";
  error?: "invalid" | "server" | "rate_limited" | "disabled";
};

const LeadFormSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().email(),
  phone: z.string().trim().max(50).optional(),
  company: z.string().trim().max(200).optional(),
  message: z.string().trim().min(1).max(5000),
});

export type LeadFormFields = z.infer<typeof LeadFormSchema>;

export interface LeadFormDeps {
  /** True when the per-IP and per-email limits allow this submission. */
  withinRateLimit(email: string): Promise<boolean>;
  /** Stores and processes the lead; a status of 500 or above is a failure. */
  ingest(fields: LeadFormFields, lang: string): Promise<{ status: number }>;
}

const field = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" && value.trim() ? value : undefined;
};

export async function handleLeadForm(
  form: FormData,
  deps: LeadFormDeps,
  enabled: boolean = leadFormEnabled(),
  blocked: boolean = leadIngestionBlocked(),
): Promise<LeadFormState> {
  // Checked before anything else: no validation, rate-limit hit, database
  // write or AI call happens while the form is disabled or on a preview.
  if (!enabled || blocked) return { status: "error", error: "disabled" };

  // Honeypot: real visitors never see or fill this field.
  if (field(form, "website")) return { status: "success" };

  const parsed = LeadFormSchema.safeParse({
    name: field(form, "name"),
    email: field(form, "email"),
    phone: field(form, "phone"),
    company: field(form, "company"),
    message: field(form, "message"),
  });
  if (!parsed.success) return { status: "error", error: "invalid" };

  // Limit per IP and per email before any database write or AI call.
  if (!(await deps.withinRateLimit(parsed.data.email))) return { status: "error", error: "rate_limited" };

  try {
    const result = await deps.ingest(parsed.data, field(form, "lang") ?? "sl");
    return result.status >= 500 ? { status: "error", error: "server" } : { status: "success" };
  } catch (err) {
    console.error("landing lead submit failed", err);
    return { status: "error", error: "server" };
  }
}
