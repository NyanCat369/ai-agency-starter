"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isAllowedDashboardEmail, safeDashboardRedirect } from "@/lib/dashboard-auth";
import { supabaseAccessBlocked } from "@/lib/deployment-guard";
import { clientIpFromHeaders, rateLimitAll, RATE_LIMITS } from "@/lib/rate-limit";
import { createSupabaseAuthClient, getSupabaseAuthConfig } from "@/lib/supabase-auth";

export type LoginState = { error?: "invalid" | "rate_limited" | "config" | "server" | "preview" };

const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  password: z.string().min(1).max(512),
  next: z.string().optional(),
});

export async function signIn(_prev: LoginState, form: FormData): Promise<LoginState> {
  // Before rate limiting or any Supabase call.
  if (supabaseAccessBlocked()) return { error: "preview" };
  if (!getSupabaseAuthConfig()) return { error: "config" };

  const parsed = LoginSchema.safeParse({
    email: form.get("email"),
    password: form.get("password"),
    next: form.get("next") ?? undefined,
  });
  if (!parsed.success) return { error: "invalid" };
  const { email, password, next } = parsed.data;

  const limit = await rateLimitAll([
    { name: "login-ip", identifier: clientIpFromHeaders(await headers()), rule: RATE_LIMITS.loginPerIp },
    { name: "login-email", identifier: email, rule: RATE_LIMITS.loginPerEmail },
  ]);
  if (!limit.ok) return { error: "rate_limited" };

  // Non-allowlisted emails get the same response as a wrong password, and
  // never reach Supabase, so the allowlist can't be probed.
  if (!isAllowedDashboardEmail(email)) return { error: "invalid" };

  try {
    const supabase = await createSupabaseAuthClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: "invalid" };
  } catch (err) {
    console.error("dashboard sign-in failed", err);
    return { error: "server" };
  }
  redirect(safeDashboardRedirect(next));
}

export async function signOut(): Promise<void> {
  if (getSupabaseAuthConfig()) {
    try {
      await (await createSupabaseAuthClient()).auth.signOut();
    } catch (err) {
      console.error("dashboard sign-out failed", err);
    }
  }
  redirect("/login");
}
