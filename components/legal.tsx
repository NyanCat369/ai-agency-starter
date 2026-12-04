import type { Metadata } from "next";
import type { ReactNode } from "react";
import { contactEmail, mailtoHref } from "@/lib/contact";

// Legal pages are drafts until LEGAL_PAGES_PUBLISHED=true, which should only be
// set once every <Missing> detail is filled in and the text has been reviewed.
// Until then production shows a neutral holding notice (not the draft), while
// development, or LEGAL_PAGES_PREVIEW=true on a preview deployment, shows the
// full draft behind a prominent banner.
export function legalPagesPublished(): boolean {
  return process.env.LEGAL_PAGES_PUBLISHED === "true";
}

function showDraft(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.LEGAL_PAGES_PREVIEW === "true";
}

export function legalMetadata(title: string, description: string): Metadata {
  return {
    title: `${title} · JKM Growth`,
    description,
    robots: legalPagesPublished() ? undefined : { index: false, follow: false },
  };
}

/** Placeholder for a fact that must be supplied before publication. Never fill these in by guesswork. */
export function Missing({ children }: { children: ReactNode }) {
  return (
    <mark className="rounded bg-amber-400/15 px-1 font-mono text-[0.85em] text-amber-200 ring-1 ring-inset ring-amber-400/40">
      [{children}]
    </mark>
  );
}

const prose =
  "text-[15px] leading-relaxed text-zinc-300 [&_a]:text-teal-300 [&_a]:underline [&_a]:underline-offset-2 [&_h2]:mt-10 [&_h2]:scroll-mt-24 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-zinc-50 [&_h3]:mt-6 [&_h3]:font-semibold [&_h3]:text-zinc-100 [&_li]:mt-1.5 [&_p]:mt-4 [&_table]:mt-4 [&_table]:w-full [&_table]:text-left [&_table]:text-sm [&_td]:border-t [&_td]:border-zinc-800 [&_td]:py-2 [&_td]:pr-4 [&_td]:align-top [&_th]:py-2 [&_th]:pr-4 [&_th]:font-medium [&_th]:text-zinc-400 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5";

export function LegalDocument({ title, lastUpdated, children }: { title: string; lastUpdated: string; children: ReactNode }) {
  const published = legalPagesPublished();

  if (!published && !showDraft()) {
    const email = contactEmail();
    return (
      <article>
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-50">{title}</h1>
        <p className="mt-6 text-zinc-300">
          Our {title.toLowerCase()} is being finalised and will be published here shortly.
        </p>
        {email && (
          <p className="mt-4 text-zinc-400">
            If you have a question about how we handle your information in the meantime, please email us at{" "}
            <a href={mailtoHref(email)} className="text-teal-300 underline underline-offset-2">
              {email}
            </a>
            .
          </p>
        )}
      </article>
    );
  }

  return (
    <article>
      {!published && (
        <div role="note" className="mb-8 rounded-xl bg-amber-500/10 p-4 text-sm text-amber-100 ring-1 ring-inset ring-amber-500/40">
          <p className="font-semibold uppercase tracking-wide">Draft: not legally reviewed and not in force</p>
          <p className="mt-1 text-amber-100/80">
            This draft is visible only in development or preview. Items in{" "}
            <span className="font-mono">[brackets]</span> must be completed and the text reviewed by a qualified adviser
            before it is published. See <span className="font-mono">docs/legal-details-needed.md</span>.
          </p>
        </div>
      )}
      <h1 className="text-3xl font-semibold tracking-tight text-zinc-50">{title}</h1>
      <p className="mt-2 text-sm text-zinc-400">
        Last updated: {published ? lastUpdated : <Missing>publication date</Missing>}
      </p>
      <div className={prose}>{children}</div>
    </article>
  );
}
