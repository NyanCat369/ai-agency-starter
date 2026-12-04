// Public contact details for the landing page and legal holding notice.
// NEXT_PUBLIC_BOOKING_URL is an external scheduling page, opened as a plain link
// (no embed, no third-party script). NEXT_PUBLIC_CONTACT_EMAIL is shown in the
// footer and used for mailto links. Both are inlined at build time, so a rebuild
// is needed after changing them. A missing or malformed value returns null and
// the matching button is hidden rather than rendered as a broken link.

export function bookingUrl(value: string | undefined = process.env.NEXT_PUBLIC_BOOKING_URL): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    // https only: rules out javascript:, data: and plain-http links.
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

const EMAIL = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[^\s@<>()"',;:]+$/;

export function contactEmail(value: string | undefined = process.env.NEXT_PUBLIC_CONTACT_EMAIL): string | null {
  const raw = value?.trim();
  return raw && EMAIL.test(raw) ? raw : null;
}

export function mailtoHref(email: string): string {
  return `mailto:${email}`;
}
