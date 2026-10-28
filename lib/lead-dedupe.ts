// Pure helpers for spotting repeat submissions of the same lead.
// Kept free of imports so they can be unit-tested.

/** A resubmission within this window with the same email and message is a duplicate. */
export const DUPLICATE_WINDOW_MINUTES = 15;

export function normaliseEmail(email: string | null | undefined): string | null {
  const trimmed = email?.trim().toLowerCase();
  return trimmed ? trimmed : null;
}

function normaliseMessage(message: string): string {
  return message.replace(/\s+/g, " ").trim().toLowerCase();
}

export interface RecentLeadRow {
  id: string;
  status: string;
  created_at: string;
  raw_payload: unknown;
}

function payloadMessage(rawPayload: unknown): string | null {
  if (!rawPayload || typeof rawPayload !== "object") return null;
  const message = (rawPayload as { message?: unknown }).message;
  return typeof message === "string" ? message : null;
}

/**
 * Returns the most recent lead in `recent` that has the same message and was
 * created within the duplicate window, or null. `recent` is expected to be
 * pre-filtered to the same source and email.
 */
export function findDuplicateSubmission(
  recent: RecentLeadRow[],
  message: string,
  now: Date = new Date(),
  windowMinutes: number = DUPLICATE_WINDOW_MINUTES,
): RecentLeadRow | null {
  const cutoff = now.getTime() - windowMinutes * 60 * 1000;
  const target = normaliseMessage(message);
  const matches = recent
    .filter((row) => new Date(row.created_at).getTime() >= cutoff)
    .filter((row) => {
      const previous = payloadMessage(row.raw_payload);
      return previous !== null && normaliseMessage(previous) === target;
    })
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return matches[0] ?? null;
}
