import { Link } from "react-router-dom";

const brandLogos = [
  "Fashion-Nova-Logo.jpg",
  "kiko_logo_standard_K_42328-1-scaled 10.00.46 PM.jpg",
  "Logo_Rhode_Banner_Para_Blog_Tu_Maquillaje 5.21.00 PM.png",
  "Merit_Logo-1100x620.jpg",
  "OSEA_logo.webp",
  "prada-beauty-logo.webp",
  "Rare_beauty.png",
  "REM_Beauty_cosmetics_brand_logo.webp",
  "revolve__cover.jpeg",
  "shopify-social-thumbnail-logo.webp",
  "Sol_de_Janeiro_Logo.jpg",
  "t42togakoww38m2wro1o.avif",
  "unnamed_(1).jpg",
  "unnamed_.jpg",
  "unnamed.jpg",
  "Valentino-Logo.jpg",
  "versed_skin_logo.jpeg",
  "video-thumbnail.webp",
  "w768.png",
  "zv607obof5a.jpg",
];

// ===== helpers pra fatiar =====

// desktop/tablet: 2 linhas, cada uma com metade da lista
const desktopRow1 = brandLogos.slice(0, Math.ceil(brandLogos.length / 2));
const desktopRow2 = brandLogos.slice(Math.ceil(brandLogos.length / 2));

// mobile: até 4 linhas, 8 logos por linha
const mobileRow1 = brandLogos.slice(0, 8);
const mobileRow2 = brandLogos.slice(8, 16);
const mobileRow3 = brandLogos.slice(16, 24);
const mobileRow4 = brandLogos.slice(24, 32);

// ===== componentes visuais =====

function BrandCard({ filename }: { filename: string }) {
  return (
    <div className="h-16 w-32 rounded-2xl bg-gray-200 border border-[#e9e3ff] shrink-0 overflow-hidden">
      <img
        src={`/brands/${filename}`}
        alt={filename.replace(/\.\w+$/, "")}
        className="h-full w-full object-cover"
        draggable={false}
      />
    </div>
  );
}

function BrandCardSm({ filename }: { filename: string }) {
  return (
    <div className="h-14 w-28 rounded-xl bg-gray-200 border border-[#e9e3ff] shrink-0 overflow-hidden">
      <img
        src={`/brands/${filename}`}
        alt={filename.replace(/\.\w+$/, "")}
        className="h-full w-full object-cover"
        draggable={false}
      />
    </div>
  );
}

export default function LandingPage() {
  return (
    <section className="w-full font-sans text-[#2f2b54] bg-[#faf7ff] min-h-screen overflow-x-hidden">
      {/* HEADER */}
      <header className="flex items-center justify-between max-w-6xl mx-auto px-10 py-5">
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

      {/* HERO */}
      <div className="relative overflow-hidden gradient-brand">
        <div className="max-w-6xl mx-auto px-10 py-14 lg:py-28 grid md:grid-cols-11 gap-10 items-center text-white">
          <div className="md:col-span-6">
            <h2 className="text-4xl sm:text-5xl font-bold leading-tight">
              More than just emails. It's your creator journey.
            </h2>
            <p className="mt-4 text-base max-w-xl opacity-90">
            Find verified brand emails, send your pitch in minutes, and let smart follow-ups get you on the brands PR lists. Your next collab could start today.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                to="/register"
                className="bg-white text-[#2f2b54] px-6 py-3 rounded-xl font-semibold hover:opacity-90 transition"
              >
                Try It Free
              </Link>
              <button
                className="border border-white text-white px-6 py-3 rounded-xl font-semibold hover:bg-white/10 transition"
                onClick={() =>
                  document
                    .getElementById("how-it-works")
                    ?.scrollIntoView({ behavior: "smooth" })
                }
              >
                See how it works
              </button>
            </div>
          </div>

          <div className="mt-8 lg:mt-0 md:col-span-5">
            <div className="rounded-3xl overflow-hidden bg-gray-200 aspect-[4/3]">
              <img
                src="/1-photo.jpg"
                alt="Descrição"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      </div>

      {/* BRANDS CAROUSEL */}
      <div className="w-full bg-white py-20 overflow-hidden">
        <h3 className="text-2xl sm:text-3xl font-bold text-center mb-10">
          Brands inside WeCollably
        </h3>

        {/* ====== DESKTOP / TABLET ====== */}
        <div className="hidden sm:flex flex-col gap-10">
          {/* linha de cima */}
          <div className="relative w-full overflow-hidden">
            <div className="flex gap-8 whitespace-nowrap animate-scroll-left">
              {desktopRow1.map((logo, i) => (
                <BrandCard key={i} filename={logo} />
              ))}

              {/* duplicação pra scroll infinito */}
              {desktopRow1.map((logo, i) => (
                <BrandCard key={`dup-top-${i}`} filename={logo} />
              ))}
            </div>
          </div>

          {/* linha de baixo */}
          <div className="relative w-full overflow-hidden">
            <div className="flex gap-8 whitespace-nowrap animate-scroll-right">
              {desktopRow2.map((logo, i) => (
                <BrandCard key={i} filename={logo} />
              ))}

              {/* duplicação pra scroll infinito */}
              {desktopRow2.map((logo, i) => (
                <BrandCard key={`dup-bottom-${i}`} filename={logo} />
              ))}
            </div>
          </div>
        </div>

        {/* ====== MOBILE (4 LINHAS) ====== */}
        <div className="flex flex-col gap-6 sm:hidden">
          {/* linha 1 */}
          {mobileRow1.length > 0 && (
            <div className="relative w-full overflow-hidden">
              <div className="flex gap-4 whitespace-nowrap animate-scroll-left">
                {mobileRow1.map((logo, i) => (
                  <BrandCardSm key={i} filename={logo} />
                ))}
                {mobileRow1.map((logo, i) => (
                  <BrandCardSm key={`dup-m1-${i}`} filename={logo} />
                ))}
              </div>
            </div>
          )}

          {/* linha 2 */}
          {mobileRow2.length > 0 && (
            <div className="relative w-full overflow-hidden">
              <div className="flex gap-4 whitespace-nowrap animate-scroll-right">
                {mobileRow2.map((logo, i) => (
                  <BrandCardSm key={i} filename={logo} />
                ))}
                {mobileRow2.map((logo, i) => (
                  <BrandCardSm key={`dup-m2-${i}`} filename={logo} />
                ))}
              </div>
            </div>
          )}

          {/* linha 3 */}
          {mobileRow3.length > 0 && (
            <div className="relative w-full overflow-hidden">
              <div className="flex gap-4 whitespace-nowrap animate-scroll-left">
                {mobileRow3.map((logo, i) => (
                  <BrandCardSm key={i} filename={logo} />
                ))}
                {mobileRow3.map((logo, i) => (
                  <BrandCardSm key={`dup-m3-${i}`} filename={logo} />
                ))}
              </div>
            </div>
          )}

          {/* linha 4 */}
          {mobileRow4.length > 0 && (
            <div className="relative w-full overflow-hidden">
              <div className="flex gap-4 whitespace-nowrap animate-scroll-right">
                {mobileRow4.map((logo, i) => (
                  <BrandCardSm key={i} filename={logo} />
                ))}
                {mobileRow4.map((logo, i) => (
                  <BrandCardSm key={`dup-m4-${i}`} filename={logo} />
                ))}
              </div>
            </div>
          )}
        </div>

        <style>{`
          @keyframes scroll-left {
            0% { transform: translateX(0); }
            100% { transform: translateX(-50%); }
          }
          @keyframes scroll-right {
            0% { transform: translateX(-50%); }
            100% { transform: translateX(0); }
          }
          .animate-scroll-left,
          .animate-scroll-right {
            display: flex;
            width: max-content;
            animation-timing-function: linear;
            animation-iteration-count: infinite;
          }
          .animate-scroll-left {
            animation-name: scroll-left;
            animation-duration: 90s;
          }
          .animate-scroll-right {
            animation-name: scroll-right;
            animation-duration: 90s;
          }

          /* Em telas pequenas, acelera levemente pra deixar a leitura suave */
          @media (max-width: 640px) {
            .animate-scroll-left,
            .animate-scroll-right {
              animation-duration: 70s;
            }
          }
        `}</style>
      </div>

      {/* HOW IT WORKS */}
      <div id="how-it-works" className="max-w-6xl mx-auto px-10 py-24">
        <h3 className="text-2xl sm:text-3xl font-bold text-center">
          How it works
        </h3>
        <p className="text-center text-sm sm:text-base mt-2 text-[#615a8a]">
          Find Brand Contacts Instantly
        </p>

        <div className="mt-12 grid md:grid-cols-3 gap-6">
          {[
            {
              desc: "Find verified brand contacts instantly.Access thousands of updated PR and marketing emails, ready to connect with verified people who actually read your pitches.",
              image: "/screenshots/Screenshot01.png",
              alt: "Screenshot showing verified PR and marketing contacts",
            },
            {
              desc: "Send perfect pitches with one click. Choose your saved template, select multiple verified contacts from the same brand, and send your pitch instantly — no copy-paste, no chaos.",
            },
            {
              desc: "Automate your follow-ups effortlessly. Set it once and let WeCollably handle the timing — keeping your conversations alive while you focus on creating.",
            },
          ].map((step, i) => (
            <div
              key={i}
              className="border rounded-3xl overflow-hidden bg-white shadow-sm"
            >
              <div className="p-6">
                <div className="flex items-center gap-3 mb-2">
                  <div className="h-8 w-8 grid place-items-center rounded-lg gradient-brand text-white text-sm font-bold">
                    {i + 1}
                  </div>
                  <h4 className="font-semibold text-lg">Step {i + 1}</h4>
                </div>
                <p className="text-sm text-[#615a8a] leading-relaxed">
                  {step.desc}
                </p>
              </div>
              {/*<img
                src={step.image}
                alt={step.alt}
                className="w-full object-contain"
              />*/}
            </div>
          ))}
        </div>
      </div>

      {/* GALLERY */}
      <div className="w-full bg-white py-24">
        <div className="max-w-6xl mx-auto px-10 text-center">
          <h3 className="text-2xl sm:text-3xl font-bold mb-3">
            Explore your dashboard
          </h3>
          {/*
          <p className="text-sm sm:text-base text-[#615a8a] max-w-2xl mx-auto">
            Visualize your workspace
          </p>
          */}

          <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-2 gap-6">
            {[
              {
                image: "/screenshots/Screenshot01.png",
                alt: "Dashboard showing brand replies overview",
              },
              {
                image: "/screenshots/Screenshot02.png",
                alt: "Dashboard showing scheduled follow-ups",
              },
              {
                image: "/screenshots/Screenshot03.png",
                alt: "Dashboard showing conversation list",
              },
              {
                image: "/screenshots/Screenshot04.png",
                alt: "Dashboard analytics section",
              },
            ].map((item, i) => (
              <div
                key={i}
                className="rounded-3xl overflow-hidden border border-[#e9e3ff]"
              >
                <img
                  src={item.image}
                  alt={item.alt}
                  className="w-full aspect-video object-cover object-center"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* WHY WECOLLAB */}
      <div className="max-w-6xl mx-auto px-10 py-24">
        <h3 className="text-2xl sm:text-3xl font-bold text-center">
          Why creators love WeCollably
        </h3>
        <p className="text-center text-sm sm:text-base mt-2 text-[#615a8a]">
          We make outreach easy, smart, and human.
        </p>

        <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[
            {
              title: "Verified contacts",
              desc: "Every brand contact is verified and updated regularly — so your emails reach real people, not empty inboxes.If a contact ever stops working, just reach out — we’ll help you find a new verified one.",
            },
            {
              title: "Auto follow-ups",
              desc: "Keep your connections alive without lifting a finger. WeCollably sends follow-ups automatically while you focus on creating.",
            },
            {
              title: "Pro templates",
              desc: "What used to take you over an hour now takes less than 5 minutes. Create your templates once, select multiple verified contacts from the same brand, and send your pitch to all of them in one go.",
            },
          ].map(({ title, desc }) => (
            <div
              key={title}
              className="border rounded-3xl p-6 bg-white text-left shadow-sm"
            >
              <svg
                className="h-8 w-8 text-[#5e51a8] mb-3"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M9 12l2 2 4-4" />
              </svg>
              <h4 className="font-semibold mb-1">{title}</h4>
              <p className="text-sm text-[#615a8a] leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </div>

      {false && (
        <>
          {/* TESTIMONIALS */}
          <div className="w-full overflow-hidden py-24 bg-white">
            <h3 className="text-2xl sm:text-3xl font-bold text-center mb-10">
              What creators say
            </h3>

            {/* DESKTOP / TABLET */}
            <div className="relative w-full hidden sm:block">
              <div className="flex gap-6 animate-scroll-slower">
                {[...Array(12)].map((_, i) => (
                  <div
                    key={i}
                    className="min-w-[280px] sm:min-w-[320px] max-w-[320px] border rounded-3xl p-6 bg-[#faf7ff] shadow-sm"
                  >
                    <p className="text-sm sm:text-base leading-relaxed">
                      “Before WeCollab, I’d send pitches and never know if anyone
                      saw them. Now I track opens and keep conversations alive with
                      the brands I love.”
                    </p>
                    <div className="mt-3 text-xs text-[#615a8a]">
                      — Creator {i + 1}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* MOBILE */}
            <div className="relative w-full flex flex-col gap-6 sm:hidden">
              {/* Linha 1 → esquerda */}
              <div className="flex gap-4 animate-scroll-left">
                {[...Array(6)].map((_, i) => (
                  <div
                    key={`row1-${i}`}
                    className="min-w-[250px] max-w-[280px] border rounded-3xl p-5 bg-[#faf7ff] shadow-sm"
                  >
                    <p className="text-sm leading-relaxed">
                      “Before WeCollab, I’d send pitches and never know if anyone
                      saw them.”
                    </p>
                    <div className="mt-3 text-xs text-[#615a8a]">
                      — Creator {i + 1}
                    </div>
                  </div>
                ))}
              </div>

              {/* Linha 2 → direita */}
              <div className="flex gap-4 animate-scroll-right">
                {[...Array(6)].map((_, i) => (
                  <div
                    key={`row2-${i}`}
                    className="min-w-[250px] max-w-[280px] border rounded-3xl p-5 bg-[#faf7ff] shadow-sm"
                  >
                    <p className="text-sm leading-relaxed">
                      “Now I track opens and keep conversations alive with the
                      brands I love.”
                    </p>
                    <div className="mt-3 text-xs text-[#615a8a]">
                      — Creator {i + 7}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <style>{`
              @keyframes scroll-left {
                0% { transform: translateX(0); }
                100% { transform: translateX(-50%); }
              }
              @keyframes scroll-right {
                0% { transform: translateX(-50%); }
                100% { transform: translateX(0); }
              }
              .animate-scroll-slower {
                display: flex;
                width: max-content;
                animation: scroll-left 120s linear infinite;
              }
              .animate-scroll-left {
                display: flex;
                width: max-content;
                animation: scroll-left 100s linear infinite;
              }
              .animate-scroll-right {
                display: flex;
                width: max-content;
                animation: scroll-right 100s linear infinite;
              }
            `}</style>
          </div>
        </>
      )}

      {/* CTA FINAL */}
      <div className="w-full py-24 text-center gradient-brand px-6 lg:px-0">
        <h3 className="text-3xl font-bold text-white">Ready to start?</h3>
        <p className="mt-2 text-sm sm:text-base text-white/90 max-w-md mx-auto">
          Create your free account, send your first pitch, and feel the
          difference.
        </p>
        <Link
          to="/register"
          className="mt-6 inline-block bg-white text-[#2f2b54] px-8 py-3 rounded-xl font-semibold hover:opacity-90 transition"
        >
          Create free account
        </Link>
      </div>

      {/* FOOTER */}
      <footer className="flex flex-col sm:flex-row items-center justify-between max-w-6xl mx-auto px-10 py-10 text-sm text-[#615a8a]">
        <div className="text-center sm:text-left">
          © 2025 WeCollab ·{" "}
          <a href="/privacy" className="hover:underline">
            Privacy
          </a>{" "}
          ·{" "}
          <a href="/terms" className="hover:underline">
            Terms
          </a>
        </div>

        {/* ÍCONES SOCIAIS */}
        <div className="flex gap-4 mt-4 sm:mt-0">
          {/* Instagram */}
          <a
            href="https://www.instagram.com/wecollably/"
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
          {/*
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
          */}
        </div>
      </footer>
    </section>
  );
}