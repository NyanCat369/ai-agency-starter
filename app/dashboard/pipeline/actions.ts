"use server";

import { revalidatePath } from "next/cache";
import {
  addProspectFromMeeting,
  deleteProspect,
  saveProspect,
  setProspectStage,
  type HqActionDeps,
  type HqActionState,
} from "@/lib/hq-actions";
import { getSupabaseAdmin } from "@/lib/supabase";
import { requireDashboardUser } from "@/lib/supabase-auth";

// Each operation calls requireDashboardUser() before anything else and only
// then creates the service-role client (see lib/hq-actions.ts). A page-level
// check doesn't protect actions, which can be called directly.
const HQ: HqActionDeps = { requireAdmin: requireDashboardUser, db: getSupabaseAdmin };

function done(result: HqActionState): HqActionState {
  if (result.status === "ok") {
    revalidatePath("/dashboard/pipeline");
    revalidatePath("/dashboard/tasks");
    revalidatePath("/dashboard");
  }
  return result;
}

export async function saveProspectAction(_prev: HqActionState, form: FormData): Promise<HqActionState> {
  return done(await saveProspect(HQ, form));
}

export async function setProspectStageAction(_prev: HqActionState, form: FormData): Promise<HqActionState> {
  return done(await setProspectStage(HQ, form));
}

export async function addProspectFromMeetingAction(_prev: HqActionState, form: FormData): Promise<HqActionState> {
  return done(await addProspectFromMeeting(HQ, form));
}

export async function deleteProspectAction(_prev: HqActionState, form: FormData): Promise<HqActionState> {
  return done(await deleteProspect(HQ, form));
}
