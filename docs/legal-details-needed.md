# Legal and company details needed

The draft legal pages (`/privacy`, `/terms`, `/cookies`) contain bracketed
placeholders, shown highlighted in the draft view. Nothing has been invented.
Production shows a neutral "being finalised" notice until you set
`LEGAL_PAGES_PUBLISHED=true`. Only set it once every item below is complete
and a qualified adviser has reviewed the text.

To review the drafts: run `npm run dev` and open `/privacy`, `/terms` and
`/cookies`. On a Vercel preview deployment, set `LEGAL_PAGES_PREVIEW=true`.

## Company identity (all pages and footer)

- [ ] Registered company name and legal form (e.g. `… d.o.o.`, `… s.p.`)
- [ ] Country of registration (you've said Slovenia; confirm the registered entity)
- [ ] Company registration number (matična številka)
- [ ] VAT ID (ID za DDV), or confirmation that you're not VAT-registered
- [ ] Registered office address
- [x] General and privacy contact email: boris@jkmgrowth.com

## Privacy Policy

The December 2026 rewrite covers website visitors, cold-email prospects (with
the Article 14 notice) and clients. Its only placeholders are
`[COMPANY NAME AND REGISTRATION NUMBER]` and `[POSTAL ADDRESS]`, plus the
publication date.

- [ ] Fill in the company name, registration number and postal address once the business is registered
- [ ] Confirm a data processing agreement is in place with each provider: Vercel, Supabase, Google Workspace, Cal.com, Anthropic, Apollo.io, Upstash
- [ ] Confirm the transfer safeguard for each US provider (Data Privacy Framework certification or SCCs), so you can answer "email us for more detail"
- [ ] Write down a legitimate interests assessment for prospecting (keep it on file; not published)
- [ ] Link to `/privacy` in every cold email, so the Article 14 notice reaches prospects within a month and at the latest with the first email
- [ ] Decision on a **UK representative** under Article 27 UK GDPR. As a non-UK business processing UK prospects' data, you may need one. Take advice.
- [ ] Whether a Data Protection Officer is required (usually not at your size, but confirm)
- [ ] If the website enquiry form (`NEXT_PUBLIC_ENABLE_LEAD_FORM`) is switched back on, add it and Resend to the policy first

## Terms of Service

- [ ] Minimum term and notice period. The site now describes a 3-month initial term, then rolling monthly; the terms must match.
- [ ] Setup fee refund policy
- [ ] VAT treatment (B2B services to UK clients from Slovenia: confirm with your accountant)
- [ ] Late payment terms
- [ ] Intellectual property: who owns copy, prospect lists and reports
- [ ] Liability cap and exclusions (legal advice recommended)
- [ ] Governing law and jurisdiction
- [ ] Data processing agreement template for clients (JKM acts as processor for client campaigns)
- [ ] Confirm the "no guaranteed results" wording

## Cookie Policy

- [ ] Re-check the page if you add analytics, chat widgets, embedded calendars or any third-party script. Most need a consent banner under PECR.

## Website footer (after the above)

- [ ] Add the legal entity name, registration number and registered address to the site footer. Ask me to do this once you have the details.
