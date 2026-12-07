import { supabaseAccessBlocked } from "@/lib/deployment-guard";
import { handleSellbirdSync } from "@/lib/sellbird-sync";
import { getSupabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Sellbird sync: see lib/sellbird-sync.ts. On a Vercel preview every method
// is a 404, before anything else, so a preview never reaches the database.
const notFound = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  if (supabaseAccessBlocked()) return notFound();
  return handleSellbirdSync(req, { db: getSupabaseAdmin });
}

function methodNotAllowed() {
  if (supabaseAccessBlocked()) return notFound();
  return new Response(null, { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } });
}

export { methodNotAllowed as GET, methodNotAllowed as PUT, methodNotAllowed as PATCH, methodNotAllowed as DELETE };
