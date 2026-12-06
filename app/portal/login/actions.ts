"use server";

import { cookies, headers } from "next/headers";
import { supabaseAccessBlocked } from "@/lib/deployment-guard";
import { portalSiteUrl, requestPortalLink, supabaseSessionCookieNames, type PortalLinkState } from "@/lib/portal-login";
import { clientIpFromHeaders } from "@/lib/rate-limit";
import { createSupabaseAuthClient, getSupabaseAuthConfig } from "@/lib/supabase-auth";

export async function requestMagicLink(_prev: PortalLinkState, form: FormData): Promise<PortalLinkState> {
  // Before rate limiting or any Supabase call.
  if (supabaseAccessBlocked()) return { status: "error", error: "preview" };
  const siteUrl = portalSiteUrl();
  if (!getSupabaseAuthConfig() || !siteUrl) return { status: "error", error: "config" };

  return requestPortalLink(form.get("email"), {
    ip: clientIpFromHeaders(await headers()),
    siteUrl,
    sendOtp: async (email, emailRedirectTo) => {
      const supabase = await createSupabaseAuthClient();
      return supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo } });
    },
  });
}

/**
 * Deletes any Supabase session cookies left in the browser. Called from the
 * login page when it opens with ?error=no_access: requirePortalUser() has
 * already revoked that session, but a Server Component can't clear cookies,
 * so the cookie is removed here. No Supabase call is made.
 */
export async function clearStaleSession(): Promise<void> {
  const cookieStore = await cookies();
  for (const name of supabaseSessionCookieNames(cookieStore.getAll().map((c) => c.name))) {
    cookieStore.delete(name);
  }
}
