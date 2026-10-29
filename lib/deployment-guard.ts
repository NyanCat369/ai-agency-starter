// A Vercel preview deployment can accidentally be given production credentials
// (database, AI, email, Redis), so previews must never use them:
// - leadIngestionBlocked(): every lead intake path checks it before any work.
// - supabaseAccessBlocked(): every Supabase client, sign-in, session check and
//   dashboard data load checks it before creating a client or calling out.
// - The rate limiter uses in-memory counters instead of shared Redis.
// - /api/checkout returns 404 before creating a Stripe client.
// All of these use the same rule; the helpers are named separately so each
// call site says what it protects.
//
// Fails closed: on Vercel, anything other than a recognised "production" or
// "development" environment blocks intake, as does running on Vercel with no
// environment name at all. NEXT_PUBLIC_VERCEL_ENV is inlined at build time, so
// a preview build stays blocked even if runtime system variables are hidden.

export interface DeploymentEnv {
  VERCEL?: string;
  VERCEL_ENV?: string;
  NEXT_PUBLIC_VERCEL_ENV?: string;
}

export const PREVIEW_INTAKE_ERROR = "Lead intake is disabled on preview deployments";
export const PREVIEW_DATABASE_ERROR = "Database access is disabled on preview deployments";

/** True on a Vercel preview or any unrecognised Vercel environment. */
export function isRestrictedDeployment(
  env: DeploymentEnv = {
    VERCEL: process.env.VERCEL,
    VERCEL_ENV: process.env.VERCEL_ENV,
    NEXT_PUBLIC_VERCEL_ENV: process.env.NEXT_PUBLIC_VERCEL_ENV,
  },
): boolean {
  const names = [env.VERCEL_ENV, env.NEXT_PUBLIC_VERCEL_ENV]
    .map((value) => value?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value));
  if (names.some((name) => name !== "production" && name !== "development")) return true;
  return names.length === 0 && Boolean(env.VERCEL?.trim());
}

export const leadIngestionBlocked = isRestrictedDeployment;
export const supabaseAccessBlocked = isRestrictedDeployment;
