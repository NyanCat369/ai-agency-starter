// Fixed-window rate limiting.
//
// Production: a persistent counter in Upstash Redis, called over its REST API
// with plain fetch (no extra dependency), so limits hold across every
// serverless instance. Configure UPSTASH_REDIS_REST_URL and
// UPSTASH_REDIS_REST_TOKEN.
//
// Without those variables (local dev, or a misconfigured deploy) it falls back
// to an in-memory counter per instance and logs a warning in production.
// Vercel previews always use the in-memory counter (lib/deployment-guard.ts),
// so they never write to a Redis database that production may share.
// If Redis is unreachable the request is allowed and the error is logged:
// losing a genuine lead is worse than briefly losing the limit. Rules marked
// failClosed (the login limits) block instead, so an outage can't be used to
// brute-force dashboard passwords.
//
// Identifiers (emails, IPs) are SHA-256 hashed before being used as keys, so
// no personal data is stored in Redis.

import { createHash } from "node:crypto";
import { isRestrictedDeployment } from "@/lib/deployment-guard";

export interface RateLimitRule {
  /** Maximum hits allowed per window. */
  limit: number;
  /** Window length in seconds. */
  windowSeconds: number;
  /** Block instead of allow when the store fails (used for login). Default: fail open. */
  failClosed?: boolean;
}

export interface RateLimitResult {
  ok: boolean;
  /** Hits counted in the current window, including this one. */
  count: number;
  /** Seconds until the window resets. */
  retryAfterSeconds: number;
}

export interface RateLimitStore {
  /** Atomically records one hit and returns the window's count and remaining TTL. */
  hit(key: string, windowSeconds: number): Promise<{ count: number; ttlSeconds: number }>;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  async hit(key: string, windowSeconds: number) {
    const now = this.now();
    let entry = this.windows.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowSeconds * 1000 };
      this.windows.set(key, entry);
    }
    entry.count += 1;
    if (this.windows.size > 10_000) this.prune(now);
    return { count: entry.count, ttlSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }

  private prune(now: number) {
    this.windows.forEach((entry, key) => {
      if (entry.resetAt <= now) this.windows.delete(key);
    });
  }
}

type UpstashReply = { result?: unknown; error?: string };

export class UpstashRateLimitStore implements RateLimitStore {
  private readonly url: string;
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;

  constructor(url: string, token: string, fetchImpl: typeof fetch = fetch) {
    this.url = url.replace(/\/+$/, "");
    this.token = token;
    this.fetchImpl = fetchImpl;
  }

  async hit(key: string, windowSeconds: number) {
    // SET NX starts the window with its expiry; INCR counts; TTL reports reset.
    // A pipeline runs the three commands in order in one round trip.
    const res = await this.fetchImpl(`${this.url}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify([
        ["SET", key, "0", "EX", String(windowSeconds), "NX"],
        ["INCR", key],
        ["TTL", key],
      ]),
      signal: AbortSignal.timeout(2000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Upstash responded ${res.status}`);
    const replies = (await res.json()) as UpstashReply[];
    const failed = replies.find((r) => r.error);
    if (failed) throw new Error(`Upstash error: ${failed.error}`);
    const count = Number(replies[1]?.result);
    const ttl = Number(replies[2]?.result);
    if (!Number.isFinite(count)) throw new Error("Upstash returned an invalid count");
    return { count, ttlSeconds: ttl > 0 ? ttl : windowSeconds };
  }
}

let defaultStore: RateLimitStore | null = null;
let warnedFallback = false;

function getDefaultStore(): RateLimitStore {
  if (defaultStore) return defaultStore;
  // Vercel previews keep their counters in memory, so they never write to a
  // Redis database that production may share.
  if (isRestrictedDeployment()) return (defaultStore = new MemoryRateLimitStore());
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    defaultStore = new UpstashRateLimitStore(url, token);
  } else {
    if (process.env.NODE_ENV === "production" && !warnedFallback) {
      warnedFallback = true;
      console.warn(
        "rate limit: UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN not set; using per-instance in-memory limits",
      );
    }
    defaultStore = new MemoryRateLimitStore();
  }
  return defaultStore;
}

export function hashIdentifier(value: string): string {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex").slice(0, 32);
}

/**
 * Records a hit for `identifier` under `name` and reports whether it is within `rule`.
 * Never throws: store failures are logged and the request is allowed, or
 * blocked if the rule is failClosed.
 */
export async function rateLimit(
  name: string,
  identifier: string,
  rule: RateLimitRule,
  store: RateLimitStore = getDefaultStore(),
): Promise<RateLimitResult> {
  const key = `rl:${name}:${hashIdentifier(identifier)}`;
  try {
    const { count, ttlSeconds } = await store.hit(key, rule.windowSeconds);
    return { ok: count <= rule.limit, count, retryAfterSeconds: ttlSeconds };
  } catch (err) {
    if (rule.failClosed) {
      console.error(`rate limit check failed for ${name}; blocking request`, err);
      return { ok: false, count: 0, retryAfterSeconds: rule.windowSeconds };
    }
    console.error(`rate limit check failed for ${name}; allowing request`, err);
    return { ok: true, count: 0, retryAfterSeconds: 0 };
  }
}

/** Runs several limits; the request is allowed only if every one passes. All are counted. */
export async function rateLimitAll(
  checks: { name: string; identifier: string | null | undefined; rule: RateLimitRule }[],
  store?: RateLimitStore,
): Promise<RateLimitResult> {
  const results = await Promise.all(
    checks
      .filter((c): c is typeof c & { identifier: string } => Boolean(c.identifier))
      .map((c) => rateLimit(c.name, c.identifier, c.rule, store)),
  );
  const blocked = results.filter((r) => !r.ok);
  if (blocked.length === 0) return { ok: true, count: 0, retryAfterSeconds: 0 };
  return { ok: false, count: 0, retryAfterSeconds: Math.max(...blocked.map((r) => r.retryAfterSeconds)) };
}

const firstEntry = (value: string | null) => value?.split(",")[0]?.trim() || undefined;

/**
 * Best-effort client IP from proxy headers. On Vercel, only the platform's
 * own x-vercel-forwarded-for and x-real-ip are used; x-forwarded-for is read
 * only off Vercel, where it can be spoofed, so the limits also key on email
 * where one exists.
 */
export function clientIpFromHeaders(
  headers: { get(name: string): string | null },
  onVercel: boolean = Boolean(process.env.VERCEL?.trim()),
): string {
  const ip = onVercel
    ? firstEntry(headers.get("x-vercel-forwarded-for")) ?? firstEntry(headers.get("x-real-ip"))
    : firstEntry(headers.get("x-forwarded-for")) ?? firstEntry(headers.get("x-real-ip"));
  return ip ?? "unknown";
}

/** Limits used by the app, in one place so they are easy to tune. */
export const RATE_LIMITS = {
  leadFormPerIp: { limit: 5, windowSeconds: 10 * 60 },
  leadFormPerEmail: { limit: 3, windowSeconds: 60 * 60 },
  webhookPerIp: { limit: 60, windowSeconds: 60 },
  loginPerIp: { limit: 10, windowSeconds: 15 * 60, failClosed: true },
  loginPerEmail: { limit: 5, windowSeconds: 15 * 60, failClosed: true },
  // Portal magic links: per address it also caps how many emails one inbox can be sent.
  portalLinkPerIp: { limit: 10, windowSeconds: 15 * 60, failClosed: true },
  portalLinkPerEmail: { limit: 3, windowSeconds: 60 * 60, failClosed: true },
  // Sellbird sync (/api/sync/sellbird): the script runs a few times a day.
  syncPerIp: { limit: 30, windowSeconds: 60, failClosed: true },
  syncPerToken: { limit: 20, windowSeconds: 60 * 60, failClosed: true },
} as const satisfies Record<string, RateLimitRule>;
