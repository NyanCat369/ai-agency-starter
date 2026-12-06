"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PORTAL_LOGIN } from "@/lib/portal-auth";
import { supabaseSessionCookieNames } from "@/lib/portal-login";
import { createSupabaseAuthClient, getSupabaseAuthConfig } from "@/lib/supabase-auth";

/** Signs the portal user out on this device and returns to the portal login. */
export async function signOutPortal(): Promise<void> {
  if (getSupabaseAuthConfig()) {
    try {
      await (await createSupabaseAuthClient()).auth.signOut({ scope: "local" });
    } catch (err) {
      console.error("portal sign-out failed", err);
    }
  }
  // signOut keeps the cookie if Supabase can't be reached, so remove it here too.
  const cookieStore = await cookies();
  for (const name of supabaseSessionCookieNames(cookieStore.getAll().map((c) => c.name))) {
    cookieStore.delete(name);
  }
  redirect(PORTAL_LOGIN);
}
