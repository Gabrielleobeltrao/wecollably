import { Link } from "react-router-dom"
import { BrandWordmark } from "../components/BrandIdentity"

const linkClass = "underline underline-offset-2"

export default function PrivacyPolicy() {
  return (
    <div className="min-h-screen bg-[#fdfbff] text-[#2f2b54]">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5 sm:px-10">
        <Link to="/" className="text-2xl font-bold gradient-brand-text"><BrandWordmark /></Link>
        <Link to="/login" className="rounded-full gradient-brand px-5 py-2.5 text-sm font-semibold text-white">Login</Link>
      </header>

      <main className="mx-auto max-w-3xl px-6 pb-20 pt-8 sm:px-10">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#8a7db5]">Legal</p>
        <h1 className="mt-2 text-3xl font-bold sm:text-4xl">Privacy Policy</h1>
        <p className="mt-3 text-sm text-[#746c8d]">Last updated: November 29, 2026</p>

        <article className="mt-9 space-y-5 text-[15px] leading-7 text-[#47415f]">
          <p>
            This Privacy Policy explains how WeCollably collects, uses, stores and shares information when you use our website and creator outreach tools. WeCollably helps creators discover brand contacts, prepare and send pitches from a WeCollably platform address, and manage messages, templates and follow-up workflows.
          </p>
          <p>
            For questions or data requests, contact <a className={linkClass} href="mailto:wecollably@gmail.com">wecollably@gmail.com</a>.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">1. Information we collect</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li><strong>Account and profile information:</strong> name, sign-in email, username, password credential, profile details, social handles and any contact or shipping details you choose to add.</li>
            <li><strong>Creator workspace content:</strong> templates, drafts, AI instructions, brand notes, messages you send or receive, attachments and inbox organization such as categories.</li>
            <li><strong>Social account information:</strong> details you enter manually. If an OAuth connection is enabled and you choose to connect an account, we may receive the profile and channel information described in the authorization screen and the social-data section below.</li>
            <li><strong>Billing and affiliate information:</strong> plan and subscription status, billing period, payment identifiers, referral attribution and commission records. Stripe processes payment details; WeCollably does not store full card numbers.</li>
            <li><strong>Device, security and usage information:</strong> browser and device details, IP address, timestamps, session/security events, feature usage and diagnostic logs.</li>
            <li><strong>Push notification information:</strong> if you enable browser push, the push subscription endpoint and keys, device/install status, permission state and notification preferences needed to deliver and manage notifications.</li>
          </ul>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">2. Email, AI and tracking</h2>
          <p>
            WeCollably provides a platform email address for creator outreach; you do not connect a personal Gmail or Outlook mailbox to send creator pitches. We use email service providers to send messages, receive supported replies, process attachments and report delivery events. Message content, recipients and delivery metadata are processed to provide the inbox and outreach features.
          </p>
          <p>
            Some emails may include an open-tracking pixel or tracked links. When the recipient's email client loads the pixel or follows a tracked link, we may record the related event, time and message. Image blocking, link scanning, proxies and privacy features can make these signals incomplete or inaccurate. An open or click event is not proof that a person read or intentionally clicked a message.
          </p>
          <p>
            When you request an AI draft, we send the instruction you entered and the relevant profile, brand or template context needed for that generation to our AI service provider. The request may include profile values selected for the pitch. We do not send social access tokens as part of an AI prompt. We retain generation records, including prompt/output and token usage, to provide the feature, meter Plus credits, measure platform costs for Max, and investigate misuse.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">3. Google and YouTube API data</h2>
          <p>
            If the YouTube connection is available in your account and you choose to connect it, WeCollably uses Google OAuth and YouTube APIs to read channel information and the analytics needed to populate your creator profile and pitch variables. The current integration requests read-only scopes: <code>youtube.readonly</code> and <code>yt-analytics.readonly</code>. Depending on API access and channel eligibility, this can include channel identifiers and profile details, subscriber, video and view statistics, and selected channel analytics such as watch-time or audience summaries.
          </p>
          <p>
            Direct social account connections are currently marked as coming soon in the creator profile. This section describes the data handling for an OAuth connection when it is enabled; WeCollably does not ask for Google access before a user chooses the connection.
          </p>
          <p>
            We use this data to show your connected channel information in your account and, when you choose to use those profile values, help prepare your creator materials. If you request an AI draft and YouTube-derived values are part of the selected profile context, those values may be sent to the AI service provider only to fulfill that generation request. We do not sell YouTube API data or use it for advertising or generalized advertising profiles. Access tokens are stored encrypted on our server and are not exposed to the browser. We do not ask for YouTube passwords.
          </p>
          <p>
            You can disconnect an integration in your account when that control is available, or revoke access through <a className={linkClass} href="https://security.google.com/settings/security/permissions" target="_blank" rel="noreferrer">Google security settings</a>. You may also contact us at <a className={linkClass} href="mailto:wecollably@gmail.com?subject=YouTube%20data%20deletion">wecollably@gmail.com</a> to request deletion of Google/YouTube data stored by WeCollably. We will delete data after a user request as soon as possible and within 7 calendar days; when access is revoked through Google security settings, we will delete associated stored data as soon as possible and within 30 calendar days. Deleting data from WeCollably does not delete content from your Google or YouTube account.
          </p>
          <p>
            Our use of Google user data is subject to the <a className={linkClass} href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">Google API Services User Data Policy</a>, including its Limited Use requirements. YouTube API use is also subject to the <a className={linkClass} href="https://developers.google.com/youtube/terms/api-services-terms-of-service" target="_blank" rel="noreferrer">YouTube API Services Terms</a>. Google's general privacy information is available in the <a className={linkClass} href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google Privacy Policy</a>.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">4. How we use information</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>Operate accounts, sign-in, profile, brand directory, inbox, templates, drafts and scheduling.</li>
            <li>Send messages you compose or schedule, route supported replies and display message status.</li>
            <li>Generate AI drafts when you request them, meter Plus usage against plan credits, and track Max usage for platform cost reporting without deducting user credits.</li>
            <li>Process subscriptions, gifts, affiliate attribution, commissions and support requests.</li>
            <li>Deliver optional push notifications according to your permission and preferences.</li>
            <li>Secure the service, prevent abuse, troubleshoot issues, improve product reliability and meet legal obligations.</li>
          </ul>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">5. Cookies and referral attribution</h2>
          <p>
            We use essential browser storage and cookies to maintain sessions, protect sign-in flows and remember limited product state. If you arrive through a creator referral link, we may store the referral attribution for up to 30 days so it can be applied if you create an account during that period. You can clear browser data, but doing so may sign you out or remove the pending referral attribution.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">6. Service providers and sharing</h2>
          <p>
            We share information with service providers only as needed to operate features you use. These may include hosting/database providers, email delivery and inbound-mail providers, Stripe for billing, and the AI provider when you request generation. We may also disclose information to comply with law, protect users or the service, respond to abuse or security incidents, or support a business transfer. We do not sell personal information.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">7. Retention and security</h2>
          <p>
            We retain account and workspace information while needed to provide the service, maintain records and resolve disputes. You can request account or data deletion using the contact information below. Some records may be retained where required by law, to prevent fraud or abuse, or to complete financial and security records. We use access controls and technical safeguards, including hashed passwords, encrypted social OAuth tokens and HTTPS in transit. No online service can guarantee absolute security.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">8. Your choices and requests</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>You can edit profile details and manage notification preferences in your account.</li>
            <li>You can disable browser notifications in WeCollably settings or in your browser/device settings.</li>
            <li>You can request access, correction or deletion of your information by emailing <a className={linkClass} href="mailto:wecollably@gmail.com">wecollably@gmail.com</a>.</li>
            <li>You can revoke a Google connection through Google security settings. We will handle associated data deletion under the applicable API policies.</li>
          </ul>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">9. Children</h2>
          <p>WeCollably is not intended for children under 13, and we do not knowingly collect personal information from children under 13. Contact us if you believe a child has provided information to the service.</p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">10. Changes and contact</h2>
          <p>We may update this policy as the product or legal requirements change. We will update the date above and provide notice of material changes when required.</p>
          <p>Privacy and data requests: <a className={linkClass} href="mailto:wecollably@gmail.com">wecollably@gmail.com</a>.</p>
        </article>
      </main>

      <footer className="border-t border-[#efe7ff] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-7 text-sm text-[#615a8a] sm:px-10">
          <span>© {new Date().getFullYear()} <BrandWordmark /></span>
          <nav className="flex items-center gap-5">
            <Link to="/" className="hover:text-[#2f2b54]">Home</Link>
            <Link to="/privacy" className="hover:text-[#2f2b54]">Privacy</Link>
            <Link to="/terms" className="hover:text-[#2f2b54]">Terms</Link>
            <a href="mailto:wecollably@gmail.com" className="hover:text-[#2f2b54]">Contact</a>
          </nav>
        </div>
      </footer>
    </div>
  )
}
