import { Link } from "react-router-dom"

export default function TermsOfService() {
  return (
    <>
      {/* HEADER */}
      <header className="flex items-center justify-between max-w-6xl mx-auto px-6 sm:px-10 py-5">
        <Link
          to="/"
          className="text-2xl font-bold gradient-brand-text"
        >
          WeCollably
        </Link>
        <Link
          to="/login"
          className="text-sm font-semibold text-white px-5 py-2.5 rounded-lg shadow hover:opacity-90 transition gradient-brand"
        >
          Login
        </Link>
      </header>

      {/* PAGE CONTENT */}
      <main className="max-w-3xl mx-auto px-6 sm:px-10 pb-24 pt-10 text-black">
        <h1 className="text-3xl font-bold mb-6 text-black">Terms of Service</h1>
        <p className="text-sm mb-10 text-black">
          Last updated: June, 2026
        </p>

        <section className="space-y-6 text-base leading-relaxed text-black">
          {/* ============ 1. AGREEMENT ============ */}
          <h2 className="text-xl font-semibold text-black">1. Agreement to terms</h2>
          <p>
            By creating an account or using WeCollably, you agree to these Terms of
            Service. If you do not agree, do not use the platform.
          </p>

          {/* ============ 2. YOUR ACCOUNT ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">2. Your account</h2>
          <p>
            You're responsible for the activity in your account and for keeping
            your login credentials secure. You must verify the email you sign up
            with — accounts using unverified, disposable, or platform-generated
            (<code>@wecollably.com</code>) addresses are blocked.
          </p>
          <p>
            You must be at least 13 years old to use WeCollably, and you confirm
            that the personal and brand-collaboration information you enter is
            accurate.
          </p>

          {/* ============ 3. EMAIL USE ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">3. Email use &amp; outreach rules</h2>
          <p>
            When you send emails through WeCollably, those emails go out from
            your <code>&lt;username&gt;@wecollably.com</code> address using our
            outbound email provider. By sending you confirm:
          </p>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>
              You will follow all applicable anti-spam laws (CAN-SPAM, CASL,
              GDPR, LGPD, and equivalents) — including disclosing your identity,
              honoring opt-out requests, and only contacting recipients who can
              legitimately receive your message.
            </li>
            <li>
              You will not use WeCollably to send illegal content, harassment,
              threats, deceptive pitches, malware, or unsolicited bulk
              commercial email to recipients outside the platform's brand
              directory or your own opted-in contacts.
            </li>
            <li>
              You will not misrepresent your identity or affiliation when
              contacting brands.
            </li>
            <li>
              You will not use the platform email address (
              <code>@wecollably.com</code>) to register for unrelated third-party
              services, recover passwords elsewhere, or otherwise treat the
              platform as a disposable inbox provider.
            </li>
          </ul>
          <p>
            If our delivery provider or recipients flag your behavior as abusive
            (high bounce rates, complaints, spam reports), we may suspend
            outgoing email, pause your account, or terminate the subscription
            without refund.
          </p>

          {/* ============ 4. SOCIAL CONNECTIONS ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">4. Social account connections</h2>
          <p>
            If you connect Instagram, TikTok, or YouTube, you authorize us to
            read the public stats and metadata listed in the Privacy Policy. You
            confirm that you have the right to grant that permission and that
            the connected accounts belong to you.
          </p>
          <p>
            You can disconnect any social account at any time inside your
            profile. We will stop syncing data on disconnect, though previously
            cached stats may remain in templates you already saved.
          </p>

          {/* ============ 5. AI ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">5. AI-generated content</h2>
          <p>
            WeCollably can generate template drafts using OpenAI. AI output is
            provided as-is — you remain responsible for reviewing every
            generated message before it is sent. We make no warranty that
            generated text is accurate, appropriate, or compliant with any
            specific brand's outreach policy.
          </p>
          <p>
            AI usage is metered by per-plan credits. Once your credits are
            exhausted you can still write templates by hand or upgrade to a tier
            with more credits.
          </p>

          {/* ============ 6. INTELLECTUAL PROPERTY ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">6. Intellectual property</h2>
          <p>
            WeCollably's code, UI, branding, and brand directory belong to us.
            Your templates, pitches, attachments, brand notes, and reply content
            belong to you. By using the service you give us a limited license to
            store, process, and transmit that content only to operate the
            service for you (for example: sending an email you composed,
            displaying a brand reply in your inbox, indexing your templates for
            the variable picker).
          </p>

          {/* ============ 7. SERVICE AVAILABILITY ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">7. Service availability</h2>
          <p>
            WeCollably is provided “as is.” We may add, change, or remove
            features, or stop offering the service, at any time. We are not
            liable for lost revenue, missed brand collaborations, downtime,
            email deliverability issues, spam filters at the recipient's
            provider, or third-party API changes (Resend, Stripe, OpenAI,
            Google, Meta, TikTok) that affect features.
          </p>

          {/* ============ 8. BILLING ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">8. Billing &amp; subscriptions</h2>
          <p>
            Free accounts are free. Paid plans (Pro, Plus, Max) renew
            automatically each billing cycle through Stripe. You can cancel from
            your billing settings at any time — your subscription stays active
            until the end of the period you already paid for, after which the
            account drops back to Free.
          </p>
          <p>
            Prices and feature limits per tier may change. Existing subscribers
            are notified before increases take effect at their next renewal.
          </p>

          {/* ============ 9. TERMINATION ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">9. Termination</h2>
          <p>
            You can stop using WeCollably at any time and request deletion of
            your account and stored data by emailing{" "}
            <a href="mailto:wecollably@gmail.com" className="underline">
              wecollably@gmail.com
            </a>
            . Deletion is processed within 30 days.
          </p>
          <p>
            We may suspend or terminate accounts that break these Terms, abuse
            the platform email, create security or legal risk, or fail payment.
            On termination, your stored content may be deleted; we may keep
            minimal logs as required by law.
          </p>

          {/* ============ 10. CONTACT ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">10. Contact</h2>
          <p>
            Questions about these Terms:{" "}
            <a href="mailto:wecollably@gmail.com" className="underline">
              wecollably@gmail.com
            </a>
            .
          </p>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="flex flex-col sm:flex-row items-center justify-between max-w-6xl mx-auto px-6 sm:px-10 py-10 text-sm text-[#615a8a]">
        <div className="text-center sm:text-left">
          © 2026 WeCollably ·{" "}
          <a href="/privacy" className="hover:underline">
            Privacy
          </a>{" "}
          ·{" "}
          <a href="/terms" className="hover:underline">
            Terms
          </a>
        </div>

        {/* SOCIAL ICONS */}
        <div className="flex gap-4 mt-4 sm:mt-0">
          {/* Instagram */}
          <a
            href="https://instagram.com/seuPerfil"
            target="_blank"
            rel="noopener noreferrer"
            className="p-2 rounded-full gradient-brand text-white hover:opacity-90 transition"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
            >
              <rect x="3" y="3" width="18" height="18" rx="5" />
              <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
              <circle
                cx="17.5"
                cy="6.5"
                r="1"
                fill="currentColor"
                stroke="none"
              />
            </svg>
          </a>

          {/* TikTok */}
          <a
            href="https://tiktok.com/@seuPerfil"
            target="_blank"
            rel="noopener noreferrer"
            className="p-2 rounded-full gradient-brand text-white hover:opacity-90 transition"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
              <path d="M21 8.5a7.5 7.5 0 0 1-5.2-2.1V16a6 6 0 1 1-6-6 6.5 6.5 0 0 0 .8 0v3a3 3 0 1 0 3 3V2h3a4.5 4.5 0 0 0 4.4 4.1V8.5z" />
            </svg>
          </a>
        </div>
      </footer>
    </>
  )
}
