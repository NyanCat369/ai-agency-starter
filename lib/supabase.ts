import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { PREVIEW_DATABASE_ERROR, supabaseAccessBlocked } from "@/lib/deployment-guard";

let adminClient: SupabaseClient | null = null;

/**
 * Server-only Supabase client using the service-role key (bypasses RLS).
 * Never import this from a client component. Refuses to run on a Vercel
 * preview, so a preview can't reach the production database even if its
 * credentials are configured there by mistake.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (supabaseAccessBlocked()) throw new Error(PREVIEW_DATABASE_ERROR);
  if (adminClient) return adminClient;

  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  }

  adminClient = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return adminClient;
}
