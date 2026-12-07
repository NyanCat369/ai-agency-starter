import "server-only";
// Client portal magic-link sign-in (server-only). The logic lives here, with
// its side effects passed in, so it can be tested without a request context;
// app/portal/login/actions.ts and app/auth/confirm/route.ts are thin wrappers.
//
// Never reveals whether an address has an account: every accepted request gets
// the same "sent" state, whether a link was sent, the address is unknown, it
// belongs to an admin, or Supabase failed.

import { z } from "zod";
import { isAllowedDashboardEmail, parseAllowedEmails } from "@/lib/dashboard-auth";
import { RATE_LIMITS, rateLimitAll, type RateLimitStore } from "@/lib/rate-limit";
import { PORTAL_HOME, PORTAL_LOGIN, safePortalRedirect } from "@/lib/portal-auth";

export const PORTAL_LINK_SENT_MESSAGE = "If that address has access, a sign-in link is on its way.";

export type PortalLinkState =
  | { status: "idle"; error?: "preview" | "config" }
  | { status: "sent"; message: typeof PORTAL_LINK_SENT_MESSAGE }
  | { status: "error"; error: "invalid_email" | "rate_limited" | "preview" | "config" };

const SENT = { status: "sent", message: PORTAL_LINK_SENT_MESSAGE } as const;

const EmailSchema = z.string().trim().toLowerCase().email().max(320);

/**
 * The public origin magic links point back to, from SITE_URL. Must be https
 * (http is accepted only for localhost). Returns null if unset or invalid, and
 * sign-in then reports "config" rather than building a link from the Host header.
 */
export function portalSiteUrl(value: string | undefined = process.env.SITE_URL): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const local = url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
    if (url.protocol !== "https:" && !local) return null;
    if (url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export interface PortalLinkDeps {
  ip: string;
  siteUrl: string;
  /** Calls Supabase signInWithOtp. Errors are logged, never shown. */
  sendOtp: (email: string, emailRedirectTo: string) => Promise<{ error: unknown }>;
  allowed?: string[];
  store?: RateLimitStore;
}

/** Validates, rate-limits and (unless the address is an admin's) asks Supabase to email a sign-in link. */
export async function requestPortalLink(rawEmail: unknown, deps: PortalLinkDeps): Promise<PortalLinkState> {
  const parsed = EmailSchema.safeParse(rawEmail);
  if (!parsed.success) return { status: "error", error: "invalid_email" };
  const email = parsed.data;

  // Counted per IP and per address whether or not the address exists, and
  // fails closed if the limiter's store is down, like the dashboard login.
  const limit = await rateLimitAll(
    [
      { name: "portal-link-ip", identifier: deps.ip, rule: RATE_LIMITS.portalLinkPerIp },
      { name: "portal-link-email", identifier: email, rule: RATE_LIMITS.portalLinkPerEmail },
    ],
    deps.store,
  );
  if (!limit.ok) return { status: "error", error: "rate_limited" };

  // Admins sign in with a password at /login; a magic link must never be a way in.
  if (isAllowedDashboardEmail(email, deps.allowed ?? parseAllowedEmails())) return SENT;

  try {
    // shouldCreateUser: false is passed by the caller; unknown addresses make
    // Supabase return an error, which is logged and hidden like any other.
    const { error } = await deps.sendOtp(email, `${deps.siteUrl}/auth/confirm?next=${PORTAL_HOME}`);
    if (error) console.error("portal magic link not sent", describeError(error));
  } catch (err) {
    console.error("portal magic link request failed", describeError(err));
  }
  return SENT;
}

// Logs the error's name, status and message only, never the address.
function describeError(err: unknown): string {
  if (err && typeof err === "object") {
    const { name, status, code, message } = err as { name?: string; status?: number; code?: string; message?: string };
    return [name, status, code, message].filter(Boolean).join(" ");
  }
  return String(err);
}

export const LINK_EXPIRED = `${PORTAL_LOGIN}?error=link_expired`;

const TOKEN_HASH = /^[A-Za-z0-9_-]{8,512}$/;

/**
 * Verifies a magic-link token and returns where to send the browser next:
 * a safe /portal path on success, or the login page with link_expired.
 */
export async function confirmPortalLink(
  params: URLSearchParams,
  verifyOtp: (tokenHash: string) => Promise<{ error: unknown }>,
): Promise<string> {
  const tokenHash = params.get("token_hash");
  if (!tokenHash || !TOKEN_HASH.test(tokenHash) || params.get("type") !== "email") return LINK_EXPIRED;
  try {
    const { error } = await verifyOtp(tokenHash);
    if (error) {
      console.error("portal magic link rejected", describeError(error));
      return LINK_EXPIRED;
    }
  } catch (err) {
    console.error("portal magic link verification failed", describeError(err));
    return LINK_EXPIRED;
  }
  return safePortalRedirect(params.get("next"));
}

/** Supabase session cookies (sb-<ref>-auth-token, its .0/.1 chunks and the PKCE verifier). */
export function supabaseSessionCookieNames(names: string[]): string[] {
  return names.filter((name) => /^sb-[A-Za-z0-9-]+-auth-token(-code-verifier)?(\.\d+)?$/.test(name));
}
