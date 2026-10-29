"use server";

import { headers } from "next/headers";
import { ingestLead } from "@/lib/lead-intake";
import { handleLeadForm, type LeadFormState } from "@/lib/lead-form";
import { getDefaultTimezone } from "@/lib/locale";
import { clientIpFromHeaders, rateLimitAll, RATE_LIMITS } from "@/lib/rate-limit";

// Landing-page lead form. Runs server-side, so it feeds the same pipeline as the
// webhook without exposing WEBHOOK_SECRET to the browser. handleLeadForm
// rejects every submission unless NEXT_PUBLIC_ENABLE_LEAD_FORM=true.
export async function submitLead(_prev: LeadFormState, form: FormData): Promise<LeadFormState> {
  return handleLeadForm(form, {
    withinRateLimit: async (email) => {
      const limit = await rateLimitAll([
        { name: "lead-form-ip", identifier: clientIpFromHeaders(await headers()), rule: RATE_LIMITS.leadFormPerIp },
        { name: "lead-form-email", identifier: email, rule: RATE_LIMITS.leadFormPerEmail },
      ]);
      return limit.ok;
    },
    ingest: (fields, lang) =>
      ingestLead({ ...fields, source: "website", channel: "web", timezone: getDefaultTimezone() }, { ...fields, lang }),
  });
}
