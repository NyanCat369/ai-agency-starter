import type { Metadata } from "next";
import { getClientMeetingsForAdmin, getClientStatsForAdmin, requirePreviewClient } from "@/lib/admin-portal-data";
import { parseRange } from "@/lib/portal-data";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { PortalView } from "@/app/portal/portal-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Client portal preview",
};

export default async function ClientPreviewPage(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ range?: string | string[] }>;
}) {
  // Server-side check in addition to the proxy: no data loads without it.
  await requireDashboardUser();
  const [{ slug }, searchParams] = await Promise.all([props.params, props.searchParams]);

  // Only a slug from the non-internal client list; "jkm" or unknown is a 404.
  const client = await requirePreviewClient(slug);

  // The client's portal, exactly as they see it, read with the service-role
  // client filtered by the id from the validated list.
  const range = parseRange(searchParams.range);
  const [stats, meetings] = await Promise.all([getClientStatsForAdmin(client.id, range), getClientMeetingsForAdmin(client.id)]);

  return (
    <main className="px-4 py-8 sm:px-6">
      <PortalView
        mode="admin"
        clientName={client.name}
        range={range}
        stats={stats}
        meetings={meetings}
        now={new Date()}
        rangeHref={(value) => `/dashboard/clients/${client.slug}?range=${value}`}
      />
    </main>
  );
}
