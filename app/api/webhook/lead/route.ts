import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { leadIngestionBlocked, PREVIEW_INTAKE_ERROR } from "@/lib/deployment-guard";
import { ingestLead, LeadPayloadSchema } from "@/lib/lead-intake";
import { leadWebhookEnabled } from "@/lib/lead-webhook";
import { clientIpFromHeaders, rateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { parseIncomingBody } from "@/lib/tally";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  // Off unless ENABLE_LEAD_WEBHOOK=true: the route behaves as if it didn't exist.
  if (!leadWebhookEnabled()) return new NextResponse(null, { status: 404 });

  // Before anything else, including the rate limiter (which writes to Redis).
  if (leadIngestionBlocked()) {
    return NextResponse.json({ error: PREVIEW_INTAKE_ERROR }, { status: 503 });
  }

  // Limit before auth so unauthenticated floods are throttled too.
  const limit = await rateLimit("webhook-ip", clientIpFromHeaders(req.headers), RATE_LIMITS.webhookPerIp);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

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

  try {
    const result = await ingestLead(parsed.data, body);
    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    console.error("webhook lead ingest failed", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
