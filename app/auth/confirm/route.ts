import { NextResponse, type NextRequest } from "next/server";
import { supabaseAccessBlocked } from "@/lib/deployment-guard";
import { confirmPortalLink, LINK_EXPIRED } from "@/lib/portal-login";
import { PORTAL_LOGIN } from "@/lib/portal-auth";
import { createSupabaseAuthClient, getSupabaseAuthConfig } from "@/lib/supabase-auth";

// Target of the magic-link email: {{ .SiteURL }}/auth/confirm?token_hash=…&type=email&next=/portal.
// Verifying the token sets the session cookie (via cookies() in
// createSupabaseAuthClient), then the browser goes to a safe /portal path.
// GET only; any other method gets Next.js's default 405.
export const dynamic = "force-dynamic";

function go(path: string, request: NextRequest): NextResponse {
  // Relative paths only (see confirmPortalLink), so this stays on our origin.
  const response = NextResponse.redirect(new URL(path, request.url), 303);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (supabaseAccessBlocked()) return go(`${PORTAL_LOGIN}?error=preview`, request);
  if (!getSupabaseAuthConfig()) return go(`${PORTAL_LOGIN}?error=config`, request);

  try {
    const target = await confirmPortalLink(request.nextUrl.searchParams, async (tokenHash) => {
      const supabase = await createSupabaseAuthClient();
      return supabase.auth.verifyOtp({ type: "email", token_hash: tokenHash });
    });
    return go(target, request);
  } catch (err) {
    console.error("portal link confirmation failed", err);
    return go(LINK_EXPIRED, request);
  }
}
