import "server-only";
// Admin client management (server-only): create clients, switch them on or
// off, add and remove portal members, rotate sync tokens.
//
// Every operation starts with deps.requireAdmin() (requireDashboardUser() in
// app/dashboard/clients/actions.ts) and only then asks for the service-role
// client, so nothing privileged runs for a non-admin. Every input is
// validated with zod here, including ids that arrive in hidden fields.
// Side effects are passed in so this can be tested without a request.

import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAllowedDashboardEmail, parseAllowedEmails } from "@/lib/dashboard-auth";

export type AdminActionState =
  | { status: "idle" }
  | { status: "ok"; message: string; token?: string }
  | { status: "error"; message: string };

export interface AdminDeps {
  /** Redirects (throws) unless the caller is a signed-in, allowlisted admin. */
  requireAdmin: () => Promise<unknown>;
  /** The service-role client. Only called after requireAdmin() has passed. */
  db: () => Pick<SupabaseClient, "from" | "auth">;
  allowed?: string[];
  newToken?: () => string;
}

export const CLIENT_SLUG = /^[a-z0-9-]{2,40}$/;
/** JKM's own internal client (supabase/migrations/002). Never a portal client. */
export const INTERNAL_CLIENT_SLUG = "jkm";

const ClientId = z.uuid();
const Email = z.string().trim().toLowerCase().email().max(320);

const CreateClientInput = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z.string().trim().regex(CLIENT_SLUG),
});
const SetActiveInput = z.object({ clientId: ClientId, active: z.enum(["true", "false"]) });
const AddMemberInput = z.object({ clientId: ClientId, email: Email });
const RemoveMemberInput = z.object({ clientId: ClientId, userId: z.uuid() });
const RotateTokenInput = z.object({ clientId: ClientId });

const fields = (form: FormData, keys: string[]) => Object.fromEntries(keys.map((k) => [k, form.get(k) ?? undefined]));
const ok = (message: string, token?: string): AdminActionState => (token ? { status: "ok", message, token } : { status: "ok", message });
const fail = (message: string): AdminActionState => ({ status: "error", message });
const isUniqueViolation = (error: unknown) => (error as { code?: string } | null)?.code === "23505";

// Logs what went wrong without personal data.
function logError(context: string, error: unknown) {
  const e = (error ?? {}) as { name?: string; status?: number; code?: string; message?: string };
  console.error(context, [e.name, e.status, e.code, e.message].filter(Boolean).join(" ") || String(error));
}

/** SHA-256 hex of a sync token; the only form in which a token is stored. */
export function hashSyncToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** 32 random bytes, base64url (43 characters). */
export function generateSyncToken(): string {
  return randomBytes(32).toString("base64url");
}

/** "missing", "internal" or "client"; null if the lookup failed. */
async function clientKind(db: Pick<SupabaseClient, "from">, clientId: string): Promise<"missing" | "internal" | "client" | null> {
  const { data, error } = await db.from("clients").select("id, internal").eq("id", clientId).maybeSingle();
  if (error) {
    logError("admin: client lookup failed", error);
    return null;
  }
  if (!data) return "missing";
  return (data as { internal?: unknown }).internal === true ? "internal" : "client";
}

export async function createClientRecord(deps: AdminDeps, form: FormData): Promise<AdminActionState> {
  await deps.requireAdmin();
  const parsed = CreateClientInput.safeParse(fields(form, ["name", "slug"]));
  if (!parsed.success) return fail("Enter a name and a slug of 2–40 lowercase letters, digits or hyphens.");
  const { name, slug } = parsed.data;
  if (slug === INTERNAL_CLIENT_SLUG) return fail(`The slug "${slug}" is reserved.`);
  const db = deps.db();

  const existing = await db.from("clients").select("id").eq("slug", slug).maybeSingle();
  if (existing.error) {
    logError("admin: slug check failed", existing.error);
    return fail("Couldn't create the client. Please try again.");
  }
  if (existing.data) return fail(`The slug "${slug}" is already used by another client.`);

  const inserted = await db.from("clients").insert({ name, slug });
  if (inserted.error) {
    if (isUniqueViolation(inserted.error)) return fail(`The slug "${slug}" is already used by another client.`);
    logError("admin: client insert failed", inserted.error);
    return fail("Couldn't create the client. Please try again.");
  }
  return ok(`Created ${name}.`);
}

export async function setClientActive(deps: AdminDeps, form: FormData): Promise<AdminActionState> {
  await deps.requireAdmin();
  const parsed = SetActiveInput.safeParse(fields(form, ["clientId", "active"]));
  if (!parsed.success) return fail("Invalid request.");
  const active = parsed.data.active === "true";
  const db = deps.db();

  const { data, error } = await db.from("clients").update({ active }).eq("id", parsed.data.clientId).select("id");
  if (error) {
    logError("admin: client update failed", error);
    return fail("Couldn't update the client. Please try again.");
  }
  if (!data || data.length === 0) return fail("That client no longer exists.");
  return ok(active ? "Client activated." : "Client deactivated. Its members can no longer use the portal.");
}

/** Finds an existing auth user's id by email (the admin API has no direct lookup). */
async function findUserIdByEmail(db: Pick<SupabaseClient, "auth">, email: string): Promise<string | null> {
  const perPage = 1000;
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage });
    if (error) {
      logError("admin: user lookup failed", error);
      return null;
    }
    const match = data.users.find((u) => u.email?.toLowerCase() === email);
    if (match) return match.id;
    if (data.users.length < perPage) return null;
  }
  return null;
}

export async function addClientMember(deps: AdminDeps, form: FormData): Promise<AdminActionState> {
  await deps.requireAdmin();
  const parsed = AddMemberInput.safeParse(fields(form, ["clientId", "email"]));
  if (!parsed.success) return fail("Enter a valid email address.");
  const { clientId, email } = parsed.data;

  // Admins sign in with a password at /login and must never be portal members.
  if (isAllowedDashboardEmail(email, deps.allowed ?? parseAllowedEmails())) {
    return fail("That address is a JKM Growth admin and can't be a client member.");
  }

  const db = deps.db();
  const kind = await clientKind(db, clientId);
  if (kind === null) return fail("Couldn't add the member. Please try again.");
  if (kind === "missing") return fail("That client no longer exists.");
  if (kind === "internal") return fail("JKM's internal client can't have portal members.");

  // Create the user, or find them if the address is already registered.
  let userId: string | null = null;
  let createdNew = false;
  const created = await db.auth.admin.createUser({ email, email_confirm: true });
  if (created.data?.user) {
    userId = created.data.user.id;
    createdNew = true;
  } else if ((created.error as { code?: string } | null)?.code === "email_exists") {
    userId = await findUserIdByEmail(db, email);
  } else {
    logError("admin: createUser failed", created.error);
  }
  if (!userId) return fail("Couldn't add the member. Please try again.");

  if (!createdNew) {
    const admin = await db.from("admins").select("user_id").eq("user_id", userId).maybeSingle();
    if (admin.error) {
      logError("admin: admins lookup failed", admin.error);
      return fail("Couldn't add the member. Please try again.");
    }
    if (admin.data) return fail("That address belongs to an admin and can't be a client member.");

    const membership = await db.from("client_members").select("client_id").eq("user_id", userId).maybeSingle();
    if (membership.error) {
      logError("admin: membership lookup failed", membership.error);
      return fail("Couldn't add the member. Please try again.");
    }
    if (membership.data) {
      return fail(
        membership.data.client_id === clientId
          ? `${email} is already a member of this client.`
          : `${email} is already a member of another client. Remove them there first.`,
      );
    }
  }

  const inserted = await db.from("client_members").insert({ client_id: clientId, user_id: userId });
  if (inserted.error) {
    // Don't leave behind a login that belongs to no client.
    if (createdNew) {
      const removed = await db.auth.admin.deleteUser(userId);
      if (removed.error) logError("admin: rollback of new user failed", removed.error);
    }
    if (isUniqueViolation(inserted.error)) return fail(`${email} is already a member of a client.`);
    logError("admin: membership insert failed", inserted.error);
    return fail("Couldn't add the member. Please try again.");
  }
  return ok(`Added ${email}. They can now request a sign-in link at /portal/login.`);
}

export async function removeClientMember(deps: AdminDeps, form: FormData): Promise<AdminActionState> {
  await deps.requireAdmin();
  const parsed = RemoveMemberInput.safeParse(fields(form, ["clientId", "userId"]));
  if (!parsed.success) return fail("Invalid request.");
  const db = deps.db();

  const { data, error } = await db
    .from("client_members")
    .delete()
    .eq("client_id", parsed.data.clientId)
    .eq("user_id", parsed.data.userId)
    .select("user_id");
  if (error) {
    logError("admin: membership delete failed", error);
    return fail("Couldn't remove the member. Please try again.");
  }
  if (!data || data.length === 0) return fail("That person is not a member of this client.");
  // RLS checks membership on every query, so their access to this client's
  // data ends now; requirePortalUser() revokes their session on their next visit.
  return ok("Member removed. They can no longer see this client's data.");
}

export async function rotateSyncToken(deps: AdminDeps, form: FormData): Promise<AdminActionState> {
  await deps.requireAdmin();
  const parsed = RotateTokenInput.safeParse(fields(form, ["clientId"]));
  if (!parsed.success) return fail("Invalid request.");
  const { clientId } = parsed.data;
  const db = deps.db();

  const kind = await clientKind(db, clientId);
  if (kind === null) return fail("Couldn't rotate the token. Please try again.");
  if (kind === "missing") return fail("That client no longer exists.");
  if (kind === "internal") return fail("JKM's internal sync token can't be rotated here.");

  return storeNewSyncToken(deps, db, clientId);
}

/**
 * Rotates the sync token of JKM's own internal client (Settings page). Takes
 * no input: the client is looked up by the reserved slug and must be marked
 * internal, so this can never rotate a paying client's token.
 */
export async function rotateInternalSyncToken(deps: AdminDeps): Promise<AdminActionState> {
  await deps.requireAdmin();
  const db = deps.db();

  const { data, error } = await db
    .from("clients")
    .select("id, internal")
    .eq("slug", INTERNAL_CLIENT_SLUG)
    .eq("internal", true)
    .maybeSingle();
  if (error) {
    logError("admin: internal client lookup failed", error);
    return fail("Couldn't rotate the token. Please try again.");
  }
  const row = data as { id?: unknown; internal?: unknown } | null;
  const clientId = ClientId.safeParse(row?.id);
  if (!row || row.internal !== true || !clientId.success) {
    return fail("There is no internal JKM client. Run migration 002 first.");
  }
  return storeNewSyncToken(deps, db, clientId.data);
}

/** Stores the SHA-256 hash of a fresh token for the client and returns the plain token once. */
async function storeNewSyncToken(deps: AdminDeps, db: Pick<SupabaseClient, "from">, clientId: string): Promise<AdminActionState> {
  const token = (deps.newToken ?? generateSyncToken)();
  const { error } = await db
    .from("client_sync_tokens")
    .upsert(
      { client_id: clientId, token_hash: hashSyncToken(token), created_at: new Date().toISOString(), last_used_at: null },
      { onConflict: "client_id" },
    );
  if (error) {
    logError("admin: token upsert failed", error);
    return fail("Couldn't rotate the token. Please try again.");
  }
  // The plain token is returned once, to be shown once; it is never stored.
  return ok("New sync token created. The previous token no longer works.", token);
}
