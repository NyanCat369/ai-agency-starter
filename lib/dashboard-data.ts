import "server-only";
// Server-only: uses the service-role client. Import only from server components.
// Every loader re-checks the dashboard session first, so service-role reads
// never happen for an unauthenticated request, whatever calls them.
import { getSupabaseAdmin } from "@/lib/supabase";
import { requireDashboardUser } from "@/lib/supabase-auth";

export type LeadStatus = "new" | "qualifying" | "qualified" | "unqualified" | "booked" | "lost";
export type Temperature = "hot" | "warm" | "cold";
export type MeetingStatus = "confirmed" | "requested" | "rescheduled";

export interface DashboardLead {
  id: string;
  name: string;
  company: string;
  source: string;
  status: LeadStatus;
  temperature: Temperature | null;
  score: number | null;
  intent: string;
  receivedAt: string;
}

export interface DashboardMeeting {
  id: string;
  leadName: string;
  company: string;
  title: string;
  startsAt: string;
  durationMin: number;
  status: MeetingStatus;
  channel: string;
}

interface LeadRow {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  source: string;
  status: LeadStatus;
  temperature: Temperature | null;
  score: number | null;
  service_interest: string | null;
  ai_summary: string | null;
  created_at: string;
}

interface AppointmentRow {
  id: string;
  title: string;
  status: MeetingStatus;
  starts_at: string;
  ends_at: string | null;
  meeting_url: string | null;
  lead: Pick<LeadRow, "full_name" | "email" | "phone" | "company"> | null;
  conversation: { channel: string } | null;
}

const LEAD_LIMIT = 50;
const UPCOMING_DAYS = 7;
const DEFAULT_DURATION_MIN = 30;

const channelLabels: Record<string, string> = {
  web: "Web chat",
  sms: "SMS",
  email: "Email",
  whatsapp: "WhatsApp",
  voice: "Phone",
};

function displayName(row: Pick<LeadRow, "full_name" | "email" | "phone">) {
  return row.full_name || row.email || row.phone || "Unknown lead";
}

function meetingChannel(row: AppointmentRow) {
  const url = row.meeting_url ?? "";
  if (url.includes("meet.google.com")) return "Google Meet";
  if (url.includes("zoom.us")) return "Zoom";
  if (url.includes("teams.microsoft.com")) return "Teams";
  const channel = row.conversation?.channel;
  return channel ? (channelLabels[channel] ?? channel) : "TBD";
}

export async function getRecentLeads(): Promise<DashboardLead[]> {
  await requireDashboardUser();
  const { data, error } = await getSupabaseAdmin()
    .from("leads")
    .select(
      "id, full_name, email, phone, company, source, status, temperature, score, service_interest, ai_summary, created_at",
    )
    .order("created_at", { ascending: false })
    .limit(LEAD_LIMIT)
    .returns<LeadRow[]>();
  if (error) throw new Error(`Failed to load leads: ${error.message}`);

  return data.map((row) => ({
    id: row.id,
    name: displayName(row),
    company: row.company || "—",
    source: row.source,
    status: row.status,
    temperature: row.temperature,
    score: row.score,
    intent: row.service_interest || row.ai_summary || "—",
    receivedAt: row.created_at,
  }));
}

export async function getUpcomingMeetings(): Promise<DashboardMeeting[]> {
  await requireDashboardUser();
  const now = new Date();
  const until = new Date(now.getTime() + UPCOMING_DAYS * 24 * 60 * 60 * 1000);

  const { data, error } = await getSupabaseAdmin()
    .from("appointments")
    .select(
      `id, title, status, starts_at, ends_at, meeting_url,
       lead:leads!appointments_lead_id_fkey(full_name, email, phone, company),
       conversation:conversations!appointments_conversation_id_fkey(channel)`,
    )
    .in("status", ["requested", "confirmed", "rescheduled"])
    .not("starts_at", "is", null)
    .gte("starts_at", now.toISOString())
    .lt("starts_at", until.toISOString())
    .order("starts_at", { ascending: true })
    .returns<AppointmentRow[]>();
  if (error) throw new Error(`Failed to load appointments: ${error.message}`);

  return data.map((row) => ({
    id: row.id,
    leadName: row.lead ? displayName(row.lead) : "Unknown lead",
    company: row.lead?.company || "—",
    title: row.title,
    startsAt: row.starts_at,
    durationMin: row.ends_at
      ? Math.round((new Date(row.ends_at).getTime() - new Date(row.starts_at).getTime()) / 60000)
      : DEFAULT_DURATION_MIN,
    status: row.status,
    channel: meetingChannel(row),
  }));
}
