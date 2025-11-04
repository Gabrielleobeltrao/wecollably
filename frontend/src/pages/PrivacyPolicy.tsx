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
          Last updated: October, 2025
        </p>

        <section className="space-y-6 text-base leading-relaxed text-black">
          <p>
            WeCollably (“we”, “our”, “us”) is a platform that helps creators and businesses
            organize outreach, find brand contacts, send email pitches, and schedule
            follow-ups.
          </p>

          <h2 className="text-xl font-semibold mt-10 text-black">1. Information we collect</h2>
          <p>
            We collect information that you provide directly to us when you create an
            account, such as your name, email address, brand notes, templates, and
            other content you save in the platform.
          </p>
          <p>
            If you choose to connect your Google account, we also request access to
            certain Google data through Google APIs. This may include:
          </p>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>
              Permission to send email on your behalf (for example, to send pitch emails
              to brands you select).
            </li>
            {/* 
            <li>
              Permission to read specific emails related to outreach and reply history
              so we can show you which brands answered and update your dashboard with
              reply status.
            </li>
            */}
          </ul>
          <p>
            We only request the minimum access needed to provide these features, and
            we never sell Google user data.
          </p>

          {/* 1.5 GOOGLE API & GMAIL DISCLOSURE */}
          <h2 className="text-xl font-semibold mt-10 text-black">1.5 Google API &amp; Gmail Disclosure</h2>
          <p>
            WeCollably uses Google APIs to connect your Gmail account so you can send brand
            pitches from one place. Our use of Google user data complies with
            the{" "}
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

          <h3 className="text-lg font-semibold mt-6 text-black">Scopes We Request</h3>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>
              <code>https://www.googleapis.com/auth/gmail.send</code> — to send emails on your behalf so messages appear in your Gmail “Sent” folder.
            </li>
            {/* 
            <li>
              <code>https://www.googleapis.com/auth/gmail.readonly</code> — to read message headers and thread metadata needed to display brand replies inside your dashboard.
            </li>
            */}
            <li>
              <code>openid</code>, <code>email</code>, <code>profile</code> — for authentication and basic account information.
            </li>
          </ul>

          <h3 className="text-lg font-semibold mt-6 text-black">How We Use Gmail Data</h3>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>To send emails you explicitly trigger or schedule in the product.</li>
            {/* 
            <li>
              To identify new incoming messages and replies related to your outreach and display that status in your personal dashboard.
            </li>
            */}
            <li>
              We do <strong>not</strong> sell Gmail data, use it for advertising, or share it with third parties.
            </li>
            {/* 
            <li>
              We do <strong>not</strong> read or store full message contents beyond what is necessary to provide the feature (primarily headers such as From/To/Subject/Date and thread/message IDs).
            </li>
            */}
            <li>
              We do <strong>not</strong> read your inbox or import existing Gmail messages. We only use the Gmail API to send emails you compose or schedule inside WeCollably.
            </li>
            <li>
              Human access to Gmail data is prohibited except (i) with your explicit consent, (ii) to investigate abuse/security issues, or (iii) where required by law.
            </li>
          </ul>

          <h3 className="text-lg font-semibold mt-6 text-black">Data Storage &amp; Security</h3>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>OAuth refresh tokens are stored securely on the server and used only to perform the actions you enabled.</li>
            <li>We apply least-privilege access, encryption in transit, and restrict production access to authorized personnel.</li>
          </ul>

          <h3 className="text-lg font-semibold mt-6 text-black">Retention</h3>
          {/* 
          <p>
            We keep minimal operational logs (e.g., recipient address, subject line, timestamps, and Gmail thread/message IDs) to show sending history and reply status. You can request deletion as described below.
          </p>
          */}
          <p>
            We keep minimal operational logs (e.g., recipient address, subject line, timestamps, and Gmail thread/message IDs) to show your sending history. You can request deletion as described below.
          </p>

          <h3 className="text-lg font-semibold mt-6 text-black">Revoking Access</h3>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>You can disconnect Gmail at any time in your account settings.</li>
            <li>
              You can also revoke WeCollably’s access in your Google Account at{" "}
              <a
                href="https://myaccount.google.com/permissions"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                myaccount.google.com/permissions
              </a>.
            </li>
          </ul>

          {/* CONTINUES ORIGINAL POLICY */}
          <h2 className="text-xl font-semibold mt-10 text-black">2. How we use your information</h2>
          <p>We use the information we collect to:</p>
          <ul className="list-disc list-inside pl-4 space-y-2">
            <li>Authenticate you and let you sign in securely.</li>
            <li>Send emails that you explicitly approve and configure.</li>
            {/* 
            <li>
              Display reply status and recent threads by reading Gmail message headers and thread IDs.
            </li>
            */}
            <li>
              Help you manage contact lists, templates, and notes about each brand.
            </li>
            {/* 
            <li>
              Improve core features (for example, deliverability, reply tracking,
              and analytics like “this brand replied in 2 days”).
            </li>
            */}
            <li>
              Improve core features (for example, deliverability and basic analytics about your outreach campaigns).
            </li>
          </ul>

          <p>
            We may also process basic technical/log data (IP address, browser info,
            timestamps) to maintain security, prevent abuse, and comply with legal
            obligations.
          </p>

          <h2 className="text-xl font-semibold mt-10 text-black">3. How we store and protect data</h2>
          <p>
            We store your account data in our databases. We keep access tokens needed
            to talk to Google APIs securely on the server so we can perform the actions
            you enabled (for example, send a follow-up email you scheduled).
          </p>
          <p>
            Refresh tokens are stored server-side and never shared with third parties.
            We do not share, sell, or trade your Gmail content or contact data with
            third parties for advertising or marketing. We only use Google user data
            to provide the features you asked us to perform, and as described in this
            Privacy Policy.
          </p>
          <p>
            If you disconnect Google from WeCollably, we stop requesting new data
            from your Gmail account. We may keep historical logs (for example,
            “email sent to brand@example.com on 2025-10-20”) so your dashboard
            still shows your outreach history.
          </p>

          <h2 className="text-xl font-semibold mt-10 text-black">4. Your choices and control</h2>
          <ul className="list-disc list-inside pl-4 space-y-2">
            {/* 
            <li>
              You can disconnect Google access at any time in your settings. After
              disconnecting, WeCollably will no longer be able to read or send email
              via your Gmail.
            </li>
            */}
            <li>
              You can disconnect Google access at any time in your settings. After
              disconnecting, WeCollably will no longer be able to send email
              via your Gmail.
            </li>
            <li>
              You can request deletion of your WeCollably account and associated
              stored data by contacting us at wecollably@gmail.com.
            </li>
            <li>
              You can edit or delete brand contacts, notes, and templates at any time
              inside the dashboard.
            </li>
          </ul>

          <h2 className="text-xl font-semibold mt-10 text-black">5. Children’s privacy</h2>
          <p>
            WeCollably is not directed to children under 13, and we do not knowingly
            collect personal information from anyone under 13 years old. If you believe
            a child has provided us data, please contact us and we will remove it.
          </p>

          <h2 className="text-xl font-semibold mt-10 text-black">6. Changes to this Privacy Policy</h2>
          <p>
            We may update this Privacy Policy to reflect changes in our product or
            legal requirements. If we make material changes, we will update the
            “Last updated” date above and, when required, notify you or request
            consent again before continuing to use Google data.
          </p>

          <h2 className="text-xl font-semibold mt-10 text-black">7. Contact</h2>
          <p>
            For questions about this Privacy Policy or data removal requests, you can
            contact: wecollably@gmail.com
          </p>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="flex flex-col sm:flex-row items-center justify-between max-w-6xl mx-auto px-6 sm:px-10 py-10 text-sm text-[#615a8a]">
        <div className="text-center sm:text-left">
          © 2025 WeCollably ·{" "}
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