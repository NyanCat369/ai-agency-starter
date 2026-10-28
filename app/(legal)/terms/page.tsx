import { LegalDocument, Missing, legalMetadata } from "@/components/legal";

export const metadata = legalMetadata("Terms of Service", "Terms for JKM Growth's business services.");

export default function TermsPage() {
  return (
    <LegalDocument title="Terms of Service" lastUpdated="">
      <h2 id="about">1. About these terms</h2>
      <p>
        These terms apply when a business (&ldquo;you&rdquo;) buys services from{" "}
        <Missing>registered company name</Missing>, trading as JKM Growth (&ldquo;we&rdquo;, &ldquo;us&rdquo;). Our
        services are for businesses only and are not offered to consumers.
      </p>

      <h2 id="services">2. Our services</h2>
      <p>
        We provide managed outbound prospecting and appointment setting as described on our website and in your
        proposal or order. The proposal or order sets out the agreed scope. If it conflicts with these terms, the
        proposal or order takes priority. <Missing>confirm</Missing>
      </p>

      <h2 id="results">3. Results</h2>
      <p>
        Outreach results depend on your market, offer and many factors outside our control. We do not guarantee a
        specific number of replies, meetings or sales. <Missing>confirm</Missing>
      </p>

      <h2 id="fees">4. Fees and payment</h2>
      <p>
        Fees are those shown at checkout or in your proposal: a one-off setup fee and a monthly fee, billed through
        Stripe. Prices <Missing>include / exclude</Missing> VAT. <Missing>VAT treatment for UK and EU business clients</Missing>
      </p>
      <p>
        Late payment: <Missing>terms</Missing>
      </p>

      <h2 id="term">5. Term and cancellation</h2>
      <p>
        <Missing>
          minimum term and notice period. Note: the website currently says &ldquo;Cancel anytime&rdquo; and &ldquo;no
          lock-in&rdquo;; these terms must match whatever you decide
        </Missing>
      </p>
      <p>
        Refunds of the setup fee: <Missing>policy</Missing>
      </p>

      <h2 id="your-responsibilities">6. Your responsibilities</h2>
      <ul>
        <li>Give us accurate information about your business, services and ideal clients.</li>
        <li>Review and approve messaging before campaigns go live.</li>
        <li>Tell us promptly about any opt-out or data request you receive in connection with our campaigns.</li>
        <li>Attend, or reschedule in good time, the meetings we arrange for you.</li>
      </ul>

      <h2 id="data-protection">7. Data protection</h2>
      <p>
        Where we process personal data on your behalf, we will both sign a data processing agreement before
        processing begins. <Missing>data processing agreement template</Missing>
      </p>

      <h2 id="ip">8. Intellectual property</h2>
      <p>
        <Missing>ownership of campaign copy, prospect lists and reports</Missing>
      </p>

      <h2 id="liability">9. Liability</h2>
      <p>
        <Missing>liability cap and exclusions (take legal advice)</Missing>
      </p>

      <h2 id="law">10. Governing law</h2>
      <p>
        <Missing>governing law and courts</Missing>
      </p>

      <h2 id="contact">11. Contact</h2>
      <p>
        <Missing>contact email and registered address</Missing>
      </p>
    </LegalDocument>
  );
}
