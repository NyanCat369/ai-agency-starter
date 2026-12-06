import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isAllowedDashboardEmail } from "@/lib/dashboard-auth";
import { supabaseAccessBlocked } from "@/lib/deployment-guard";

// First line of defence for /dashboard and /portal: refreshes the Supabase
// session cookie and turns away anyone without a session.
// - /dashboard also requires an allowlisted email. The page and its data
//   loaders check again on the server (requireDashboardUser).
// - /portal only requires a session here; membership is checked on the server
//   by requirePortalUser(). /portal/login is public and is passed straight
//   through without calling Supabase.
// So data is never served if this is bypassed or misconfigured.

const isPortalPath = (path: string) => path === "/portal" || path.startsWith("/portal/");
const isPortalLogin = (path: string) => path === "/portal/login" || path.startsWith("/portal/login/");

function noStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const portal = isPortalPath(path);

  if (portal && isPortalLogin(path)) return noStore(NextResponse.next({ request }));

  const toLogin = (error?: string) => {
    if (portal) {
      const loginUrl = new URL("/portal/login", request.url);
      if (error) loginUrl.searchParams.set("error", error);
      return noStore(NextResponse.redirect(loginUrl));
    }
    const loginUrl = new URL("/login", request.url);
    if (error) loginUrl.searchParams.set("error", error);
    loginUrl.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  };

  // Vercel previews never talk to Supabase, whatever credentials they have.
  if (supabaseAccessBlocked()) return toLogin("preview");

  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anonKey) return toLogin("config");

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return toLogin();
  if (!portal && !isAllowedDashboardEmail(data.user.email)) return toLogin("forbidden");

  return noStore(response);
}

export const config = {
  matcher: ["/dashboard/:path*", "/portal/:path*"],
};
