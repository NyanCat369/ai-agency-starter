import { LegalDocument, Missing, legalMetadata } from "@/components/legal";

export const metadata = legalMetadata("Privacy Policy", "How JKM Growth collects and uses personal information.");

export default function PrivacyPolicyPage() {
  return (
    <LegalDocument title="Privacy Policy" lastUpdated="">
      <p>
        This policy explains how JKM Growth collects and uses personal information when you visit our website, send us
        an enquiry or become a client.
      </p>

      <h2 id="who-we-are">1. Who we are</h2>
      <p>
        JKM Growth is the trading name of <Missing>registered company name and legal form</Missing>, registered in{" "}
        <Missing>country of registration</Missing> under company number <Missing>registration number</Missing>, VAT
        number <Missing>VAT ID</Missing>, with its registered office at <Missing>registered address</Missing>.
      </p>
      <p>
        We are the controller of the personal information described in this policy. You can contact us about privacy at{" "}
        <Missing>privacy contact email</Missing>.
      </p>

      <h2 id="what-we-collect">2. Information we collect</h2>
      <ul>
        <li>
          <strong>Enquiries:</strong> your name, work email address, phone number (optional), company name and the
          message you send through our website enquiry form or our hosted forms.
        </li>
        <li>
          <strong>Clients:</strong> contact and billing details, and the information needed to deliver our services.
          Payments are processed by Stripe; we do not receive or store full card details.
        </li>
        <li>
          <strong>Security data:</strong> your IP address and email address are used briefly to limit repeated
          submissions and protect our forms from abuse. They are stored only in an irreversible, hashed form for up
          to one hour.
        </li>
      </ul>

      <h2 id="how-we-use-it">3. How we use it and our lawful basis</h2>
      <table>
        <thead>
          <tr>
            <th>Purpose</th>
            <th>Lawful basis</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Replying to your enquiry and arranging an introductory call</td>
            <td>
              Legitimate interests (responding to business enquiries) and steps taken at your request before entering
              a contract
            </td>
          </tr>
          <tr>
            <td>
              Using an AI service to summarise your enquiry and help us prioritise it. A member of our team decides how
              to follow up; this does not produce decisions with legal or similarly significant effects for you.{" "}
              <Missing>confirm this reflects your process</Missing>
            </td>
            <td>Legitimate interests (handling enquiries efficiently)</td>
          </tr>
          <tr>
            <td>Providing services to clients, invoicing and payment</td>
            <td>Contract; legal obligation (accounting and tax records)</td>
          </tr>
          <tr>
            <td>Protecting our website from spam and abuse</td>
            <td>Legitimate interests (security)</td>
          </tr>
        </tbody>
      </table>
      <p>
        <Missing>legitimate interests assessment reference, once completed</Missing>
      </p>

      <h2 id="sharing">4. Who we share it with</h2>
      <p>
        We use the following service providers to run our website and services. They process personal information on
        our behalf under contract. <Missing>confirm each provider, that a data processing agreement is in place, and the data location</Missing>
      </p>
      <table>
        <thead>
          <tr>
            <th>Provider</th>
            <th>Purpose</th>
            <th>Location</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Vercel</td>
            <td>Website hosting</td>
            <td>
              <Missing>confirm</Missing>
            </td>
          </tr>
          <tr>
            <td>Supabase</td>
            <td>Database for enquiries and client records</td>
            <td>
              <Missing>project region</Missing>
            </td>
          </tr>
          <tr>
            <td>Anthropic</td>
            <td>AI processing of enquiry text</td>
            <td>
              <Missing>confirm</Missing>
            </td>
          </tr>
          <tr>
            <td>Resend</td>
            <td>Internal email notifications about new enquiries</td>
            <td>
              <Missing>confirm</Missing>
            </td>
          </tr>
          <tr>
            <td>Stripe</td>
            <td>Payments and billing</td>
            <td>
              <Missing>confirm</Missing>
            </td>
          </tr>
          <tr>
            <td>Tally</td>
            <td>Hosted enquiry forms (where used)</td>
            <td>
              <Missing>confirm</Missing>
            </td>
          </tr>
          <tr>
            <td>Upstash</td>
            <td>Abuse protection (hashed identifiers only)</td>
            <td>
              <Missing>database region</Missing>
            </td>
          </tr>
        </tbody>
      </table>
      <p>We do not sell personal information.</p>

      <h2 id="transfers">5. International transfers</h2>
      <p>
        Some providers process data outside the UK and the European Economic Area. Where they do, we rely on{" "}
        <Missing>transfer mechanism for each provider, e.g. adequacy regulations, the UK International Data Transfer Addendum or EU Standard Contractual Clauses</Missing>
        .
      </p>

      <h2 id="retention">6. How long we keep it</h2>
      <ul>
        <li>
          Enquiries that do not become clients: <Missing>retention period</Missing>
        </li>
        <li>
          Client records: <Missing>retention period</Missing>
        </li>
        <li>
          Accounting records: <Missing>statutory period</Missing>
        </li>
      </ul>

      <h2 id="data-protection">7. Your rights</h2>
      <p>
        Under UK and EU data protection law you have the right to access your personal information, have it corrected
        or erased, restrict or object to its use (including for direct marketing, at any time), and receive it in a
        portable format. Where we rely on consent, you can withdraw it at any time. To exercise these rights, contact{" "}
        <Missing>privacy contact email</Missing>.
      </p>
      <p>
        You can complain to the UK Information Commissioner&apos;s Office (
        <a href="https://ico.org.uk" rel="noopener noreferrer">
          ico.org.uk
        </a>
        ) or to the Information Commissioner of the Republic of Slovenia (
        <a href="https://www.ip-rs.si" rel="noopener noreferrer">
          ip-rs.si
        </a>
        ). We would appreciate the chance to address your concern first.
      </p>
      <p>
        UK representative: <Missing>name and contact details, if a UK representative is appointed under Article 27 UK GDPR</Missing>
      </p>

      <h2 id="outreach">8. If we contacted you about our services</h2>
      <p>
        <Missing>
          To be completed before any outbound campaign begins: where we obtained your business contact details, the
          legitimate interests we rely on, how to opt out, and how long we keep the data
        </Missing>
      </p>

      <h2 id="cookies">9. Cookies</h2>
      <p>
        See our <a href="/cookies">Cookie Policy</a>.
      </p>

      <h2 id="changes">10. Changes to this policy</h2>
      <p>We will post any changes on this page and update the date above.</p>
    </LegalDocument>
  );
}
