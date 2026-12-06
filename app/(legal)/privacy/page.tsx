import { LegalDocument, Missing, legalMetadata } from "@/components/legal";

export const metadata = legalMetadata("Privacy Policy", "How JKM Growth collects and uses personal information.");

const PRIVACY_EMAIL = "boris@jkmgrowth.com";

function Email() {
  return <a href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a>;
}

export default function PrivacyPolicyPage() {
  return (
    <LegalDocument title="Privacy Policy" lastUpdated="">
      <p>
        This policy explains what personal information JKM Growth holds, why, and what you can do about it. It covers
        three groups of people: visitors to our website, people at businesses we contact by email, and our clients.
      </p>

      <h2 id="who-we-are">1. Who we are</h2>
      <p>
        JKM Growth is operated by Boris Jakimovski and based in Ljubljana, Slovenia (EU). The legal entity is{" "}
        <Missing>COMPANY NAME AND REGISTRATION NUMBER</Missing>, <Missing>POSTAL ADDRESS</Missing>.
      </p>
      <p>
        We are the controller of the information described here. For anything about this policy or your data, email{" "}
        <Email />.
      </p>

      <h2 id="visitors">2. Website visitors</h2>
      <p>
        Our hosting provider, Vercel, records basic technical details when you load a page, such as your IP address,
        browser type and the pages requested. We use this only to run the site and keep it secure. Our legal basis is
        legitimate interests (operating a secure website).
      </p>
      <p>We do not use cookies, analytics or tracking on this website. See section 9.</p>

      <h2 id="prospects">3. People we contact about our services</h2>
      <p>
        We email people at businesses in the UK and US who we think may be interested in our outreach services. If you
        received an email from us, this section explains where we got your details. You did not give them to us
        directly, so this is our notice under Article 14 of the GDPR and UK GDPR.
      </p>
      <h3>What we hold</h3>
      <p>
        Your name, job title, company, work email address, company website, city, and short notes about your business
        taken from public sources.
      </p>
      <h3>Where it comes from</h3>
      <p>Public business sources, such as your company&apos;s website, and the business contact database Apollo.io.</p>
      <h3>Why we use it and our legal basis</h3>
      <p>
        To contact you about our services, business to business. Our legal basis is legitimate interests (Article
        6(1)(f) GDPR and UK GDPR): we have a genuine interest in offering our services to businesses that may need
        them, we use work contact details only, and you can opt out at any time.
      </p>
      <h3>How to opt out</h3>
      <p>
        Reply &ldquo;not interested&rdquo; to any of our emails, or email <Email />. We will add your email address to
        our suppression list and never email you again.
      </p>
      <h3>How long we keep it</h3>
      <p>
        If you don&apos;t reply, we delete your details within 12 months. If you opt out, we keep only your email address
        on our suppression list, so that we never contact you again.
      </p>

      <h2 id="clients">4. Clients</h2>
      <p>
        If you book a call or become a client, we hold your contact details, the details of your booking, our emails
        with you, and the contract, invoicing and business information needed to deliver our services.
      </p>
      <p>
        Our legal basis is taking steps at your request before a contract and performing the contract, and our legal
        obligations for accounting and tax records.
      </p>

      <h2 id="ai">5. Use of AI</h2>
      <p>
        We use Anthropic&apos;s AI service to help draft our emails, using the information described above. It does not
        make decisions about you.
      </p>

      <h2 id="providers">6. Service providers</h2>
      <p>
        We use these providers to run our business. Those acting for us process data only on our instructions and under
        a contract. We do not sell personal information.
      </p>
      <table>
        <thead>
          <tr>
            <th>Provider</th>
            <th>What for</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Vercel</td>
            <td>Website hosting</td>
          </tr>
          <tr>
            <td>Supabase</td>
            <td>Database for prospect and client records</td>
          </tr>
          <tr>
            <td>Google Workspace</td>
            <td>Email</td>
          </tr>
          <tr>
            <td>Cal.com</td>
            <td>Call bookings</td>
          </tr>
          <tr>
            <td>Anthropic</td>
            <td>AI help with drafting emails</td>
          </tr>
          <tr>
            <td>Apollo.io</td>
            <td>Business contact data</td>
          </tr>
          <tr>
            <td>Upstash</td>
            <td>Rate limiting to protect our sign-in and forms from abuse (stores scrambled identifiers only)</td>
          </tr>
        </tbody>
      </table>

      <h2 id="transfers">7. International transfers</h2>
      <p>
        Several of these providers are based in the US, so your data may be handled outside the UK and the European
        Economic Area. When that happens we rely on one of two safeguards: the country or provider is officially
        recognised as protecting data to an equivalent standard (an &ldquo;adequacy&rdquo; decision, such as the EU&ndash;US
        Data Privacy Framework and its UK extension), or the provider has signed the standard contract terms approved by
        the European Commission and the UK (Standard Contractual Clauses). Email us for more detail.
      </p>

      <h2 id="rights">8. Your rights</h2>
      <p>You have the right to:</p>
      <ul>
        <li>ask for a copy of the information we hold about you</li>
        <li>have it corrected</li>
        <li>have it deleted</li>
        <li>object to our use of it, including for direct marketing, at any time</li>
      </ul>
      <p>
        To use any of these rights, email <Email />. We will reply within one month.
      </p>
      <p>
        You can also complain to the Information Commissioner of the Republic of Slovenia (
        <a href="https://www.ip-rs.si" rel="noopener noreferrer">
          ip-rs.si
        </a>
        ) or, in the UK, the Information Commissioner&apos;s Office (
        <a href="https://ico.org.uk" rel="noopener noreferrer">
          ico.org.uk
        </a>
        ). We would appreciate the chance to sort it out first.
      </p>

      <h2 id="cookies">9. Cookies</h2>
      <p>
        Our website does not set any cookies for visitors. If that changes, we will update this policy and our{" "}
        <a href="/cookies">Cookie Policy</a>, and ask for your consent where the law requires it.
      </p>

      <h2 id="changes">10. Changes to this policy</h2>
      <p>We will post any changes on this page and update the date at the top.</p>
    </LegalDocument>
  );
}
