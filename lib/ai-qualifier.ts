import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { leadIngestionBlocked, PREVIEW_INTAKE_ERROR } from "@/lib/deployment-guard";
import { getDefaultTimezone, getOutputLanguage, type OutputLanguage } from "@/lib/locale";

const MODEL = "claude-opus-5-5";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export const RequestedSlotSchema = z.object({
  starts_at: z
    .string()
    .nullable()
    .describe("ISO 8601 start with UTC offset, or null if the lead gave no resolvable time"),
  ends_at: z
    .string()
    .nullable()
    .describe("ISO 8601 end with UTC offset, or null if no end/duration is implied"),
  raw_text: z.string().describe("The lead's exact wording for this time preference"),
  confidence: z.number().describe("0-1 confidence that starts_at matches what the lead meant"),
});

export const QualificationSchema = z.object({
  is_qualified: z.boolean(),
  temperature: z.enum(["hot", "warm", "cold"]),
  score: z.number().int().describe("0-100 lead quality score"),
  intent: z.string().describe("One short sentence in the output language: what the lead wants"),
  service_interest: z.string().nullable(),
  budget: z.string().nullable().describe("Budget as stated by the lead, or null"),
  urgency: z.enum(["immediate", "this_week", "this_month", "exploring", "unknown"]),
  wants_appointment: z.boolean(),
  requested_slots: z.array(RequestedSlotSchema),
  disqualification_reason: z.string().nullable(),
  summary: z.string().describe("2-3 sentence summary for the sales team, in the output language"),
  suggested_reply: z.string().describe("A friendly reply to send the lead next, in the output language"),
});

export type Qualification = z.infer<typeof QualificationSchema>;
export type RequestedSlot = z.infer<typeof RequestedSlotSchema>;

export interface QualifyLeadInput {
  message: string;
  name?: string | null;
  company?: string | null;
  /** IANA timezone of the lead, used to resolve "tomorrow at 3pm" etc. */
  timezone?: string | null;
  /** Reference "now" for resolving relative dates. Defaults to the current time. */
  now?: Date;
  /** Optional description of the business the agency is booking for. */
  businessContext?: string;
  /** Language for intent, summary and suggested_reply. Defaults to AI_OUTPUT_LANGUAGE (en-GB). */
  language?: OutputLanguage;
}

export interface QualifyLeadResult {
  qualification: Qualification;
  model: string;
  usage: { input_tokens: number; output_tokens: number };
}

export class LeadQualificationError extends Error {}

const SYSTEM_PROMPT = `You are the intake assistant for an appointment-booking agency. You read inbound lead messages, decide whether the lead is worth a sales conversation, and extract any meeting times they asked for.

Qualification guidance:
- hot: clear need, fits the business, ready to talk soon or names a budget.
- warm: real interest but vague on timing, scope, or budget.
- cold: early research, very low fit, or minimal detail.
- Mark is_qualified false only for spam, wrong-fit requests, job seekers, vendors pitching services, or abusive messages, and say why in disqualification_reason.

Date extraction:
- Resolve relative expressions ("tomorrow", "next Tuesday afternoon") against the reference time and timezone given in the message.
- Output ISO 8601 timestamps with an explicit UTC offset for the lead's timezone.
- For vague windows ("afternoon", "morning"), pick a reasonable start (afternoon = 14:00, morning = 10:00, evening = 17:00) and lower confidence accordingly.
- Default meeting length is 30 minutes when the lead implies a time but no duration.
- If the lead mentions no time at all, return an empty requested_slots array. Never invent a time the lead did not suggest.

The suggested_reply should be short, warm, and move toward booking: confirm a proposed time if there is one, or offer to schedule if there isn't.`;

const OUTPUT_LANGUAGE_RULES: Record<OutputLanguage, string> = {
  "en-GB": `- Write intent, summary, and suggested_reply in clear, professional British English, whatever language the lead wrote in. Use UK spelling and usage (e.g. "organise", "prioritise", "diary") and a courteous, plain business tone without hype.
- In suggested_reply, write dates and times the UK way (e.g. "Tuesday 14 October at 14:00") and say "UK time" when the time zone matters.`,
  sl: `- Write intent, summary, and suggested_reply in natural, professional Slovenian, whatever language the lead wrote in. Use correct diacritics (č, š, ž) and idiomatic phrasing a native speaker would use in business correspondence, not a word-for-word translation from English.
- In suggested_reply, address the lead formally (vikanje) and write times and dates the Slovenian way (e.g. "v torek, 14. 10., ob 14.00").`,
};

function systemPrompt(language: OutputLanguage): string {
  return `${SYSTEM_PROMPT}

Output language:
${OUTPUT_LANGUAGE_RULES[language]}
- Keep JSON keys and enum values (temperature, urgency) exactly as defined in the schema, in English.
- Judge is_qualified, score, and temperature on the substance of the lead's message only; the output language must not change them.`;
}

/**
 * Qualify an inbound lead message and extract any requested appointment times.
 */
export async function qualifyLead(input: QualifyLeadInput): Promise<QualifyLeadResult> {
  if (leadIngestionBlocked()) throw new LeadQualificationError(PREVIEW_INTAKE_ERROR);
  const now = input.now ?? new Date();
  const timezone = input.timezone || getDefaultTimezone();
  const language = input.language ?? getOutputLanguage();

  const context = [
    `Reference time (UTC): ${now.toISOString()}`,
    `Lead timezone: ${timezone}`,
    input.name ? `Lead name: ${input.name}` : null,
    input.company ? `Company: ${input.company}` : null,
    input.businessContext ? `Business we book for: ${input.businessContext}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: {
      effort: "low",
      format: betaZodOutputFormat(QualificationSchema),
    },
    system: systemPrompt(language),
    messages: [
      {
        role: "user",
        content: `${context}\n\n<lead_message>\n${input.message}\n</lead_message>`,
      },
    ],
  });

  if (response.stop_reason === "refusal") {
    throw new LeadQualificationError(
      `Model declined to qualify lead (${response.stop_details?.category ?? "unknown"})`,
    );
  }
  if (response.stop_reason === "max_tokens") {
    throw new LeadQualificationError("Qualification output was truncated");
  }
  if (!response.parsed_output) {
    throw new LeadQualificationError("Model returned no parseable qualification");
  }

  const qualification = response.parsed_output;
  qualification.score = Math.max(0, Math.min(100, qualification.score));
  qualification.requested_slots = qualification.requested_slots.map((slot) => ({
    ...slot,
    confidence: Math.max(0, Math.min(1, slot.confidence)),
  }));

  return {
    qualification,
    model: response.model,
    usage: {
      input_tokens: response.usage.input_tokens,
      output_tokens: response.usage.output_tokens,
    },
  };
}
