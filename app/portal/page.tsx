import type { Metadata } from "next";
import { getPortalMeetings, getPortalStats, parseRange } from "@/lib/portal-data";
import { requirePortalUser } from "@/lib/portal-auth";
import { PortalView } from "./portal-view";

// Per-user data: render on every request, never from a cache.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Client portal · JKM Growth",
  robots: { index: false, follow: false },
};

export default async function PortalPage(props: { searchParams: Promise<{ range?: string | string[] }> }) {
  const range = parseRange((await props.searchParams).range);
  const user = await requirePortalUser();
  const [stats, meetings] = await Promise.all([getPortalStats(range), getPortalMeetings()]);
  return <PortalView mode="portal" clientName={user.clientName} email={user.email} range={range} stats={stats} meetings={meetings} now={new Date()} />;
}
