"use server";

import { revalidatePath } from "next/cache";
import { rotateInternalSyncToken, type AdminActionState, type AdminDeps } from "@/lib/admin-clients";
import { saveFxRates, type HqActionDeps, type HqActionState } from "@/lib/hq-actions";
import { getSupabaseAdmin } from "@/lib/supabase";
import { requireDashboardUser } from "@/lib/supabase-auth";

// The operation calls requireDashboardUser() before anything else and only
// then creates the service-role client (see lib/admin-clients.ts). A page-level
// check doesn't protect actions, which can be called directly.
const ADMIN: AdminDeps = { requireAdmin: requireDashboardUser, db: getSupabaseAdmin };
const HQ: HqActionDeps = { requireAdmin: requireDashboardUser, db: getSupabaseAdmin };

// Takes no input (not even the previous state): the internal client is
// looked up on the server.
export async function rotateInternalSyncTokenAction(): Promise<AdminActionState> {
  const result = await rotateInternalSyncToken(ADMIN);
  if (result.status === "ok") revalidatePath("/dashboard/settings");
  return result;
}

export async function saveFxRatesAction(_prev: HqActionState, form: FormData): Promise<HqActionState> {
  const result = await saveFxRates(HQ, form);
  if (result.status === "ok") {
    revalidatePath("/dashboard/settings");
    revalidatePath("/dashboard");
  }
  return result;
}
