import "server-only";
// The Sellbird sync endpoint (POST /api/sync/sellbird), server-only.
//
// scripts/sync_sellbird.py runs next to a client's Sellbird install and posts
// that client's daily numbers and meetings here. Each client has one sync
// token (created on /dashboard/clients); only its SHA-256 hash is stored.
//
// - The client is taken only from the token row. A client_id or client_slug
//   in the body is ignored (zod strips unknown keys).
// - Order: rate limit by IP, token, rate limit by token, body size, body
//   shape, writes. Nothing is read from the body before the token checks out.
// - Both limits fail closed: if the limiter's store is down, nothing syncs.
// - The writes aren't one transaction. Each is idempotent, so a failed sync
//   is put right by the next one.
// - "inbox" (replies waiting, for JKM HQ) is accepted ONLY when the token's
//   client is JKM's internal client: then it is validated (400 if bad) and
//   upserted into hq_inbox_snapshot. For any other client it is ignored
//   completely: not validated, not written, no error.
//
// Side effects are passed in so this can be tested without a request.

import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hashSyncToken } from "@/lib/admin-clients";
import { clientIpFromHeaders, rateLimit, RATE_LIMITS, type RateLimitStore } from "@/lib/rate-limit";

export interface SyncDeps {
  /** The service-role client. Only called once a request has a bearer token. */
  db: () => Pick<SupabaseClient, "from">;
  limiter?: RateLimitStore;
  now?: () => Date;
}

export const SYNC_BODY_LIMIT = 256 * 1024;
export const SYNC_MAX_DAYS = 400;
export const SYNC_MAX_MEETINGS = 500;
/** Meetings at or after this many days ago, or with no time, are the sync's to replace. */
export const SYNC_MEETING_WINDOW_DAYS = 90;
export const MEETING_STATUSES = ["booked", "held", "no_show", "cancelled", "rescheduled"] as const;

const DAY_MS = 24 * 60 * 60 * 1000;
const COUNT_MAX = 1_000_000;
const DELETE_CHUNK = 100;

const Count = z.number().int().min(0).max(COUNT_MAX);
const Day = z.string().refine((s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(s); // rejects 2026-02-30
}, "not a YYYY-MM-DD date");

const DayStats = z.object({
  day: Day,
  sent: Count,
  replies: Count,
  positive_replies: Count,
  meetings_booked: Count,
  bounces: Count,
  opt_outs: Count,
});

const Meeting = z.object({
  source_id: z.string().regex(/^[A-Za-z0-9_.:-]{1,100}$/),
  company: z.string().max(200),
  contact_name: z.string().max(200),
  meeting_at: z.iso.datetime({ offset: true }).nullable(),
  status: z.enum(MEETING_STATUSES),
});

/** The body schema. `today` is the current UTC date, YYYY-MM-DD. */
export function syncPayloadSchema(today: string) {
  const oldest = new Date(Date.parse(`${today}T00:00:00Z`) - SYNC_MAX_DAYS * DAY_MS).toISOString().slice(0, 10);
  return z.object({
    days: z
      .array(DayStats.refine((d) => d.day <= today, "day is in the future").refine((d) => d.day >= oldest, "day is too old"))
      .max(SYNC_MAX_DAYS)
      .refine((days) => new Set(days.map((d) => d.day)).size === days.length, "duplicate day"),
    meetings: z
      .array(Meeting)
      .max(SYNC_MAX_MEETINGS)
      .refine((ms) => new Set(ms.map((m) => m.source_id)).size === ms.length, "duplicate source_id"),
    // Checked with inboxSchema only for the internal client; see handleSellbirdSync.
    inbox: z.unknown().optional(),
  });
}

/** Replies waiting in JKM's own Sellbird: a count and one timestamp, nothing else. */
export function inboxSchema(now: Date) {
  const latest = now.getTime() + 5 * 60_000; // allow a little clock skew
  return z
    .object({
      waiting: Count,
      oldest_waiting_at: z.iso
        .datetime({ offset: true })
        .refine((s) => Date.parse(s) <= latest, "in the future")
        .nullable(),
    })
    .strict();
}

export type InboxSnapshot = z.infer<ReturnType<typeof inboxSchema>>;

export type SyncPayload = z.infer<ReturnType<typeof syncPayloadSchema>>;

const NO_STORE = { "Cache-Control": "no-store" };
const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
const unauthorized = () => new Response(null, { status: 401, headers: { ...NO_STORE, "WWW-Authenticate": "Bearer" } });
const tooMany = (retryAfterSeconds: number) =>
  json({ error: "Too many requests" }, 429, { "Retry-After": String(retryAfterSeconds) });

// Logs what went wrong without the token or payload.
function logError(context: string, error: unknown) {
  const e = (error ?? {}) as { name?: string; code?: string; message?: string };
  console.error(context, [e.name, e.code, e.message].filter(Boolean).join(" ") || String(error));
}

function bearerToken(header: string | null): string | null {
  const match = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(header?.trim() ?? "");
  return match ? match[1] : null;
}

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The body as text, or null once it passes `limit` bytes (stops reading there). */
async function readLimited(req: Request, limit: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function handleSellbirdSync(req: Request, deps: SyncDeps): Promise<Response> {
  const now = (deps.now ?? (() => new Date()))();

  // Limit before auth so floods of made-up tokens are throttled too.
  const ipLimit = await rateLimit("sync-ip", clientIpFromHeaders(req.headers), RATE_LIMITS.syncPerIp, deps.limiter);
  if (!ipLimit.ok) return tooMany(ipLimit.retryAfterSeconds);

  const token = bearerToken(req.headers.get("authorization"));
  if (!token) return unauthorized();
  const tokenHash = hashSyncToken(token);

  const db = deps.db();
  const { data: row, error: lookupError } = await db
    .from("client_sync_tokens")
    .select("client_id, token_hash")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (lookupError) {
    logError("sync: token lookup failed", lookupError);
    return json({ error: "Internal error" }, 500);
  }
  const found = row as { client_id?: unknown; token_hash?: unknown } | null;
  if (!found || typeof found.token_hash !== "string" || !sameHash(found.token_hash, tokenHash)) return unauthorized();
  const clientId = z.uuid().safeParse(found.client_id);
  if (!clientId.success) return unauthorized();

  const tokenLimit = await rateLimit("sync-token", tokenHash, RATE_LIMITS.syncPerToken, deps.limiter);
  if (!tokenLimit.ok) return tooMany(tokenLimit.retryAfterSeconds);

  const text = await readLimited(req, SYNC_BODY_LIMIT);
  if (text === null) return json({ error: "Body too large" }, 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "Body must be valid JSON" }, 400);
  }
  const parsed = syncPayloadSchema(now.toISOString().slice(0, 10)).safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message }));
    return json({ error: "Invalid payload", issues }, 400);
  }

  // The inbox snapshot belongs to JKM's internal client only. The flag is read
  // from the database for the token's client, never from the body.
  let inbox: InboxSnapshot | null = null;
  if (parsed.data.inbox !== undefined) {
    const { data: owner, error: ownerError } = await db.from("clients").select("internal").eq("id", clientId.data).maybeSingle();
    if (ownerError) {
      logError("sync: client lookup failed", ownerError);
      return json({ error: "Internal error" }, 500);
    }
    if ((owner as { internal?: unknown } | null)?.internal === true) {
      const checked = inboxSchema(now).safeParse(parsed.data.inbox);
      if (!checked.success) {
        const issues = checked.error.issues.slice(0, 20).map((i) => ({ path: ["inbox", ...i.path].join("."), message: i.message }));
        return json({ error: "Invalid payload", issues }, 400);
      }
      inbox = checked.data;
    }
  }

  try {
    await writeSync(db, clientId.data, parsed.data, now);
    if (inbox) await writeInbox(db, clientId.data, inbox, now);
  } catch (err) {
    logError("sync: write failed", err);
    return json({ error: "Internal error" }, 500);
  }
  return json({ ok: true, days: parsed.data.days.length, meetings: parsed.data.meetings.length, ...(inbox ? { inbox: true } : {}) }, 200);
}

/** Upserts JKM's replies-waiting snapshot. Only called for the internal client. */
export async function writeInbox(db: Pick<SupabaseClient, "from">, clientId: string, inbox: InboxSnapshot, now: Date) {
  await check(
    "inbox upsert",
    db
      .from("hq_inbox_snapshot")
      .upsert(
        { client_id: clientId, waiting: inbox.waiting, oldest_waiting_at: inbox.oldest_waiting_at, synced_at: now.toISOString() },
        { onConflict: "client_id" },
      ),
  );
}

async function check<T extends { error: unknown }>(step: string, query: PromiseLike<T>): Promise<T> {
  const result = await query;
  if (result.error) throw Object.assign(new Error(`${step} failed`), { cause: result.error, code: (result.error as { code?: string }).code });
  return result;
}

/** Upserts the stats and meetings, removes meetings Sellbird no longer has, stamps the token. */
export async function writeSync(db: Pick<SupabaseClient, "from">, clientId: string, payload: SyncPayload, now: Date) {
  const syncedAt = now.toISOString();

  if (payload.days.length > 0) {
    const rows = payload.days.map((d) => ({
      client_id: clientId,
      day: d.day,
      sent: d.sent,
      delivered: Math.max(0, d.sent - d.bounces),
      replies: d.replies,
      positive_replies: d.positive_replies,
      meetings_booked: d.meetings_booked,
      bounces: d.bounces,
      opt_outs: d.opt_outs,
      synced_at: syncedAt,
    }));
    await check("stats upsert", db.from("campaign_stats_daily").upsert(rows, { onConflict: "client_id,day" }));
  }

  if (payload.meetings.length > 0) {
    const rows = payload.meetings.map((m) => ({ client_id: clientId, ...m }));
    await check("meetings upsert", db.from("client_meetings").upsert(rows, { onConflict: "client_id,source_id" }));
  }

  // The window the script sends in full: the last 90 days and everything
  // upcoming, plus meetings with no time that were first synced in that span.
  const cutoff = new Date(now.getTime() - SYNC_MEETING_WINDOW_DAYS * DAY_MS).toISOString();
  const { data: existing } = await check(
    "meetings window read",
    db
      .from("client_meetings")
      .select("id, source_id")
      .eq("client_id", clientId)
      .or(`meeting_at.gte.${cutoff},and(meeting_at.is.null,created_at.gte.${cutoff})`),
  );
  const sent = new Set(payload.meetings.map((m) => m.source_id));
  const stale = ((existing ?? []) as { id: string; source_id: string }[]).filter((m) => !sent.has(m.source_id)).map((m) => m.id);
  for (let i = 0; i < stale.length; i += DELETE_CHUNK) {
    await check(
      "meetings delete",
      db.from("client_meetings").delete().eq("client_id", clientId).in("id", stale.slice(i, i + DELETE_CHUNK)),
    );
  }

  await check("token stamp", db.from("client_sync_tokens").update({ last_used_at: syncedAt }).eq("client_id", clientId));
}
