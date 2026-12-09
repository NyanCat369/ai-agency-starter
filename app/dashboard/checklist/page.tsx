import type { Metadata } from "next";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { ComingSoon } from "../coming-soon";

export const metadata: Metadata = {
  title: "Checklist",
};

export default async function ChecklistPage() {
  await requireDashboardUser();
  return <ComingSoon title="Checklist" step={6} note="Domain, Workspace, warm-up, postal address, verifier credits, company registration, legal pages, accountant." />;
}
