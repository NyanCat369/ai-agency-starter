import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ingestLead, LeadPayloadSchema } from "@/lib/lead-intake";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  const result = await ingestLead(parsed.data, body);
  return NextResponse.json(result.body, { status: result.status });
}
