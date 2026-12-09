import type { Metadata } from "next";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { ComingSoon } from "../coming-soon";

export const metadata: Metadata = {
  title: "Settings",
};

export default async function SettingsPage() {
  await requireDashboardUser();
  return <ComingSoon title="Settings" step={3} note="The JKM sync token (step 3) and exchange rates (step 5)." />;
}
