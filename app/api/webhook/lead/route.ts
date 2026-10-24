import { timingSafeEqual } from "node:crypto";
import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { LeadQualificationError, qualifyLead } from "@/lib/ai-qualifier";
import { sendHotLeadAlert } from "@/lib/lead-alert";
import { getSupabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LeadPayloadSchema = z.object({
  external_id: z.string().min(1).optional(),
  source: z.string().min(1).default("webhook"),
  channel: z.enum(["web", "sms", "email", "whatsapp", "voice"]).default("web"),
  name: z.string().optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  company: z.string().optional(),
  timezone: z.string().min(1).optional().default("Europe/Ljubljana"),
  message: z.string().min(1, "message is required").max(20000),
});

export type LeadPayload = z.infer<typeof LeadPayloadSchema>;

type TallyField = {
  key?: string;
  label?: string;
  type?: string;
  value?: unknown;
  options?: { id: string; text: string }[];
};

// Tally fields are matched case-insensitively by label, so form questions can be
// worded freely ("Full name", "Your email", ...). If no label matches, fall back
// to the Tally field type. Timezone is optional; the schema supplies a default.
const TALLY_FIELD_MATCHERS: Record<
  "name" | "email" | "timezone" | "message",
  { label: RegExp; type?: string }
> = {
  name: { label: /^(?!.*company).*name/i },
  email: { label: /e-?mail/i, type: "INPUT_EMAIL" },
  timezone: { label: /time\s*zone/i },
  message: { label: /message|question|details|comment/i, type: "TEXTAREA" },
};

function tallyFieldValue(field: TallyField): string | undefined {
  const { value, options } = field;
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number") return String(value);
  // Dropdown / multiple-choice values are arrays of option ids.
  if (Array.isArray(value)) {
    const text = value
      .map((v) => options?.find((o) => o.id === v)?.text ?? String(v))
      .join(", ");
    return text || undefined;
  }
  return undefined;
}

// Flattens a Tally webhook submission into the LeadPayload shape; any other
// body is passed through unchanged.
function parseIncomingBody(body: unknown): unknown {
  if (!body || typeof body !== "object") return body;
  const data = (body as { data?: { fields?: unknown; responseId?: string } }).data;
  if (!data) return body;

  const fields = Array.isArray(data.fields) ? (data.fields as TallyField[]) : [];
  const flat: Record<string, string> = { source: "tally" };
  if (data.responseId) flat.external_id = data.responseId;

  for (const [key, matcher] of Object.entries(TALLY_FIELD_MATCHERS)) {
    const field =
      fields.find((f) => f.label && matcher.label.test(f.label)) ??
      (matcher.type ? fields.find((f) => f.type === matcher.type) : undefined);
    const value = field && tallyFieldValue(field);
    if (value) flat[key] = value;
  }
  return flat;
}

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret) {
    // Allow unauthenticated calls only during local development.
    return process.env.NODE_ENV !== "production";
  }
  const provided = req.headers.get("x-webhook-secret") ?? "";
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be valid JSON" }, { status: 400 });
  }

  const parsed = LeadPayloadSchema.safeParse(parseIncomingBody(body));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid payload", issues: parsed.error.issues },
      { status: 422 },
    );
  }
  const payload = parsed.data;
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
    raw_payload: body as Record<string, unknown>,
  };
  const leadQuery = payload.external_id
    ? supabase.from("leads").upsert(leadRow, { onConflict: "source,external_id" })
    : supabase.from("leads").insert(leadRow);
  const { data: lead, error: leadError } = await leadQuery.select("id").single();
  if (leadError || !lead) {
    console.error("lead insert failed", leadError);
    return NextResponse.json({ error: "Failed to store lead" }, { status: 500 });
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
    return NextResponse.json({ error: "Failed to store conversation" }, { status: 500 });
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
    return NextResponse.json(
      { lead_id: lead.id, conversation_id: conversation.id, qualified: null, error: message },
      { status: 202 },
    );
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

  return NextResponse.json(
    {
      lead_id: lead.id,
      conversation_id: conversation.id,
      appointment_ids: appointmentIds,
      qualification: q,
    },
    { status: 201 },
  );
}
