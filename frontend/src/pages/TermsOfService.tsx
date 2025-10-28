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
          Last updated: October, 2025
        </p>

        <section className="space-y-6 text-base leading-relaxed text-black">
          <h2 className="text-xl font-semibold text-black">1. Agreement to terms</h2>
          <p>
            By creating an account or using WeCollably, you agree to these Terms of
            Service. If you do not agree, do not use the platform.
          </p>

          <h2 className="text-xl font-semibold mt-10 text-black">2. Your account</h2>
          <p>
            You’re responsible for the activity in your account and for keeping your
            login credentials secure. You must follow all applicable laws when
            contacting brands (for example: anti-spam, outreach consent, etc.).
          </p>

          <h2 className="text-xl font-semibold mt-10 text-black">3. Use of Google services</h2>
          <p>
            If you connect your Google account, you are giving WeCollably permission
            to act on your behalf for the specific features you enable (for example,
            sending an email pitch you wrote). You confirm you have the right to
            grant that permission.
          </p>
          <p>
            You agree you will not use WeCollably to send illegal content, harassment,
            threats, or unsolicited bulk messages. If we detect abuse or suspicious
            activity, we may suspend or remove access.
          </p>

          <h2 className="text-xl font-semibold mt-10 text-black">4. Intellectual property</h2>
          <p>
            WeCollably’s code, UI, and branding belong to us. Your templates, pitch
            texts, brand lists, and notes belong to you. You give us a license to
            store and process that content only so we can operate the service for you.
          </p>

          <h2 className="text-xl font-semibold mt-10 text-black">5. Service availability</h2>
          <p>
            WeCollably is provided “as is”. We may add, change, or remove features, or
            stop offering the service, at any time. We are not liable for lost revenue,
            opportunities, or other indirect damages caused by downtime, email
            deliverability, spam filters, or changes in Google APIs.
          </p>

          <h2 className="text-xl font-semibold mt-10 text-black">6. Termination</h2>
          <p>
            You can stop using WeCollably at any time, and you can request deletion of
            your account and stored data by contacting wecollably@gmail.com.
          </p>
          <p>
            We may suspend or terminate accounts that break these Terms, attempt to
            misuse Gmail access, or create security / legal risk for us or for others.
          </p>

          <h2 className="text-xl font-semibold mt-10 text-black">7. Contact</h2>
          <p>
            Questions about these Terms: wecollably@gmail.com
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