import { Link } from "react-router-dom"

export default function PrivacyPolicy() {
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
        <h1 className="text-3xl font-bold mb-6 text-black">Privacy Policy</h1>
        <p className="text-sm mb-10 text-black">
          Last updated: June, 2026
        </p>

        <section className="space-y-6 text-base leading-relaxed text-black">
          <p>
            WeCollably (“we”, “our”, “us”) is a platform that helps creators organize
            outreach to brands: find verified PR contacts, send email pitches from
            your own @wecollably.com address, receive replies in one inbox, and
            automate follow-ups.
          </p>

          {/* ============ 1. WHAT WE COLLECT ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">1. Information we collect</h2>
          <p>
            We collect information that you provide directly to us when you create an
            account and use the platform:
          </p>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>
              <strong>Account &amp; profile:</strong> name, email address you sign up
              with, password (hashed), username, phone, country, city, shipping
              addresses, and any social handles, bios, or niches you add to your
              creator profile.
            </li>
            <li>
              <strong>Outreach content:</strong> email templates, AI prompts you
              type, brand notes, attachments you upload, and the messages you send
              and receive through the platform.
            </li>
            <li>
              <strong>Verified social data</strong> (only if you choose to connect
              Instagram, TikTok, or YouTube): handles, follower counts, view
              counts, engagement metrics, and basic demographics returned by the
              respective platform API.
            </li>
            <li>
              <strong>Billing:</strong> if you subscribe to a paid plan, Stripe
              processes your payment. We only receive subscription status, plan
              identifier, and billing period — no card numbers.
            </li>
            <li>
              <strong>Technical &amp; usage:</strong> IP address, browser/device
              info, timestamps, and pages visited. Used for security, abuse
              prevention, and product analytics.
            </li>
          </ul>

          {/* ============ 2. EMAIL INFRASTRUCTURE ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">2. Email infrastructure</h2>
          <p>
            WeCollably operates its own email pipeline — you do <strong>not</strong>{" "}
            connect a Gmail or Outlook account. When you sign up you receive a
            platform address <code>&lt;your-username&gt;@wecollably.com</code> that we
            use for sending and receiving brand outreach.
          </p>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>
              <strong>Outbound</strong> (creator → brand) is delivered through{" "}
              <a
                href="https://resend.com"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                Resend
              </a>
              . Resend acts as a data processor on our behalf. Subject lines, HTML
              body, recipient address, and the open-tracking pixel we attach pass
              through their service.
            </li>
            <li>
              <strong>Inbound</strong> (brand → creator) is received via the same
              provider's Inbound Email feature. Resend stores the raw message; we
              fetch the html/text + attachments and write them into your inbox so
              you see brand replies threaded with your sends.
            </li>
            <li>
              <strong>Attachments</strong> (sent or received) are stored as
              encrypted-at-rest binaries inside our MongoDB database using the
              GridFS protocol. They're only retrievable by you (or admins
              investigating abuse) through authenticated endpoints.
            </li>
            <li>
              We log delivery events (sent, delivered, bounced, complained, opened)
              for each outbound to help you understand which pitches landed. The
              tracking pixel is a 1×1 transparent image embedded in the email —
              you can read more about how brands see it under the “Email tracking”
              section below.
            </li>
          </ul>

          {/* ============ 3. SOCIAL OAUTH ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">3. Social account connections</h2>
          <p>
            To verify the follower counts and engagement numbers you show to
            brands, you can optionally connect Instagram, TikTok, and YouTube using
            standard OAuth flows. Connecting is always optional — the platform
            works without it. We never post on your behalf.
          </p>

          <h3 className="text-lg font-semibold mt-6 text-black">Scopes we request</h3>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>
              <strong>YouTube</strong> (Google OAuth) —{" "}
              <code>youtube.readonly</code> and{" "}
              <code>yt-analytics.readonly</code> to read your channel ID, video
              stats, and demographic breakdown that we expose as template
              variables.
            </li>
            <li>
              <strong>Instagram</strong> (Meta OAuth) —{" "}
              <code>instagram_basic</code>,{" "}
              <code>pages_show_list</code>,{" "}
              <code>pages_read_engagement</code>, and{" "}
              <code>business_management</code> to read your professional account
              handle, follower count, and content insights.
            </li>
            <li>
              <strong>TikTok</strong> (Login Kit) —{" "}
              <code>user.info.basic</code>,{" "}
              <code>user.info.profile</code>,{" "}
              <code>user.info.stats</code>, and <code>video.list</code> to read
              your handle, follower count, average views, and the public video
              list used to compute engagement.
            </li>
          </ul>

          <h3 className="text-lg font-semibold mt-6 text-black">How we use this data</h3>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>
              We expose verified numbers (followers, average views, engagement
              rate) as template variables you can drop into your pitch.
            </li>
            <li>
              We add a “Verified by &lt;platform&gt;” inline badge to outbound
              emails so brands trust the numbers you show.
            </li>
            <li>
              We do <strong>not</strong> sell, share, or use this data for
              advertising, and we do <strong>not</strong> use it to train AI
              models.
            </li>
            <li>
              You can disconnect any connected account from your profile at any
              time. After disconnecting we stop refreshing the data and you can
              also revoke our access directly on the provider's account-permissions
              page.
            </li>
          </ul>
          <p>
            Our use of data obtained from Google APIs adheres to the{" "}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements.
          </p>

          {/* ============ 4. AI ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">4. AI template generator</h2>
          <p>
            When you use the “generate template with AI” feature, the short brief
            you type, the variable values available on your account
            (name, niche, social stats), and the brand context are sent to{" "}
            <a
              href="https://openai.com"
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              OpenAI
            </a>
            's GPT-4o-mini model so it can write a subject + body for you.
          </p>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>
              We do <strong>not</strong> send your inbox, attachments, or social
              tokens to OpenAI.
            </li>
            <li>
              OpenAI acts as a data processor and, per their{" "}
              <a
                href="https://openai.com/policies/api-data-usage-policies"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                API data-usage policy
              </a>
              , does not train models on data submitted via their API.
            </li>
            <li>
              The full AI call log (prompt + response + tokens used) is stored on
              our servers for billing, credit accounting, and abuse review. Only
              you and our admins can see it.
            </li>
          </ul>

          {/* ============ 5. EMAIL TRACKING ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">5. Email tracking</h2>
          <p>
            Every outbound email you send has a 1×1 transparent tracking pixel
            embedded in the HTML. When a recipient opens the email, their email
            client requests the pixel and we record an “open” event so you can see
            engagement. This is industry-standard practice and disclosed here for
            transparency.
          </p>
          <p>
            We do <strong>not</strong> track link clicks unless you explicitly add
            a tracked link, and we strip the pixel when serving the email back to
            you in the inbox so reading your own outbox doesn't fake-open the
            message.
          </p>

          {/* ============ 6. HOW WE USE ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">6. How we use your information</h2>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>Authenticate you and let you sign in securely.</li>
            <li>Send and receive emails you explicitly compose or schedule.</li>
            <li>Display brand replies, conversation threads, and delivery status.</li>
            <li>Help you manage contact lists, templates, and notes about each brand.</li>
            <li>Surface verified social stats inside templates.</li>
            <li>Improve core features (deliverability, AI prompts, scheduling).</li>
            <li>Maintain security, prevent abuse, and comply with legal obligations.</li>
          </ul>

          {/* ============ 7. STORAGE & SECURITY ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">7. How we store and protect data</h2>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>
              Account data, conversations, and attachments are stored in MongoDB
              Atlas on AWS infrastructure. Atlas backs the database up daily.
            </li>
            <li>
              Passwords are hashed with industry-standard algorithms — never
              stored in plain text.
            </li>
            <li>
              OAuth refresh tokens for social platforms are encrypted at rest
              using AES-256-GCM with a server-side key never exposed to the
              browser.
            </li>
            <li>
              All traffic between you and our servers is encrypted in transit
              (HTTPS / TLS).
            </li>
            <li>
              Production access is restricted to authorized engineers and
              auditable.
            </li>
          </ul>

          {/* ============ 8. YOUR CHOICES ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">8. Your choices and control</h2>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>
              You can disconnect any social account from your profile at any time.
              After disconnecting we stop syncing data and you can also revoke our
              access from the provider's account-permissions page
              (e.g.{" "}
              <a
                href="https://myaccount.google.com/permissions"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                myaccount.google.com/permissions
              </a>{" "}
              for Google).
            </li>
            <li>
              You can request deletion of your WeCollably account and all
              associated data by contacting us at{" "}
              <a href="mailto:wecollably@gmail.com" className="underline">
                wecollably@gmail.com
              </a>
              . We honor deletion requests within 30 days, except where retention
              is legally required.
            </li>
            <li>
              You can edit or delete brand notes, templates, and addresses
              directly inside the dashboard.
            </li>
            <li>
              You can pause auto follow-ups, archive conversations, or delete
              individual messages at any time.
            </li>
          </ul>

          {/* ============ 9. CHILDREN ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">9. Children's privacy</h2>
          <p>
            WeCollably is not directed to children under 13 and we do not
            knowingly collect personal information from anyone under 13 years
            old. If you believe a child has provided us data, please contact us
            and we will remove it.
          </p>

          {/* ============ 10. CHANGES ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">10. Changes to this Privacy Policy</h2>
          <p>
            We may update this Privacy Policy to reflect changes in our product or
            legal requirements. If we make material changes, we will update the
            “Last updated” date above and, when required, notify you in-app or by
            email.
          </p>

          {/* ============ 11. CONTACT ============ */}
          <h2 className="text-xl font-semibold mt-10 text-black">11. Contact</h2>
          <p>
            For questions about this Privacy Policy or data-removal requests,
            email{" "}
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
