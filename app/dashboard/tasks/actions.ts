"use server";

import { revalidatePath } from "next/cache";
import { addTask, deleteTask, setTaskDone, updateTask, type HqActionDeps, type HqActionState } from "@/lib/hq-actions";
import { getSupabaseAdmin } from "@/lib/supabase";
import { requireDashboardUser } from "@/lib/supabase-auth";

// Each operation calls requireDashboardUser() before anything else and only
// then creates the service-role client (see lib/hq-actions.ts). A page-level
// check doesn't protect actions, which can be called directly.
const HQ: HqActionDeps = { requireAdmin: requireDashboardUser, db: getSupabaseAdmin };

function done(result: HqActionState): HqActionState {
  if (result.status === "ok") {
    revalidatePath("/dashboard/tasks");
    revalidatePath("/dashboard");
  }
  return result;
}

export async function addTaskAction(_prev: HqActionState, form: FormData): Promise<HqActionState> {
  return done(await addTask(HQ, form));
}

export async function updateTaskAction(_prev: HqActionState, form: FormData): Promise<HqActionState> {
  return done(await updateTask(HQ, form));
}

export async function setTaskDoneAction(_prev: HqActionState, form: FormData): Promise<HqActionState> {
  return done(await setTaskDone(HQ, form));
}

export async function deleteTaskAction(_prev: HqActionState, form: FormData): Promise<HqActionState> {
  return done(await deleteTask(HQ, form));
}
