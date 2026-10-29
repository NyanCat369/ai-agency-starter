// Tally webhook payload parsing. Kept free of imports so it can be unit-tested.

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
export function parseIncomingBody(body: unknown): unknown {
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
