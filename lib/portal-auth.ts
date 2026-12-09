import "server-only";
// Client portal access (server-only).
//
// Everything here uses the signed-in user's own session (anon key, cookies),
// so Row Level Security applies to every read. Never import lib/supabase.ts
// (the service-role client) into portal code; tests/portal-isolation.test.ts
// enforces that.
//
// The client is always derived from the user's client_members row. Nothing
// here accepts a client id from the URL, a form or a function argument.

import { cache } from "react";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAllowedDashboardEmail, parseAllowedEmails } from "@/lib/dashboard-auth";
import { supabaseAccessBlocked } from "@/lib/deployment-guard";
import { createSupabaseAuthClient, getSupabaseAuthConfig } from "@/lib/supabase-auth";

export interface PortalUser {
  userId: string;
  email: string;
  clientId: string;
  clientName: string;
  clientSlug: string;
}

export const PORTAL_HOME = "/portal";
export const PORTAL_LOGIN = "/portal/login";

/** The parts of a Supabase client the portal check uses (a session client in production). */
export type PortalSessionClient = Pick<SupabaseClient, "auth" | "from">;

/**
 * Resolves the signed-in portal user from a session client, or redirects.
 * Exported for tests; pages call requirePortalUser().
 *
 * Order matters: admins are sent to /dashboard before the membership check,
 * so an admin (who has no membership) is never signed out by visiting /portal.
 */
export async function resolvePortalUser(
  supabase: PortalSessionClient,
  allowed: string[] = parseAllowedEmails(),
): Promise<PortalUser> {
  // getUser() verifies the session with Supabase Auth rather than trusting the cookie.
  const { data, error } = await supabase.auth.getUser();
  const user = data?.user;
  if (error || !user) redirect(PORTAL_LOGIN);

  if (isAllowedDashboardEmail(user.email, allowed)) redirect("/dashboard");

  // RLS limits client_members to the user's own row and clients to their own client.
  const membership = await supabase.from("client_members").select("client_id").eq("user_id", user.id).maybeSingle();
  if (membership.error) throw new Error("portal membership lookup failed");
  const clientId: string | undefined = membership.data?.client_id;

  let client: { id: string; name: string; slug: string; active: boolean; internal?: boolean } | null = null;
  if (clientId) {
    const result = await supabase.from("clients").select("id, name, slug, active, internal").eq("id", clientId).maybeSingle();
    if (result.error) throw new Error("portal client lookup failed");
    client = result.data;
  }

  // JKM's internal client is never a portal client (the database already
  // refuses such memberships; this is the third layer).
  if (!client || client.active !== true || client.internal !== false || !user.email) {
    // Revokes the session with Supabase. During a Server Component render the
    // cookie itself can't be cleared (Next.js only sets cookies in Server
    // Functions and Route Handlers), but the revoked session can't be refreshed
    // and RLS returns nothing for a user without a membership.
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.error("portal sign-out failed", err);
    }
    redirect(`${PORTAL_LOGIN}?error=no_access`);
  }

  return { userId: user.id, email: user.email, clientId: client.id, clientName: client.name, clientSlug: client.slug };
}

/**
 * Returns the signed-in portal member and their client, or redirects.
 * Memoised per request, so a page and its data loaders share one check.
 */
export const requirePortalUser = cache(async (): Promise<PortalUser> => {
  if (supabaseAccessBlocked()) redirect(`${PORTAL_LOGIN}?error=preview`);
  if (!getSupabaseAuthConfig()) redirect(`${PORTAL_LOGIN}?error=config`);
  return resolvePortalUser(await createSupabaseAuthClient());
});

// Plain path segments only: no dots, percent-encoding, backslashes, colons,
// query strings or fragments, so nothing can turn it into another origin.
const PORTAL_PATH = /^\/portal(\/[A-Za-z0-9_-]+)*$/;

/** Only same-site /portal paths (never the login page itself) are accepted as post-login redirects. */
export function safePortalRedirect(next: string | null | undefined): string {
  if (typeof next !== "string" || next.length > 200 || !PORTAL_PATH.test(next)) return PORTAL_HOME;
  if (next === PORTAL_LOGIN || next.startsWith(`${PORTAL_LOGIN}/`)) return PORTAL_HOME;
  return next;
}
