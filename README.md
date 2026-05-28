# WeCollably

> AI-friendly outreach platform that helps fashion, beauty and lifestyle creators pitch brand collaborations professionally — with verified PR contacts, smart follow-ups, and an all-in-one inbox.

WeCollably gives every creator their own pitch email address (`<username>@wecollably.com`), a curated directory of verified PR/marketing contacts, reusable email templates with social-stats variables, and an inbox that routes brand replies back into one place.

---

## Tech stack

### Backend (`/backend`)
- **Node.js 20 + TypeScript** (ESM, `tsx watch` in dev)
- **Express 5**
- **MongoDB Atlas** via **Mongoose 8** (`@better-auth/mongo-adapter` uses the native driver too)
- **Better Auth** — sessions over httpOnly cookies (email + password)
- **Resend** — transactional + outbound creator emails, plus Inbound Email webhook for incoming brand replies
- **Stripe** — Pro subscription billing
- **node-cron** — scheduled jobs (follow-ups, monthly usage reset, trash purger)
- **AES-256-GCM** — encryption of OAuth tokens at rest

### Frontend (`/frontend`)
- **React 19 + TypeScript**
- **Vite 7** dev server / build
- **Tailwind CSS** + `@tailwindcss/line-clamp`
- **Tiptap** — rich-text editor for templates and replies
- **React Router 6** — client-side routing
- **lucide-react** — icons
- **better-auth/react** client

---

## Repo layout

```
wecollably/
├── package.json              # Monorepo orchestrator (concurrently)
├── backend/
│   ├── .env                  # Local env (gitignored)
│   ├── .env.example          # Reference for required env vars
│   └── src/
│       ├── server.ts         # Boot (dotenv → DB → cron → listen)
│       ├── app.ts            # Express app + middleware + routes
│       ├── lib/
│       │   ├── auth.ts                # Better Auth config
│       │   ├── socialTokens.ts        # AES-GCM token encryption + OAuth state HMAC
│       │   ├── socialTemplateVars.ts  # Builds {{instagramFollowers}} etc. for templates
│       │   └── username.ts            # Username validation + availability
│       ├── middleware/requireAuth.ts  # BA session → req.user
│       ├── models/                    # Mongoose schemas
│       │   ├── user.ts                # Creator profile + plan + socialAccounts subdoc
│       │   ├── brand.ts               # Curated PR/marketing contacts per brand
│       │   ├── conversation.ts        # Thread per (user × brand × email)
│       │   ├── message.ts             # In/out message log
│       │   └── emailLog.ts            # Resend webhook events
│       ├── controllers/
│       ├── routes/
│       ├── services/
│       │   ├── mailer/                # Resend provider abstraction
│       │   ├── outreach.ts            # First-send: subject/body, threading headers, tracking pixel
│       │   ├── manualCooldown.ts      # Anti-spam: 72h cooldown per (user × brand email)
│       │   └── social/                # SocialProvider interface + instagram/tiktok/youtube
│       └── scheduler/
│           ├── followup.ts            # Cron: scans convs needing FU, dispatches followupSender
│           ├── followupSender.ts      # Composes FU template, sends, increments index
│           ├── monthly-usage.ts       # Resets emailUsage at month boundary (per-user TZ)
│           └── trashPurger.ts         # Hard-deletes convs in trash > 15 days
└── frontend/
    └── src/
        ├── lib/
        │   ├── api.ts            # All fetch helpers + types
        │   ├── authClient.ts     # better-auth React client
        │   └── brandAvatar.ts    # Deterministic gradient picker for fallback avatars
        ├── components/
        │   ├── AuthLayout.tsx        # Split-screen login/register shell
        │   ├── BrandPopup.tsx        # Brand details + contact composer
        │   ├── SimpleEmailEditor.tsx # Tiptap editor with the Insert Variable picker
        │   ├── Portal.tsx            # createPortal to document.body
        │   └── ...
        └── pages/
            ├── LandingPage.tsx       # Public marketing landing
            ├── Login.tsx / Registrer.tsx
            ├── HomeCreator.tsx       # Logged-in dashboard
            ├── Brands.tsx            # Brand directory + filters + pagination
            ├── Inbox.tsx             # Conversations list + thread + composer
            ├── InfluencerTemplate.tsx # Manage outreach templates
            ├── InfluencerProfile.tsx  # Personal info + Social accounts + Follow-ups + Billing
            └── Adm*.tsx              # Admin panels (users / brands / emails / dashboard)
```

---

## Features

- **Curated brand directory** with tag filtering, per-brand multiple contacts, and a "PRO contacts" tier gated behind the Pro plan.
- **Per-creator email identity** — every account gets `<username>@wecollably.com` as the sender for outreach; brand replies are routed back to the platform.
- **Templates** — reusable email drafts with HTML editor, attachments, and an "✨ Insert variable" picker that lists every available placeholder grouped by category (brand contact, creator profile, Instagram, TikTok, YouTube), automatically locking groups whose data hasn't been provided yet.
- **Automated follow-ups (Pro)** — cadence + max-count per contact + monthly cap, all enforced; follow-ups stop the moment a brand replies.
- **All-in-one inbox** — bucketed by Received / Sent / Follow-up, soft-delete to Trash with 15-day auto-purge, anti-spam cooldown per recipient, and message-thread headers (`In-Reply-To` / `References`) so brand replies thread correctly.
- **Inbound email pipeline** — Resend Inbound webhook → 4-tier router (In-Reply-To → reply token → ObjectId legacy → username smart match) creates or updates the right conversation.
- **Social OAuth integrations** — connect Instagram, TikTok, YouTube. Verified data (handle, followers, avg views, engagement, demographics, etc.) becomes template variables. Connected accounts render a "✓ Verified by <platform>" inline badge in the outbound email so brands trust the numbers.
- **Pricing** — Free (15 emails/mo, 2 templates, standard contacts) and Pro ($19.99/mo, 300 emails, 5 templates, PRO contacts, follow-ups, multi-send). Stripe handles checkout + customer portal + webhooks.
- **Admin panel** — users, brands, emails, dashboard with MRR / activations / cohort metrics, plus an emails search tool for support.

---

## Local development

### Prerequisites
- Node.js 20.x
- MongoDB connection string (Atlas free tier works)
- Resend API key + verified domain
- Stripe test keys (only if testing billing flows)

### Setup
```bash
git clone https://github.com/<your-org>/wecollably.git
cd wecollably
npm run install:all     # installs root + backend + frontend
cp backend/.env.example backend/.env
# fill in MONGO_URI, BETTER_AUTH_SECRET, RESEND_API_KEY, etc.
```

### Run
```bash
# From repo root — starts backend (8181) + frontend (5180) in parallel
npm run dev

# Or independently
npm run dev:backend
npm run dev:frontend
```

- Backend: `http://localhost:8181`
- Frontend: `http://localhost:5180`

The backend uses `tsx watch` so any `.ts` change auto-reloads. Changes to `.env` **require manually restarting** the dev server (file changes alone don't trigger reload).

---

## Required environment variables (`backend/.env`)

```bash
# --- Core ---
MONGO_URI=mongodb+srv://...
BETTER_AUTH_SECRET=             # openssl rand -hex 32
APP_BASE_URL=http://localhost:8181
FRONT_BASE_URL=http://localhost:5180
PORT=8181
CORS_ORIGIN=http://localhost:5180

# --- Email (Resend) ---
RESEND_API_KEY=
MAIL_FROM_DOMAIN=wecollably.com  # subdomain verified in Resend

# --- Stripe ---
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_PRO=price_...       # recurring price for the Pro plan

# --- Social OAuth ---
SOCIAL_TOKEN_ENC_KEY=             # openssl rand -hex 32 (32-byte hex for AES-256-GCM)
OAUTH_REDIRECT_BASE=http://localhost:8181

# Google / YouTube
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

# Meta / Instagram
META_APP_ID=
META_APP_SECRET=

# TikTok
TIKTOK_CLIENT_KEY=
TIKTOK_CLIENT_SECRET=

# --- Anti-spam / cron ---
MANUAL_SEND_COOLDOWN_HOURS=72
FOLLOWUP_CRON=*/20 * * * *
```

The frontend reads `VITE_API_URL` from `frontend/.env` (defaults to `http://localhost:8181`).

---

## OAuth setup (Social accounts)

Each platform requires its own developer app registration. The redirect URI registered there **must exactly match** `<OAUTH_REDIRECT_BASE>/social/<platform>/callback`.

Some providers (TikTok, Meta) require **HTTPS** redirect URIs even for dev. Use [`ngrok`](https://ngrok.com) to expose your local backend over HTTPS:
```bash
ngrok http 8181
# point OAUTH_REDIRECT_BASE to the https://...ngrok-free.dev URL
# and register that URL in each provider dashboard
```

| Platform | Console | Required setup |
|---|---|---|
| YouTube | [Google Cloud Console](https://console.cloud.google.com) | Enable "YouTube Data API v3" + "YouTube Analytics API", create OAuth 2.0 Client (Web), add redirect URI, add yourself as Test User in OAuth consent screen |
| TikTok | [developers.tiktok.com](https://developers.tiktok.com) | Add "Login Kit", set redirect URI, enable scopes `user.info.basic,user.info.profile,user.info.stats,video.list`, add yourself as Sandbox user |
| Instagram | [developers.facebook.com](https://developers.facebook.com) | Business-type app, add "Facebook Login for Business" + "Instagram Graph API", set redirect URI, scopes `instagram_basic,pages_show_list,pages_read_engagement,business_management`. Requires Instagram Business/Creator account linked to a Facebook Page. |

Production deploys need the same URIs added **again** with the prod host (e.g. `https://api.wecollably.com/social/...`).

---

## Deployment

- **Backend** → [Render](https://render.com) Web Service running `npm --prefix backend run start` (after `npm --prefix backend run build`)
- **Frontend** → [Vercel](https://vercel.com) static deploy of `/frontend`
- **DB** → MongoDB Atlas
- **Email** → Resend (DNS-verified `MAIL_FROM_DOMAIN`)
- **DNS** → A/AAAA records for the frontend domain + CNAME for the API subdomain + MX/SPF/DKIM for the mail domain (Resend's instructions)

Cron jobs (`followup`, `monthly-usage`, `trashPurger`) run in-process on the backend node — no external scheduler needed.

---

## Conventions

- **Commits use gitmoji** (✨ feature, 🐛 fix, 🎨 ui, 🔥 removal, 💰 pricing, etc.) followed by a short imperative subject, optional body explaining the why.
- **`main` branch** = production-deployable. Direct push only after the change has run on `development` locally.
- **`development` branch** = active work. PRs and short-lived fix branches merge here first.
- The backend's `tsx watch` doesn't reload on `.env` changes — restart the dev server after editing env vars.

---

## Roadmap

- [x] Per-creator inbox + threading
- [x] Auto follow-ups (Pro)
- [x] YouTube OAuth (channel + Analytics demographics)
- [x] TikTok OAuth (Login Kit + video.list metrics)
- [ ] Instagram OAuth — code complete, awaiting Meta App Review
- [ ] Cross-platform aggregated metrics (overall ER, total reach, creator tier)
- [ ] Periodic background sync of connected accounts (cron)
- [ ] Brand fit recommendations (niche × creator profile)
