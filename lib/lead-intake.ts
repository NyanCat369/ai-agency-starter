import { revalidatePath } from "next/cache";
import { z } from "zod";
import { LeadQualificationError, qualifyLead } from "@/lib/ai-qualifier";
import { sendHotLeadAlert } from "@/lib/lead-alert";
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

// Stores, qualifies and alerts on a validated lead. Shared by the webhook route
// and the landing-page form so both run the exact same pipeline.
export async function ingestLead(payload: LeadPayload, rawBody: unknown): Promise<IngestResult> {
  const supabase = getSupabaseAdmin();

  // 1. Store the lead (upsert when the source gives us a stable id).
  const leadRow = {
    external_id: payload.external_id ?? null,
    source: payload.source,
    full_name: payload.name ?? null,
    email: payload.email ?? null,
    phone: payload.phone ?? null,
    company: payload.company ?? null,
    timezone: payload.timezone ?? null,
    status: "qualifying" as const,
    raw_payload: rawBody as Record<string, unknown>,
  };
  const leadQuery = payload.external_id
    ? supabase.from("leads").upsert(leadRow, { onConflict: "source,external_id" })
    : supabase.from("leads").insert(leadRow);
  const { data: lead, error: leadError } = await leadQuery.select("id").single();
  if (leadError || !lead) {
    console.error("lead insert failed", leadError);
    return { status: 500, body: { error: "Failed to store lead" } };
  }
  revalidatePath("/dashboard");

  // 2. Open a conversation and log the inbound message.
  const { data: conversation, error: convError } = await supabase
    .from("conversations")
    .insert({ lead_id: lead.id, channel: payload.channel })
    .select("id")
    .single();
  if (convError || !conversation) {
    console.error("conversation insert failed", convError);
    return { status: 500, body: { error: "Failed to store conversation" } };
  }

  await supabase.from("messages").insert({
    conversation_id: conversation.id,
    role: "lead",
    content: payload.message,
  });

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
    await supabase.from("leads").update({ status: "new" }).eq("id", lead.id);
    const message = err instanceof LeadQualificationError ? err.message : "Qualification unavailable";
    return {
      status: 202,
      body: { lead_id: lead.id, conversation_id: conversation.id, qualified: null, error: message },
    };
  }

  const q = result.qualification;

  // 4. Persist qualification, the AI reply, and any requested appointments.
  await supabase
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
    .eq("id", lead.id);

  await supabase.from("messages").insert({
    conversation_id: conversation.id,
    role: "ai",
    content: q.suggested_reply,
    metadata: { model: result.model, usage: result.usage, qualification: q },
  });

  let appointmentIds: string[] = [];
  if (q.is_qualified && q.wants_appointment && q.requested_slots.length > 0) {
    const { data: appts, error: apptError } = await supabase
      .from("appointments")
      .insert(
        q.requested_slots.map((slot) => ({
          lead_id: lead.id,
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
    if (apptError) console.error("appointment insert failed", apptError);
    appointmentIds = appts?.map((a) => a.id) ?? [];
  }

  // 5. Alert by email on hot leads (best-effort; never fails the request).
  if (q.temperature === "hot") {
    await sendHotLeadAlert({
      leadId: lead.id,
      name: payload.name,
      score: q.score,
      summary: q.summary,
      intent: q.intent,
    });
  }

  return {
    status: 201,
    body: {
      lead_id: lead.id,
      conversation_id: conversation.id,
      appointment_ids: appointmentIds,
      qualification: q,
    },
  };
}
