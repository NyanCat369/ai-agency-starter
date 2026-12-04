// The lead webhook (/api/webhook/lead) is off unless ENABLE_LEAD_WEBHOOK is
// exactly "true", in every environment including local development. Server-only
// (no NEXT_PUBLIC_ prefix), read per request, so no rebuild is needed to change it.
export function leadWebhookEnabled(value: string | undefined = process.env.ENABLE_LEAD_WEBHOOK): boolean {
  return value === "true";
}
