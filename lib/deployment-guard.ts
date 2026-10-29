// Lead intake must never run on a Vercel preview deployment: a preview can
// accidentally be given production credentials (database, AI, email, Redis).
// Every intake path checks this before doing any of that work.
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

export function leadIngestionBlocked(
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
