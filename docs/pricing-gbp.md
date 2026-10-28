# GBP pricing recommendation (not yet applied)

Status: recommendation only. The live site and Stripe checkout still use the
current prices: €1,000 setup plus €200 a month. Nothing changes until you approve.

All costs are estimates from October 2026 and vendor pricing changes often.
Check current prices before committing. Nothing in this document should appear
on the website as a statistic.

## 1. Why the current price doesn't work

€200 a month is about **£170**¹. That is below the estimated **tool cost alone** of serving one
client, before any of your time. €1,000 setup (about £860) covers roughly half of the
setup work.

¹ At about £0.86 per euro. Check the rate on the day.

## 2. Cost to serve one client

| Item | Est. £/month |
|---|---|
| 3–5 secondary sending domains (annual fee spread monthly) plus 6–10 mailboxes (Google Workspace / Microsoft 365) | 45–75 |
| Sending platform share (Instantly / Smartlead: warm-up, sequences, stop-on-reply) | 30–80 |
| Contact data (Apollo / Cognism share) plus email verification for about 2–3k contacts | 50–100 |
| Claude API: research, personalisation, reply classification | 25–80 |
| Optional LinkedIn Sales Navigator seat | 0–80 |
| Hosting share (Supabase Pro, Vercel Pro², Upstash, monitoring) | 10–20 |
| **Tools subtotal** | **≈ 160–435** |
| Your time: 8–12 h a month (list QA, reply review, copy tests, reporting) at an internal £40/h | 320–480 |
| **Total monthly cost to serve** | **≈ £480–915** |

² Vercel's free Hobby plan is for non-commercial use; a paying agency needs Pro.

**Setup work:** about 25–35 hours (DNS and SPF/DKIM/DMARC, domain warm-up management,
ICP workshop and first list, copy, booking set-up, compliance paperwork). At
£40–50/h that is £1,000–1,750, plus the first data pull.

**Target margin:** 50–60% gross margin on the retainer. Agencies below about 40% can't
absorb a bad month, a churned client or price rises from tool vendors.

## 3. Recommended packages

| | **Core** | **Growth** | **Custom** |
|---|---|---|---|
| **Setup (one-off)** | **£1,497** | **£1,947** | Quoted |
| **Monthly** | **£1,247** | **£1,947** | from **£2,497** |
| Who it's for | MSPs testing outbound for the first time | MSPs with capacity to take on several new clients a quarter | Multiple regions, PSA/CRM integration, white-label |
| Channels | Email | Email plus LinkedIn-assisted outreach | As scoped |
| Target segments | 1 ideal client profile | Up to 2 segments | As scoped |
| New verified contacts a month (approx.) | 1,500 | 3,000 | As scoped |
| Reply handling | Every reply reviewed by a person | Same | Same |
| Reporting | Monthly report | Monthly report plus a fortnightly review call | Custom |
| Initial term | 3 months, then monthly | 3 months, then monthly | Contract |

Prices exclude VAT. Confirm the VAT treatment for B2B services supplied from
Slovenia to UK businesses with your accountant.

**Margin check (Core):** £1,247 against about £480–700 typical cost gives roughly 44–62% margin.
**Margin check (Growth):** £1,947 against about £700–915 cost gives roughly 53–64% margin.

## 4. The pricing psychology behind these numbers

1. **"7" endings, not round numbers.** £1,497, £1,247 and £1,947 look calculated rather
   than arbitrary. Round figures like £1,500 invite haggling ("call it £1,000?"). A
   specific figure suggests it was costed. This is "precise pricing", well-established
   in B2B pricing research.

2. **Staying under the next "thousand".** £1,947 sits just below £2,000 and £1,497
   just below £1,500. MSP owners often set mental budget limits at round
   thousands, and staying under one helps the decision.

3. **Separate setup and retainer.** The setup fee pays for real one-off work
   (domains, warm-up, ICP, copy). Showing it separately makes the monthly figure the one
   they compare month to month, and it filters out buyers who aren't committed.

4. **Three tiers with Growth as the anchor.** Most buyers avoid the cheapest and most
   expensive options. Custom ("from £2,497") makes Growth feel reasonable, and Growth makes
   Core feel safe. Mark **Growth** as "Most chosen" only once that is actually true. Until
   then, use "Recommended for established MSPs".

5. **Anchor against the alternative, not against other agencies.** The real comparison
   is hiring a salesperson: a full salary plus recruitment, management and months of
   ramp-up before the first meeting. Make that point qualitatively on calls. Don't
   put salary figures on the site unless you cite a current, reputable source.

6. **No per-meeting pricing and no guarantees.** Pay-per-meeting attracts poor-fit
   meetings and invites disputes over what counts as "qualified". A fixed fee plus honest
   reporting builds more trust with technical founders, who tend to distrust big promises.

7. **3-month initial term, explained honestly.** Domain warm-up takes 2–3 weeks and the first
   month is largely set-up and learning. A short minimum term protects both sides from
   judging the service on month one. Say so plainly. **This conflicts with the current site
   wording ("no lock-in", "Cancel anytime")**, so change the site, Stripe checkout and Terms
   together.

8. **Optional pilot rather than a discount.** If a prospect hesitates, offer a 90-day Core
   pilot with a written review at day 60, not a lower price. Discounts reset the
   price anchor permanently.

9. **Annual option later.** Once you have results to show, offer annual prepayment at
   "two months free" (10× monthly). Don't offer it before that.

## 5. How to apply it (when approved)

1. Create Stripe Products and Prices in **GBP** (one-off setup price and monthly price
   for each tier). Set the Price IDs in `STRIPE_PRICE_SETUP` / `STRIPE_PRICE_RETAINER`
   (or add per-tier variables).
2. Update the fallback currency and amounts in `app/api/checkout/route.ts`
   (currently `eur`, 100000 / 20000 cents).
3. Update the pricing cards and checkout summary in `app/page.tsx`, the Terms
   (minimum term, refunds, VAT) and `.env.example`.
4. Test with Stripe test-mode keys before switching to live.
