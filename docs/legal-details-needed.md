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
- [ ] General contact email
- [ ] Privacy contact email (can be the same)

## Privacy Policy

- [ ] Confirm the processor list and that a data processing agreement is in place with each: Vercel, Supabase, Anthropic, Resend, Stripe, Tally (if used), Upstash (once configured)
- [ ] Data location for each (Supabase project region, Upstash database region, etc.)
- [ ] International transfer mechanism for each non-UK/EEA provider
- [ ] Retention periods: enquiries that don't convert, client records, accounting records (Slovenian statutory period)
- [ ] Confirm the AI-assisted enquiry triage description matches your process (a person decides how to follow up)
- [ ] Legitimate interests assessment for handling enquiries (and, before outbound, for prospecting)
- [ ] Decision on a **UK representative** under Article 27 UK GDPR. As a non-UK business offering services to UK businesses and processing UK personal data, you may need one. Take advice.
- [ ] Whether a Data Protection Officer is required (usually not at your size, but confirm)
- [ ] Section 8 ("If we contacted you"): sources of prospect data, opt-out method and retention. **Must be completed before any outbound campaign** (UK GDPR Article 14 notice).

## Terms of Service

- [ ] Minimum term and notice period. The site currently says "Cancel anytime" and "no lock-in"; either keep that or update the site and terms together.
- [ ] Setup fee refund policy
- [ ] VAT treatment (B2B services to UK clients from Slovenia: confirm with your accountant)
- [ ] Late payment terms
- [ ] Intellectual property: who owns copy, prospect lists and reports
- [ ] Liability cap and exclusions (legal advice recommended)
- [ ] Governing law and jurisdiction
- [ ] Data processing agreement template for clients (JKM acts as processor for client campaigns)
- [ ] Confirm the "no guaranteed results" wording

## Cookie Policy

- [ ] Contact email
- [ ] Re-check the page if you add analytics, chat widgets, embedded calendars or any third-party script. Most need a consent banner under PECR.

## Website footer (after the above)

- [ ] Add the legal entity name, registration number and registered address to the site footer. Ask me to do this once you have the details.
