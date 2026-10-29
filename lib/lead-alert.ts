import { Resend } from "resend";
import { leadIngestionBlocked } from "@/lib/deployment-guard";

let resendClient: Resend | null = null;

export interface HotLeadAlert {
  leadId: string;
  name?: string | null;
  score: number;
  summary: string;
  intent: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Emails a hot-lead alert via Resend. Never throws: alerting is best-effort
 * and must not fail the webhook.
 */
export async function sendHotLeadAlert(alert: HotLeadAlert): Promise<void> {
  if (leadIngestionBlocked()) {
    console.warn("hot lead alert skipped: lead intake is disabled on preview deployments");
    return;
  }
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.LEAD_ALERT_EMAIL;
  if (!apiKey || !to) {
    console.warn("hot lead alert skipped: RESEND_API_KEY or LEAD_ALERT_EMAIL not set");
    return;
  }
  resendClient ??= new Resend(apiKey);

  const from = process.env.LEAD_ALERT_FROM || "Lead Alerts <onboarding@resend.dev>";
  const name = alert.name?.trim() || "Unknown lead";

  try {
    const { error } = await resendClient.emails.send({
      from,
      to,
      subject: `🔥 Hot lead: ${name} (score ${alert.score})`,
      text: [
        `Name: ${name}`,
        `Score: ${alert.score}`,
        `Intent: ${alert.intent}`,
        "",
        "Summary:",
        alert.summary,
        "",
        `Lead ID: ${alert.leadId}`,
      ].join("\n"),
      html: `
        <h2>🔥 Hot lead</h2>
        <p><strong>Name:</strong> ${escapeHtml(name)}</p>
        <p><strong>Score:</strong> ${alert.score}</p>
        <p><strong>Intent:</strong> ${escapeHtml(alert.intent)}</p>
        <p><strong>Summary:</strong><br>${escapeHtml(alert.summary)}</p>
        <p style="color:#888;font-size:12px">Lead ID: ${escapeHtml(alert.leadId)}</p>
      `,
    });
    if (error) console.error("hot lead alert failed", error);
  } catch (err) {
    console.error("hot lead alert failed", err);
  }
}
