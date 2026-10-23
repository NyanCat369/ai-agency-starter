export type LeadStatus = "new" | "qualifying" | "qualified" | "unqualified" | "booked" | "lost";
export type Temperature = "hot" | "warm" | "cold";

export interface MockLead {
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

export interface MockMeeting {
  id: string;
  leadName: string;
  company: string;
  title: string;
  startsAt: string;
  durationMin: number;
  status: "confirmed" | "requested" | "rescheduled";
  channel: "Google Meet" | "Zoom" | "Phone";
}

export const mockLeads: MockLead[] = [
  {
    id: "ld_01",
    name: "Priya Raman",
    company: "Northwind Dental",
    source: "Website form",
    status: "booked",
    temperature: "hot",
    score: 92,
    intent: "Wants AI receptionist for 3 clinic locations",
    receivedAt: "2026-10-22T08:14:00Z",
  },
  {
    id: "ld_02",
    name: "Marcus Chen",
    company: "Chen & Ortiz Law",
    source: "Facebook Lead Ads",
    status: "qualified",
    temperature: "hot",
    score: 85,
    intent: "Automate intake for personal-injury inquiries",
    receivedAt: "2026-10-22T07:41:00Z",
  },
  {
    id: "ld_03",
    name: "Elena Fischer",
    company: "Brightside Roofing",
    source: "SMS",
    status: "qualifying",
    temperature: null,
    score: null,
    intent: "Asking about after-hours call handling",
    receivedAt: "2026-10-22T07:02:00Z",
  },
  {
    id: "ld_04",
    name: "Tomás Alvarez",
    company: "Peak Fitness Studio",
    source: "Website form",
    status: "qualified",
    temperature: "warm",
    score: 68,
    intent: "Exploring class-booking chatbot, budget TBD",
    receivedAt: "2026-10-21T19:26:00Z",
  },
  {
    id: "ld_05",
    name: "Hannah Okafor",
    company: "Okafor Realty",
    source: "Email",
    status: "booked",
    temperature: "warm",
    score: 74,
    intent: "Lead follow-up for open-house sign-ups",
    receivedAt: "2026-10-21T16:03:00Z",
  },
  {
    id: "ld_06",
    name: "Sam Whitaker",
    company: "—",
    source: "Website form",
    status: "unqualified",
    temperature: "cold",
    score: 12,
    intent: "Job application, not a prospect",
    receivedAt: "2026-10-21T14:48:00Z",
  },
  {
    id: "ld_07",
    name: "Grace Liu",
    company: "Lumen MedSpa",
    source: "Instagram DM",
    status: "new",
    temperature: null,
    score: null,
    intent: "—",
    receivedAt: "2026-10-22T08:31:00Z",
  },
];

export const mockMeetings: MockMeeting[] = [
  {
    id: "ap_01",
    leadName: "Priya Raman",
    company: "Northwind Dental",
    title: "Discovery call",
    startsAt: "2026-10-22T15:00:00Z",
    durationMin: 30,
    status: "confirmed",
    channel: "Google Meet",
  },
  {
    id: "ap_02",
    leadName: "Hannah Okafor",
    company: "Okafor Realty",
    title: "Demo: follow-up agent",
    startsAt: "2026-10-23T17:30:00Z",
    durationMin: 45,
    status: "confirmed",
    channel: "Zoom",
  },
  {
    id: "ap_03",
    leadName: "Marcus Chen",
    company: "Chen & Ortiz Law",
    title: "Discovery call",
    startsAt: "2026-10-24T14:00:00Z",
    durationMin: 30,
    status: "requested",
    channel: "Phone",
  },
  {
    id: "ap_04",
    leadName: "Tomás Alvarez",
    company: "Peak Fitness Studio",
    title: "Scoping session",
    startsAt: "2026-10-27T18:00:00Z",
    durationMin: 30,
    status: "rescheduled",
    channel: "Google Meet",
  },
];
