// Dashboard access rules. Kept free of imports so they can be unit-tested and
// shared by middleware (edge runtime) and server components.

/** Parses DASHBOARD_ALLOWED_EMAILS (comma, semicolon or whitespace separated). */
export function parseAllowedEmails(value: string | undefined = process.env.DASHBOARD_ALLOWED_EMAILS): string[] {
  return (value ?? "")
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * True only for a signed-in user whose email is on the allowlist.
 * An empty allowlist allows nobody: the dashboard fails closed.
 */
export function isAllowedDashboardEmail(
  email: string | null | undefined,
  allowed: string[] = parseAllowedEmails(),
): boolean {
  const normalised = email?.trim().toLowerCase();
  return Boolean(normalised) && allowed.includes(normalised as string);
}

/** Only same-site dashboard paths are accepted as post-login redirects. */
export function safeDashboardRedirect(next: string | null | undefined): string {
  if (next && /^\/dashboard(\/[\w\-/]*)?$/.test(next)) return next;
  return "/dashboard";
}
