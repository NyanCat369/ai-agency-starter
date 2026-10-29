// Supabase Auth for the dashboard (server-only).
//
// Sessions use the project's public anon/publishable key and live in cookies
// managed by @supabase/ssr. This key can only do what Row Level Security
// allows; lead data itself is still read with the service-role client in
// lib/supabase.ts, and only after requireDashboardUser() has passed.

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { isAllowedDashboardEmail } from "@/lib/dashboard-auth";
import { PREVIEW_DATABASE_ERROR, supabaseAccessBlocked } from "@/lib/deployment-guard";

// On a Vercel preview, sign-in is treated as not configured and every client
// constructor refuses to run (see lib/deployment-guard.ts).
export function getSupabaseAuthConfig(): { url: string; anonKey: string } | null {
  if (supabaseAccessBlocked()) return null;
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  return url && anonKey ? { url, anonKey } : null;
}

/** Cookie-backed Supabase client for server components and server actions. */
export async function createSupabaseAuthClient() {
  if (supabaseAccessBlocked()) throw new Error(PREVIEW_DATABASE_ERROR);
  const config = getSupabaseAuthConfig();
  if (!config) throw new Error("SUPABASE_URL and SUPABASE_ANON_KEY must be set for dashboard sign-in");
  const cookieStore = await cookies();
  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server components can't set cookies; the proxy refreshes the
          // session instead, so this is safe to ignore there.
        }
      },
    },
  });
}

/**
 * Returns the signed-in, allowlisted dashboard user or redirects to /login.
 * getUser() verifies the session with Supabase Auth rather than trusting the
 * cookie. Memoised per request, so the page and its data loaders share one check.
 */
export const requireDashboardUser = cache(async (): Promise<User> => {
  if (supabaseAccessBlocked()) redirect("/login?error=preview");
  if (!getSupabaseAuthConfig()) redirect("/login?error=config");
  const supabase = await createSupabaseAuthClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) redirect("/login");
  if (!isAllowedDashboardEmail(data.user.email)) redirect("/login?error=forbidden");
  return data.user;
});
