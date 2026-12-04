import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { LeadQualificationError, qualifyLead } from "@/lib/ai-qualifier";
import { leadIngestionBlocked, PREVIEW_INTAKE_ERROR } from "@/lib/deployment-guard";
import { sendHotLeadAlert } from "@/lib/lead-alert";
import {
  DUPLICATE_WINDOW_MINUTES,
  findDuplicateSubmission,
  normaliseEmail,
  type RecentLeadRow,
} from "@/lib/lead-dedupe";
import { getDefaultTimezone, isValidTimezone } from "@/lib/locale";
import { getSupabaseAdmin } from "@/lib/supabase";

export const LeadPayloadSchema = z.object({
  external_id: z.string().min(1).optional(),
  source: z.string().min(1).default("webhook"),
  channel: z.enum(["web", "sms", "email", "whatsapp", "voice"]).default("web"),
  name: z.string().optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  company: z.string().optional(),
  // Missing or non-IANA values (e.g. "GMT+1" typed into a form) fall back to the
  // business's configured zone instead of rejecting the lead; the original
  // value is still kept in raw_payload.
  timezone: z
    .string()
    .optional()
    .transform((tz) => (tz && isValidTimezone(tz.trim()) ? tz.trim() : getDefaultTimezone())),
  message: z.string().min(1, "message is required").max(20000),
});

export type LeadPayload = z.infer<typeof LeadPayloadSchema>;

export type IngestResult = {
  status: number;
  body: Record<string, unknown>;
};

type Supabase = ReturnType<typeof getSupabaseAdmin>;

function duplicateResult(lead: { id: string; status: string }): IngestResult {
  // 200 so senders that retry on non-2xx (e.g. Tally) stop retrying.
  return { status: 200, body: { lead_id: lead.id, status: lead.status, duplicate: true } };
}

// Finds a lead from the same source and email with the same message inside the
// duplicate window. Used when the source gives no stable external id (e.g. the
// website form). A failed lookup is logged and treated as "no duplicate", so a
// genuine lead is never dropped because of it.
async function findRecentDuplicate(
  supabase: Supabase,
  payload: LeadPayload,
  email: string | null,
): Promise<{ id: string; status: string } | null> {
  if (!email) return null;
  const since = new Date(Date.now() - DUPLICATE_WINDOW_MINUTES * 60 * 1000).toISOString();
  // Match both the as-sent and lower-cased forms so rows stored before
  // emails were normalised still match.
  const emails = Array.from(new Set([payload.email?.trim(), email].filter((e): e is string => Boolean(e))));
  const { data, error } = await supabase
    .from("leads")
    .select("id, status, created_at, raw_payload")
    .eq("source", payload.source)
    .in("email", emails)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(10)
    .returns<RecentLeadRow[]>();
  if (error) {
    console.error("duplicate lookup failed; continuing", error);
    return null;
  }
  return findDuplicateSubmission(data ?? [], payload.message);
}

async function markNeedsReview(supabase: Supabase, leadId: string) {
  const { error } = await supabase.from("leads").update({ status: "new" }).eq("id", leadId);
  if (error) console.error(`failed to reset lead ${leadId} to status "new"`, error);
}

// Stores, qualifies and alerts on a validated lead. Shared by the webhook route
// and the landing-page form so both run the exact same pipeline.
//
// Each submission is processed once: a re-delivered webhook (same source and
// external_id) or a repeated form submission returns the existing lead without
// a new conversation, AI call or alert, and existing lead records are never
// overwritten. Database errors after the lead is stored are logged and
// returned as `warnings`; where processing could not finish, the lead is left
// in status "new" so it shows up for manual review.
export async function ingestLead(payload: LeadPayload, rawBody: unknown): Promise<IngestResult> {
  // Checked again here so no caller can reach the database on a preview.
  if (leadIngestionBlocked()) return { status: 503, body: { error: PREVIEW_INTAKE_ERROR } };

  const supabase = getSupabaseAdmin();
  const email = normaliseEmail(payload.email);
  const warnings: string[] = [];

  // 1. Store the lead exactly once.
  const leadRow = {
    external_id: payload.external_id ?? null,
    source: payload.source,
    full_name: payload.name ?? null,
    email,
    phone: payload.phone ?? null,
    company: payload.company ?? null,
    timezone: payload.timezone ?? null,
    status: "qualifying" as const,
    raw_payload: rawBody as Record<string, unknown>,
  };

  let leadId: string;
  if (payload.external_id) {
    // ON CONFLICT DO NOTHING: only the first delivery inserts a row, so only
    // that request goes on to call the AI, even when deliveries race.
    const { data: inserted, error } = await supabase
      .from("leads")
      .upsert(leadRow, { onConflict: "source,external_id", ignoreDuplicates: true })
      .select("id");
    if (error) {
      console.error("lead insert failed", error);
      return { status: 500, body: { error: "Failed to store lead" } };
    }
    if (!inserted || inserted.length === 0) {
      const { data: existing, error: findError } = await supabase
        .from("leads")
        .select("id, status")
        .eq("source", payload.source)
        .eq("external_id", payload.external_id)
        .maybeSingle();
      if (findError || !existing) {
        console.error("existing lead lookup failed", findError);
        return { status: 500, body: { error: "Failed to store lead" } };
      }
      return duplicateResult(existing);
    }
    leadId = inserted[0].id;
  } else {
    const duplicate = await findRecentDuplicate(supabase, payload, email);
    if (duplicate) return duplicateResult(duplicate);

    const { data: lead, error } = await supabase.from("leads").insert(leadRow).select("id").single();
    if (error || !lead) {
      console.error("lead insert failed", error);
      return { status: 500, body: { error: "Failed to store lead" } };
    }
    leadId = lead.id;
  }
  revalidatePath("/dashboard");

  // 2. Open a conversation and log the inbound message. The message is also in
  // raw_payload, so the lead can still be worked manually if this fails.
  const { data: conversation, error: convError } = await supabase
    .from("conversations")
    .insert({ lead_id: leadId, channel: payload.channel })
    .select("id")
    .single();
  if (convError || !conversation) {
    console.error("conversation insert failed", convError);
    await markNeedsReview(supabase, leadId);
    return {
      status: 202,
      body: {
        lead_id: leadId,
        qualified: null,
        warnings: ["Conversation could not be saved; lead needs manual review"],
      },
    };
  }

  const { error: inboundError } = await supabase.from("messages").insert({
    conversation_id: conversation.id,
    role: "lead",
    content: payload.message,
  });
  if (inboundError) {
    console.error("inbound message insert failed", inboundError);
    warnings.push("Inbound message could not be saved (still available in raw_payload)");
  }

  // 3. Qualify with Claude. The lead is already saved, so a failure here is non-fatal.
  let result;
  try {
    result = await qualifyLead({
      message: payload.message,
      name: payload.name,
      company: payload.company,
      timezone: payload.timezone,
      businessContext: process.env.BUSINESS_CONTEXT,
    });
  } catch (err) {
    console.error("lead qualification failed", err);
    await markNeedsReview(supabase, leadId);
    const message = err instanceof LeadQualificationError ? err.message : "Qualification unavailable";
    return {
      status: 202,
      body: { lead_id: leadId, conversation_id: conversation.id, qualified: null, error: message, warnings },
    };
  }

  const q = result.qualification;

  // 4. Persist qualification, the AI reply, and any requested appointments.
  // The AI message keeps the full qualification in metadata, so it can be
  // recovered from there if the lead update fails.
  const { error: updateError } = await supabase
    .from("leads")
    .update({
      status: q.is_qualified ? "qualified" : "unqualified",
      temperature: q.temperature,
      score: q.score,
      service_interest: q.service_interest,
      budget: q.budget,
      urgency: q.urgency,
      ai_summary: q.summary,
      qualified_at: new Date().toISOString(),
    })
    .eq("id", leadId);
  if (updateError) {
    console.error("lead qualification update failed", updateError);
    warnings.push("Qualification could not be saved to the lead (kept in the AI message metadata)");
  }

  const { error: aiMessageError } = await supabase.from("messages").insert({
    conversation_id: conversation.id,
    role: "ai",
    content: q.suggested_reply,
    metadata: { model: result.model, usage: result.usage, qualification: q },
  });
  if (aiMessageError) {
    console.error("AI message insert failed", aiMessageError);
    warnings.push("AI reply could not be saved");
  }

  let appointmentIds: string[] = [];
  if (q.is_qualified && q.wants_appointment && q.requested_slots.length > 0) {
    const { data: appts, error: apptError } = await supabase
      .from("appointments")
      .insert(
        q.requested_slots.map((slot) => ({
          lead_id: leadId,
          conversation_id: conversation.id,
          status: "requested",
          starts_at: slot.starts_at,
          ends_at: slot.ends_at,
          timezone: payload.timezone ?? null,
          requested_text: slot.raw_text,
          ai_confidence: slot.confidence,
        })),
      )
      .select("id");
    if (apptError) {
      console.error("appointment insert failed", apptError);
      warnings.push("Requested appointment times could not be saved");
    }
    appointmentIds = appts?.map((a) => a.id) ?? [];
  }

  // 5. Alert by email on hot leads (best-effort; never fails the request).
  if (q.temperature === "hot") {
    await sendHotLeadAlert({
      leadId,
      name: payload.name,
      score: q.score,
      summary: q.summary,
      intent: q.intent,
    });
  }

  return {
    status: warnings.length > 0 ? 202 : 201,
    body: {
      lead_id: leadId,
      conversation_id: conversation.id,
      appointment_ids: appointmentIds,
      qualification: q,
      ...(warnings.length > 0 ? { warnings } : {}),
    },
  };
}
