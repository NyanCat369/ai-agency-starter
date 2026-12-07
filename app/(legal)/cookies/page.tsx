import { LegalDocument, legalMetadata } from "@/components/legal";

export const metadata = legalMetadata("Cookie Policy", "How the JKM Growth website uses cookies.");

// Reflects the code as of December 2026: the public site sets no cookies and
// loads no analytics or third-party scripts (fonts are self-hosted). Update
// this page, and add a consent banner, before adding any non-essential cookies.
export default function CookiePolicyPage() {
  return (
    <LegalDocument title="Cookie Policy" lastUpdated="">
      <h2 id="summary">1. Summary</h2>
      <p>
        Our website does not set any cookies for visitors, and uses no analytics, advertising or tracking. The only
        cookie below is set when our own staff sign in to our internal dashboard.
      </p>

      <h2 id="cookies-we-use">2. Cookies we use</h2>
      <table>
        <thead>
          <tr>
            <th>Cookie</th>
            <th>Purpose</th>
            <th>When it is set</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <span className="font-mono">sb-…-auth-token</span>
            </td>
            <td>Keeps authorised JKM Growth staff signed in to our internal dashboard (strictly necessary)</td>
            <td>Only when a team member signs in; it is not set for website visitors</td>
          </tr>
        </tbody>
      </table>

      <h2 id="third-parties">3. Third-party sites</h2>
      <p>
        If you book a call, you are taken to our booking page on Cal.com, which sets its own cookies under its own
        policy.
      </p>

      <h2 id="consent">4. Your choices</h2>
      <p>
        Strictly necessary cookies do not require consent. If we add any other cookies in future, we will ask for your
        consent first and update this page. You can also block or delete cookies in your browser settings.
      </p>

      <h2 id="contact">5. Contact</h2>
      <p>
        Questions about cookies: <a href="mailto:boris@jkmgrowth.com">boris@jkmgrowth.com</a>
      </p>
    </LegalDocument>
  );
}
