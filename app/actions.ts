"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { ingestLead } from "@/lib/lead-intake";
import { getDefaultTimezone } from "@/lib/locale";
import { clientIpFromHeaders, rateLimitAll, RATE_LIMITS } from "@/lib/rate-limit";

export type LeadFormState = {
  status: "idle" | "success" | "error";
  error?: "invalid" | "server" | "rate_limited";
};

const LeadFormSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().email(),
  phone: z.string().trim().max(50).optional(),
  company: z.string().trim().max(200).optional(),
  message: z.string().trim().min(1).max(5000),
});

const field = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" && value.trim() ? value : undefined;
};

// Landing-page lead form. Runs server-side, so it feeds the same pipeline as the
// webhook without exposing WEBHOOK_SECRET to the browser.
export async function submitLead(_prev: LeadFormState, form: FormData): Promise<LeadFormState> {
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
  const limit = await rateLimitAll([
    { name: "lead-form-ip", identifier: clientIpFromHeaders(await headers()), rule: RATE_LIMITS.leadFormPerIp },
    { name: "lead-form-email", identifier: parsed.data.email, rule: RATE_LIMITS.leadFormPerEmail },
  ]);
  if (!limit.ok) return { status: "error", error: "rate_limited" };

  try {
    const result = await ingestLead(
      { ...parsed.data, source: "website", channel: "web", timezone: getDefaultTimezone() },
      { ...parsed.data, lang: field(form, "lang") ?? "sl" },
    );
    return result.status >= 500 ? { status: "error", error: "server" } : { status: "success" };
  } catch (err) {
    console.error("landing lead submit failed", err);
    return { status: "error", error: "server" };
  }
}
