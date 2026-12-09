"use server";

import { revalidatePath } from "next/cache";
import { saveChecklistItem, type HqActionDeps, type HqActionState } from "@/lib/hq-actions";
import { getSupabaseAdmin } from "@/lib/supabase";
import { requireDashboardUser } from "@/lib/supabase-auth";

// The operation calls requireDashboardUser() before anything else and only
// then creates the service-role client (see lib/hq-actions.ts). A page-level
// check doesn't protect actions, which can be called directly.
const HQ: HqActionDeps = { requireAdmin: requireDashboardUser, db: getSupabaseAdmin };

export async function saveChecklistItemAction(_prev: HqActionState, form: FormData): Promise<HqActionState> {
  const result = await saveChecklistItem(HQ, form);
  if (result.status === "ok") {
    revalidatePath("/dashboard/checklist");
    revalidatePath("/dashboard");
  }
  return result;
}
