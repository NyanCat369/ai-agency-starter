"use server";

import { revalidatePath } from "next/cache";
import {
  addClientMember,
  createClientRecord,
  removeClientMember,
  rotateSyncToken,
  setClientActive,
  type AdminActionState,
  type AdminDeps,
} from "@/lib/admin-clients";
import { saveClientAccount, type HqActionDeps, type HqActionState } from "@/lib/hq-actions";
import { getSupabaseAdmin } from "@/lib/supabase";
import { requireDashboardUser } from "@/lib/supabase-auth";

// Each operation calls requireDashboardUser() before anything else and only
// then creates the service-role client (see lib/admin-clients.ts). A page-level
// check doesn't protect actions, which can be called directly.
const ADMIN: AdminDeps = { requireAdmin: requireDashboardUser, db: getSupabaseAdmin };
const HQ: HqActionDeps = { requireAdmin: requireDashboardUser, db: getSupabaseAdmin };

function done(result: AdminActionState): AdminActionState {
  if (result.status === "ok") revalidatePath("/dashboard/clients");
  return result;
}

export async function createClientAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return done(await createClientRecord(ADMIN, form));
}

export async function setClientActiveAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return done(await setClientActive(ADMIN, form));
}

export async function addMemberAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return done(await addClientMember(ADMIN, form));
}

export async function removeMemberAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return done(await removeClientMember(ADMIN, form));
}

export async function rotateSyncTokenAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return done(await rotateSyncToken(ADMIN, form));
}

export async function saveClientAccountAction(_prev: HqActionState, form: FormData): Promise<HqActionState> {
  const result = await saveClientAccount(HQ, form);
  if (result.status === "ok") {
    revalidatePath("/dashboard/clients");
    revalidatePath("/dashboard");
  }
  return result;
}
