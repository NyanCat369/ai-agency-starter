import type { Metadata } from "next";
import { requireDashboardUser } from "@/lib/supabase-auth";
import { ComingSoon } from "../coming-soon";

export const metadata: Metadata = {
  title: "Tasks",
};

export default async function TasksPage() {
  await requireDashboardUser();
  return <ComingSoon title="Tasks" step={6} note="A to-do list with due dates, optionally linked to a client or prospect." />;
}
