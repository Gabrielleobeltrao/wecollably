import { Link } from "react-router-dom"
import { BrandWordmark } from "../components/BrandIdentity"

const linkClass = "underline underline-offset-2"

export default function TermsOfService() {
  return (
    <div className="min-h-screen bg-[#fdfbff] text-[#2f2b54]">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5 sm:px-10">
        <Link to="/" className="text-2xl font-bold gradient-brand-text"><BrandWordmark /></Link>
        <Link to="/login" className="rounded-full gradient-brand px-5 py-2.5 text-sm font-semibold text-white">Login</Link>
      </header>

      <main className="mx-auto max-w-3xl px-6 pb-20 pt-8 sm:px-10">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#8a7db5]">Legal</p>
        <h1 className="mt-2 text-3xl font-bold sm:text-4xl">Terms of Service</h1>
        <p className="mt-3 text-sm text-[#746c8d]">Last updated: November 29, 2026</p>

        <article className="mt-9 space-y-5 text-[15px] leading-7 text-[#47415f]">
          <p>
            These Terms govern your access to and use of WeCollably. By creating an account or using the service, you agree to them. If you do not agree, do not use WeCollably.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">1. Accounts and eligibility</h2>
          <p>
            You must provide accurate account information, protect your sign-in credentials and be at least 13 years old. You are responsible for activity performed through your account and for keeping your profile information current.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">2. Outreach and platform email</h2>
          <p>
            Creator outreach is sent from the WeCollably platform email address associated with your account. WeCollably is not a personal Gmail or Outlook mailbox and should not be used to register for unrelated services or recover passwords elsewhere. Replies to supported outreach messages are handled in the WeCollably inbox.
          </p>
          <p>When using email, you agree that you will:</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>Follow applicable email, privacy, advertising and anti-spam laws, including honoring opt-out or do-not-contact requests where required.</li>
            <li>Use accurate identity and contact information and send messages only to recipients you have a lawful basis to contact.</li>
            <li>Not send unlawful, deceptive, abusive, threatening, harmful or unsolicited bulk messages, or use the service to distribute malware or phishing content.</li>
            <li>Review recipients, subject lines, links, attachments and message content before sending, including AI-generated content.</li>
          </ul>
          <p>
            Email delivery depends on recipient mail systems and provider signals. WeCollably cannot guarantee inbox placement, opens, clicks, replies or brand collaborations. Open and click tracking may be incomplete or inaccurate because of recipient email-client behavior and privacy tools. We may limit or suspend sending when provider feedback or account behavior indicates abuse, high bounce rates or security risk.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">3. Plans, usage and billing</h2>
          <p>
            We offer Free, Pro, Plus and Max access with plan-specific limits and features. The current plan cards describe monthly email, AI-credit and template allowances. Plus currently includes 450 AI credits and Max 900 AI credits per billing cycle. AI credits are deducted using an estimate of provider cost by provider, model and reported usage. Plus and Max include automated follow-up features. Limits, prices and features may change, subject to applicable notice requirements.
          </p>
          <p>
            Paid subscriptions are billed through Stripe and may renew automatically as shown at checkout. You can manage or cancel an eligible Stripe subscription through Billing &amp; Payments. Administrator-granted or gifted access may not have a Stripe subscription or customer portal and may have a set expiration date instead. Cancellation generally takes effect at the end of the paid billing period, subject to the checkout terms and applicable law.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">4. AI-generated content</h2>
          <p>
            AI tools can create starting drafts from instructions and relevant profile or brand context. AI output may be incomplete, inaccurate or unsuitable. You are responsible for reviewing and editing any output before saving or sending it. AI operations consume plan credits according to estimated provider cost. Unused credits do not roll over unless the applicable plan terms state otherwise.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">5. Social account connections and YouTube</h2>
          <p>
            Social profile information can be entered manually. If direct account connections are made available and you choose to use them, you authorize the requested provider access and confirm you have the right to connect that account. WeCollably's described YouTube connection is read-only and does not upload, edit or delete YouTube content.
          </p>
          <p>
            If you use YouTube API features, you also agree to comply with the <a className={linkClass} href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube Terms of Service</a> and the <a className={linkClass} href="https://developers.google.com/youtube/terms/api-services-terms-of-service" target="_blank" rel="noreferrer">YouTube API Services Terms of Service</a>. You may disconnect access in your account when that control is available or revoke it through your Google account settings. Our handling of Google data is described in the <Link className={linkClass} to="/privacy">Privacy Policy</Link>.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">6. Your content and our service</h2>
          <p>
            You retain rights to the messages, templates, notes and other content you create, subject to rights you may have granted to others. You give WeCollably permission to host, process and transmit that content only as reasonably needed to operate the features you request, protect the service and comply with law. WeCollably's software, design, brand and directory remain owned by WeCollably or its licensors.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">7. Availability and changes</h2>
          <p>
            We may change or discontinue features, plans or limits. WeCollably is provided subject to availability. We are not responsible for delays or failures caused by third-party providers, recipient mail systems, social platform API changes, network outages or circumstances outside our reasonable control.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">8. Suspension and termination</h2>
          <p>
            You may stop using the service and request account deletion by emailing <a className={linkClass} href="mailto:wecollably@gmail.com">wecollably@gmail.com</a>. We may restrict or terminate access for violations of these Terms, abuse, security or legal risk, or unpaid charges. Information may be retained where required for legal, financial, security or abuse-prevention purposes, as explained in the Privacy Policy.
          </p>

          <h2 className="pt-5 text-xl font-bold text-[#2f2b54]">9. Contact</h2>
          <p>Questions about these Terms: <a className={linkClass} href="mailto:wecollably@gmail.com">wecollably@gmail.com</a>.</p>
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
