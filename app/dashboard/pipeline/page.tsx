import type { Metadata } from "next";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { ComingSoon } from "../coming-soon";

export const metadata: Metadata = {
  title: "Pipeline",
};

export default async function PipelinePage() {
  await requireDashboardUser();
  return <ComingSoon title="Pipeline" step={7} note="Prospects who replied or booked, by stage, with next action and value." />;
}
