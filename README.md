# WeCollably

> AI-friendly outreach platform that helps fashion, beauty and lifestyle creators pitch brand collaborations professionally — with verified PR contacts, smart follow-ups, automated campaigns, and an email-client-grade inbox.

WeCollably gives every creator their own pitch email address (`<username>@wecollably.com`), a curated directory of verified PR/marketing contacts, reusable email templates with social-stats variables, an inbox that routes brand replies back into one place with full attachment support, and a campaign engine that orchestrates outreach at scale.

---

## Tech stack

### Backend (`/backend`)
- **Node.js 20 + TypeScript** (ESM, `tsx watch` in dev)
- **Express 5**
- **MongoDB Atlas** via **Mongoose 8** (`@better-auth/mongo-adapter` uses the native driver too)
- **GridFS** (Mongo native) — attachment binary storage (no S3 dependency)
- **Better Auth** — sessions over httpOnly cookies (email + password)
- **Resend** — outbound creator emails + webhook events (delivered, bounced, complained, opened)
- **Resend Inbound** — inbound email parsing (brand replies → conversation messages, including attachments). Postmark payload is still accepted in parallel (autodetected) so MX can be switched without code changes.
- **Stripe** — 4-tier subscription billing (Pro / Plus / Max), customer portal, webhooks
- **node-cron** — scheduled jobs (follow-ups, monthly usage reset, trash purger, campaign dispatcher, admin grant expiry)
- **OpenAI** (gpt-4o-mini) — AI template generator, credit-metered per plan
- **AES-256-GCM** — encryption of OAuth tokens at rest

## Installable app and push notifications

The frontend is an installable web app (PWA), not a separate App Store/Play Store binary. The manifest and service worker provide the app identity and handle push notifications. The service worker intentionally does not cache authenticated pages or API responses.

1. Deploy the frontend over HTTPS with `manifest.webmanifest`, the root `service-worker.js`, and the app icons.
2. Users can install from the app prompt beneath **Your Platform Email** on Home or from Profile → Settings → App & notifications. On iPhone/iPad, open the site in Safari, choose Share → Add to Home Screen, then open the installed icon.
3. From the installed app, users press **Enable notifications**. The browser permission is requested only after that tap, and the authenticated backend stores the device subscription.
4. Settings stores separate choices for brand inbox messages, email/AI usage thresholds (70%, 90%, and limit reached), billing/payment and plan end reminders, and optional WeCollably announcements. Billing alerts include confirmed/failed subscription payments, scheduled cancellation, and a reminder up to seven days before a plan end. Admin broadcasts target only active devices whose owners opted into WeCollably announcements. Push is independent from email.
5. Configure `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, and `WEB_PUSH_SUBJECT` in the backend environment. Generate a key pair once with `cd backend && npx web-push generate-vapid-keys`; keep the same pair so existing device subscriptions continue working. The private key must never be placed in frontend environment variables.

The Home reminder is intentionally occasional: it becomes eligible after three separate visit days, appears on at most 40% of eligible visits, and is capped at once every 14 days. “Not now” snoozes it for 14 days; after three dismissals it waits 90 days. **Admin → Email Center → Notifications** contains App push and In-app pop-ups. The popup panel records impressions, main-button clicks, closes, and “Not now” actions by account, and provides a global pause switch for future appearances. Admins can inspect install signals and registered push devices in **Admin → Users → App & push**. Install reporting is best-effort; a missing install signal does not prove a user has not installed the app.

The billing reminder scheduler runs daily at 10:00 in `SCHEDULER_TZ` (defaults to `America/New_York`). Override its schedule with `BILLING_PUSH_ALERTS_CRON` if needed.

Push history reports acceptance by the browser push provider, not proof that the device displayed or the user read the notification. iOS/iPadOS web push requires the web app to be added to the Home Screen and iOS/iPadOS 16.4 or newer.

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
├── package.json                  # Monorepo orchestrator (concurrently)
├── README.md
├── backend/
│   ├── .env                      # Local env (gitignored)
│   ├── .env.example              # Reference for required env vars
│   ├── scripts/                  # One-shot ops scripts (migrations, demo seeds)
│   │   ├── migrateRenamePlans.ts
│   │   ├── seedFormattedEmail.ts # Demo conversation with rich HTML + downloadable PDF
│   │   ├── seedBounceData.ts
│   │   ├── seedCampaignDemo.ts
│   │   ├── seedEmailVarietyData.ts
│   │   └── setDemoPlan.ts
│   └── src/
│       ├── server.ts             # Boot (dotenv → DB → cron → listen)
│       ├── app.ts                # Express app + middleware + routes
│       ├── lib/
│       │   ├── auth.ts                # Better Auth config
│       │   ├── quotaPeriod.ts         # Monthly reset anchor (Stripe / admin-grant / calendar)
│       │   ├── socialTokens.ts        # AES-GCM token encryption + OAuth state HMAC
│       │   ├── socialTemplateVars.ts  # Builds {{instagramFollowers}} etc.
│       │   ├── followupLimits.ts      # Sanitize per-plan follow-up settings
│       │   └── username.ts            # Username validation + availability
│       ├── middleware/requireAuth.ts
│       ├── models/                    # Mongoose schemas
│       │   ├── user.ts                # Creator profile + plan + planExpiresAt + planGrantedAt + stripe subdoc + socialAccounts + addresses[] + emailUsage + aiCreditsUsage + followupUsage
│       │   ├── brand.ts               # Brand + emailList[] (email + bounce tracking + lastDeliveredAt + pro flag) + stats subdoc (conversationCount + replyCount + openCount + score) for popularity ranking
│       │   ├── campaign.ts            # Outreach campaign (1 per user) + queue + append-only events + cycle counter
│       │   ├── conversation.ts        # Thread per (user × brand × email) + hasAttachments + campaignId + follow-up state
│       │   ├── message.ts             # In/out message + isFollowup + followupIndex + tracking pixel + attachments[]
│       │   ├── emailLog.ts            # Resend webhook events
│       │   └── aiUsageLog.ts          # Every LLM call (input/output/tokens/credits/feature)
│       ├── controllers/
│       │   ├── inbox.controller.ts          # List/read conversations + reply + attachment download
│       │   ├── outreach.controller.ts       # First-send to brand
│       │   ├── template.controller.ts       # AI template generator + CRUD
│       │   ├── replyWebhook.controller.ts   # Inbound (Resend or Postmark, autodetected) → message + attachments
│       │   ├── resendEvents.controller.ts   # Resend webhook → email validity (bounce/delivered)
│       │   ├── tracking.controller.ts       # /t/open.gif pixel handler + ONR scheduling
│       │   ├── campaign.controller.ts       # Campaign CRUD + swap contacts
│       │   ├── stripe.controller.ts         # Checkout + portal + webhook
│       │   └── admin.controller.ts          # Overview / users / emails / AI logs
│       ├── routes/                          # Express routers per concern
│       ├── services/
│       │   ├── mailer/                # Resend provider abstraction
│       │   ├── outreach.ts            # Subject/body, threading headers, tracking pixel injection
│       │   ├── manualCooldown.ts      # Anti-spam: 72h cooldown per (user × brand email)
│       │   ├── campaignDispatcher.ts  # Deterministic LCG batch picker, round-robin by brand
│       │   ├── campaignAiEmail.ts     # Per-brand AI email/follow-up for campaigns (credits + pause)
│       │   ├── attachmentStorage.ts   # GridFS upload / stream / delete helpers
│       │   ├── aiTemplateGenerator.ts # GPT-4o-mini prompt + structured output
│       │   ├── emailParser.ts         # Strip quoted reply chains from HTML/text
│       │   ├── stripeRevenue.ts       # Live MRR snapshot from Stripe API (cached 5min)
│       │   └── social/                # SocialProvider interface + instagram/tiktok/youtube
│       └── scheduler/
│           ├── followup.ts                # Cron: scans convs needing FU, dispatches followupSender
│           ├── followupSender.ts          # Composes FU template, sends, increments index, handles ONR
│           ├── campaign.ts                # Cron entry for the campaign dispatcher
│           ├── monthly-usage.ts           # Resets emailUsage at month boundary (per-user TZ)
│           ├── trashPurger.ts             # Hard-deletes convs in trash > 15 days
│           └── adminGrantExpiry.ts        # Reverts temp plan grants to Free when expired
└── frontend/
    └── src/
        ├── lib/
        │   ├── api.ts            # All fetch helpers + types
        │   ├── authClient.ts     # better-auth React client
        │   ├── brandAvatar.ts    # Deterministic gradient picker for fallback avatars
        │   └── brand-reco.ts     # Brand fit scoring (early)
        ├── components/
        │   ├── AuthLayout.tsx        # Split-screen login/register shell with marketing rail
        │   ├── BrandPopup.tsx        # Brand details + contact composer + email-validity badges
        │   ├── BrandPreview.tsx      # Compact brand card used in lists
        │   ├── SimpleEmailEditor.tsx # Tiptap editor with the Insert Variable picker
        │   ├── EmailVerifiedBadge.tsx# 3-state popover (verified/unknown/bounced)
        │   ├── UpgradePlan.tsx       # 4-tier upgrade modal
        │   ├── Portal.tsx
        │   ├── Toast.tsx
        │   ├── CountdownPill.tsx     # Live ticker for cooldowns / FU ETA
        │   ├── AchievementBadges.tsx
        │   ├── SuggestBrandModal.tsx
        │   └── admin/UserPicker.tsx  # Shared admin combobox for users
        └── pages/
            ├── LandingPage.tsx       # Public marketing landing (4-tier pricing, AI demo, etc.)
            ├── Login.tsx / Registrer.tsx
            ├── HomeCreator.tsx       # Logged-in dashboard + platform email card + Recent replies + Featured
            ├── Brands.tsx            # Brand directory + filters + pagination
            ├── Inbox.tsx             # Email-client style: full-width list ⇄ full-page email view
            ├── InfluencerTemplate.tsx # Manage outreach templates (initial / followup / opened_noreply)
            ├── InfluencerProfile.tsx  # Personal info + Addresses + Social accounts + Follow-ups + Billing
            ├── Campaigns.tsx         # Active campaign dashboard + expandable brand cards
            ├── CampaignNew.tsx       # Configure / edit the campaign (route: /campaigns/config)
            ├── CampaignDetail.tsx    # Detail view + brand swap + per-cycle metrics
            ├── CampaignSchedulePage.tsx # Per-day, per-hour, brand-avatar schedule visualization
            ├── CampaignLogs.tsx      # Full activity log (append-only events)
            └── Adm*.tsx              # Admin panels (Users / Brands / Emails / AI logs / Dashboard)
```

---

## Features

### Creator side
- **Curated brand directory** with tag filtering, per-brand multiple contacts, an Email-validity badge per contact (verified / unknown / bounced — driven by Resend webhook), and a "PRO contacts" tier gated behind Pro+. Brands are **globally ranked by engagement** — a `stats.score = conversations × 0.5 + replies × 2 + opens × 0.3` is precomputed on each send / reply / open (hooks in `outreach.ts`, `replyWebhook`, `tracking.controller`). Top 10% gets a **🔥 Popular** badge (overlaid top-left of the card; hover/tap reveals the criteria). Each card shows reply rate (colored) + contact count + PRO breakdown; the details popup shows the same in larger tiles.
- **Per-creator email identity** — every account gets `<username>@wecollably.com` as the sender for outreach; brand replies are routed back to the platform via a reply token VERP address.
- **Templates** — reusable email drafts with Tiptap rich editor, attachments, and an "✨ Insert variable" picker that lists every available placeholder grouped by category (brand contact, creator profile, addresses, Instagram, TikTok, YouTube), automatically locking groups whose data hasn't been provided yet. Three template types:
  - **initial** — first contact, subject required
  - **followup** — time-based ping on the same thread
  - **opened_noreply (ONR)** — conditional re-engagement that only fires when the previous email was opened but not replied to; cancels other follow-ups for that contact.
- **AI template generator** — GPT-4o-mini writes the subject + body from a short prompt. The prompt is fed with the user's available template variables so generated drafts immediately use real values (no unrendered placeholders). Cost is metered against per-plan AI credits.
- **Multi-address profile** — creators can register multiple addresses with per-entry country (for those using mailbox forwarders abroad). Auto-marks first as primary, exposed as template vars (`{{address}}`, `{{addressBlock}}`, `{{addresses}}`).
- **Automated follow-ups (Plus+)** — cadence + max-count per contact + monthly cap, all enforced; follow-ups stop the moment a brand replies or bounces.
- **Campaigns (Max only)** — one outreach campaign per account, configured in three steps (**Brands → Follow-ups → Templates**) plus a collapsed *Schedule and limits* block whose defaults (Mon–Fri, 9 AM–6 PM, pace at the allowed cap) suit most setups. The engine picks a deterministic per-day batch (LCG seed, round-robin by brand) inside the configured weekday/hour window and a calendar-month cooldown. Cycle-aware re-runs skip replied brands; a swap modal replaces replied contacts, which carry a 3-month manual-send cooldown. A sustainable-cap guard blocks save if the picked brand count would exceed the safe pace.
  - **How emails get written** — an explicit choice between **AI (default)** and a fixed template:
    - **AI mode** writes a unique email per brand for *all three* kinds — initial, follow-ups and opened-no-reply — through the same path as the Generate button on a brand (web-cached brand research → `generateTemplate` → token-metered credits). Follow-ups receive the previous email as context so they bring a new angle instead of repeating. Voice controls (tone / length / goal / language / format / emoji) are stored **on the campaign**, so generating a one-off email elsewhere never shifts the campaign's voice. No template is required in this mode.
    - **Template mode** sends the same email to everyone with merge tags, and unlocks per-month template overrides.
  - **AI credits guardrail** — each generated email costs ~15 credits, so a campaign can outrun a plan's monthly allowance. When credits run out the campaign **pauses** (`pausedReason: ai_credits_exhausted`) rather than silently sending the plain template; a transient provider error only skips that contact and retries next tick. The setup form shows how many emails the current balance covers, and the dashboard warns in amber before it happens and in red once it has, with both exits (turn AI off, or upgrade).
  - **Dashboard** — deliberately thin: status, three metrics (Sent / Replies / Brands), a one-line config summary, and **expandable brand cards** ordered by urgency (replied → soonest follow-up → rest). Collapsed, a card shows state and the next action; expanded, it breaks down each contact's cycle, follow-ups sent, next send, last activity, a link to the thread, and the anti-spam hold *explained* with its release date. Full schedule and full activity log live on their own pages (`/campaigns/schedule`, `/campaigns/logs`) instead of being duplicated here.
- **All-in-one inbox** — full-width header (search / tabs / filters / density / refresh / keyboard shortcuts) over an email-client UX:
  - **List view**: 3-line rows (brand + email · subject · 2-line preview) with a clean right column (date over minimalist colored chips: Reply / Opened / FU / Campaign / Files / Deleting).
  - **Email view**: opens full-page, all messages stack chronologically as plain email cards (no chat bubbles); HTML renders untouched at full width with images, tables, CTAs. Reply composer is inline below the thread.
  - Soft-delete to Trash with 15-day auto-purge, anti-spam cooldown per recipient, and message-thread headers (`In-Reply-To` / `References`) so brand replies thread correctly.
- **Attachments** — composer accepts up to 5 files / 25MB total per message. Binaries land in GridFS bucket `attachments`. Inbound attachments from brands are parsed from the inbound webhook payload and stored the same way. Each message renders attachment cards (gradient icon by file type + filename + size + Download button) below the HTML body. Video > 10MB triggers an inline amber tip suggesting Loom / YouTube link in the body instead.
- **Inbound email pipeline** — single endpoint `/webhooks/inbound-reply` autodetects Resend Inbound or Postmark payload, runs through a 4-tier router (In-Reply-To → reply token → ObjectId legacy → username smart match) to create or update the right conversation. Inline-CID images embedded in HTML are filtered out of the attachment list so they're not duplicated.
- **Social OAuth integrations** — connect Instagram, TikTok, YouTube. Verified data (handle, followers, avg views, engagement, demographics, etc.) becomes template variables. Connected accounts render a "✓ Verified by <platform>" inline badge in the outbound email so brands trust the numbers.

### Admin side (`/adm`)
- **Overview dashboard** — live MRR (Stripe API, cached 5min, with EST fallback to per-tier env prices), 4-plan mix breakdown (Pro / Plus / Max counts + per-tier MRR contribution), per-tier activations in range, weighted past-due at-risk amount, churn, ARR, ARPU, plan prices tile (no more hardcoded $29), email validity panel (delivery / bounce / open / reply rates lifetime), 7d/30d/90d/custom range picker, accounts created + messages activity charts, top brands + top creators leaderboards, recent signups + recent brands, AI usage panel with cost estimate. Header carries quick links to Email logs / AI logs / Manage users.
- **Users panel** — paginated list with filters (search / role / plan), per-user detail modal:
  - Profile fields (firstName / lastName / Plan picker)
  - **Plan change popup** (custom modal) — pick Free / Pro / Plus / Max + Permanent / 7d / 30d / 90d / Custom date. Temp grants act like a real subscription: quotas reset on the day-of-month matching the grant date (e.g. granted on the 10th → resets every 10th). On expiration the `adminGrantExpiry` scheduler reverts the user to Free.
  - Address + Birthday + Status
  - Templates list + edit
  - Follow-up settings (gated by plan)
  - Stats panel (conversations / sent / received), Email validity (delivered / bounced / opened / replied), Stripe billing info, AI credits with reset date, social accounts state.
- **Email logs** — paginated message search (in/out, status, date range, owner, brand). Detail modal renders the HTML with the **tracking pixel stripped** (so admin viewing the log doesn't fake-open the email). Each row shows the message kind (Initial / FU #N / ONR / Reply) and campaign attribution chip; the detail modal has a clickable Campaign link.
- **AI logs** — paginated LLM call log with feature filter, search, full input / output viewer, token cost, credits charged.
- **Brands admin** — CRUD for the brand directory, including emailList management (pro flag + bounce metadata + lastDeliveredAt counters).

---

## Plans

WeCollably has 4 tiers. The price ladder + feature gates are centralized in `backend/src/models/user.ts` (`PLAN_LIMITS` and `PLAN_FEATURES`) and mirrored in `frontend/src/lib/api.ts`.

| | Free | Pro · $9.99/mo | Plus · $29.99/mo | Max · $59.99/mo |
|---|---|---|---|---|
| Emails / month   | 15 | 100 | 300 | 700 |
| AI credits / mo  | 15 | 30  | 100 | 300 |
| Templates        | 2  | 5   | 10  | 25  |
| PRO contacts     | —  | ✓   | ✓   | ✓   |
| Multi-send       | —  | —   | ✓   | ✓   |
| Auto follow-ups  | —  | —   | ✓   | ✓   |
| Opened-no-reply  | —  | —   | ✓   | ✓   |
| **Campaigns**    | —  | —   | —   | **✓** |

> **AI credits vs. AI-written campaigns.** 1 credit = 100 tokens, and a generated campaign email costs ~15 credits — so Max's 300/month covers roughly 20 emails. A campaign running 5/week with 2 follow-ups consumes far more than that, which is why running out is treated as an expected state (auto-pause + warnings) rather than an edge case. Raising the ceiling is a pricing decision: bump `PLAN_LIMITS[*].aiCredits` in `backend/src/models/user.ts`.

**Quota anchor logic** (`lib/quotaPeriod.ts`):
1. Admin grant active (`planExpiresAt` in future) → quotas reset on the day-of-month matching `planGrantedAt`.
2. Stripe sub active → reset on `stripe.currentPeriodEnd`.
3. Otherwise → reset on the 1st of the calendar month.

---

## Design system & brand

WeCollably's visual language is **soft, warm, premium** — built around a deep purple base with amber-to-pink accents borrowed from sunset/blush gradients. The palette feels closer to a high-end lifestyle brand than a typical SaaS, intentionally — the audience is creators, not developers.

### Color palette

| Token | Hex | Where |
|---|---|---|
| **Deep purple** (primary text / strong UI) | `#2f2b54` | Headings, primary buttons, focused borders |
| Purple secondary           | `#6f6aa1` | Body emphasis, hover text |
| Lavender ink               | `#5e51a8` | Links, inline highlights, "Change" CTA |
| **Accent pink**            | `#bf2d99` | Notification badges, unread count |
| Lavender bg light          | `#f7f3ff` | Hover bg for purple actions |
| Lavender bg medium         | `#f0eaff` | Pro badge bg |
| Lavender border            | `#e9e3ff` | Pro badge border |
| Soft pink wash             | `#fff1f8` | Reply chip bg, brand reply cards (legacy chat) |
| **System bg**              | `#f8f9fb` | Page bg, section bg behind email cards |
| Subtle bg                  | `#f0f2f6` | Pill bg, tab strip bg |
| Footer bg                  | `#fafbfc` | Modal/section footers |
| Border default             | `#e6e8ec` | Cards, inputs |
| Border subtle              | `#f0f2f6` | Card dividers |
| Text muted                 | `#64748b` | Secondary content |
| Text muted strong          | `#98a2b3` | Meta / hints / placeholders |
| Text muted softest         | `#cbd5e1` | Disabled / spacers |

### Gradient accents

- **Amber→Pink** (`from-amber-400 to-pink-500`) — primary CTAs, send buttons, Plus tier badge.
- **Amber→Pink soft** (`from-amber-300 to-pink-400`) — "Most popular" pill, light highlights.
- **Pink→Violet** (`from-pink-50 to-violet-50`) — legacy chat bubble bg (now mostly retired).
- **Deep gradient** (`from-[#2f2b54] to-[#6f6aa1]`) — sidebar/hero panels, primary dark buttons.
- **Max tier** (`from-[#1a1834] to-[#5e51a8]`) — exclusive feel for the top tier.
- **Lavender preview** (`from-[#f7f3ff] to-[#fff1f8]`) — subscription preview card, success states.

### Typography

- Stack: system UI fonts (`-apple-system`, `BlinkMacSystemFont`, `Segoe UI`, `Roboto`).
- Sizes (Tailwind tokens):
  - `text-[9px]` / `text-[10px]` → uppercase tracking-wider labels, tiny chips
  - `text-[11px]` → secondary meta
  - `text-xs` → small body, captions
  - `text-sm` → default body, list rows
  - `text-base` → email body, modal body, card titles
  - `text-lg` / `text-xl` → section headings
  - `text-2xl+` → marketing landing, big stats, MRR display
- Weights: `font-medium` for body, `font-semibold` for emphasis, `font-bold` for headings + numbers (always `tabular-nums` for stats).
- **Labels are uppercased with `tracking-wider`** — a recurring pattern on cards, panels and meta strips.

### Component patterns

- **Buttons / pills**: `rounded-full` shape across the system. Primary CTA = gradient amber→pink. Secondary = `bg-white border border-[#e6e8ec]`. Tabs = inner `bg-[#f0f2f6]` strip with white-pill active state.
- **Cards**: `rounded-2xl border border-[#e6e8ec] bg-white`. Often grouped with `gap-4` and section labels above.
- **Modals**: `rounded-3xl bg-white shadow-2xl overflow-hidden`, rendered via `Portal` over a `bg-black/50 backdrop-blur-sm` scrim. Header / content / footer pattern with consistent paddings (`px-6 py-4` header / `px-6 py-5` body / `bg-[#fafbfc] border-t` footer).
- **Status chips**: minimalist icon + text in matching color (no bg / border), used in email rows, message meta strips, badges. Heavier `bg + border` chips reserved for plan badges and elevated UI.
- **Avatars**: round, gradient fallback derived from name (`gradientFromString` in `lib/brandAvatar.ts`). Consistent badge slot bottom-right for status overlays.
- **Empty states**: centered icon + neutral text, no illustration — keeps screens calm.
- **Loading**: text "Loading…" in muted, animated `RefreshCw` spinner on action buttons. Never spinners as full-page blockers.

### Layout principles

- **Max widths**:
  - `max-w-7xl` — landing page sections
  - `max-w-5xl` — most app content / centered modals
  - Full-width — inbox list and email view (margins via `px-6 lg:px-16`)
- **Lateral margins**: minimum `px-4 lg:px-10`, scaled to `px-6 lg:px-16` for reading surfaces (email view).
- **Page header pattern**: title + meta on the left, controls on the right, single line with `flex-wrap` on mobile.
- **Mobile-first** breakpoints (`sm`, `md`, `lg`). Compact density toggle is offered where vertical space matters (Inbox).
- **Card grids** use `grid gap-4` with breakpoint-scaled columns; rarely flexed.

### Iconography

- **lucide-react** exclusively. Sizes: `10–11px` inside chips, `12–14px` inside buttons, `16–18px` for icon-only action buttons, `28px+` for empty states.
- Strokes stay default (`stroke-2`) except for tiny check marks where `strokeWidth={3}` reads better.

### Tone of voice (copy)

- **Direct, warm, lowercase-friendly.** "Pick your plan", "Going with Plus", "Reply to {brand}", "Heads up: videos this size often get blocked".
- **No marketing jargon.** Stats lead with the number; explanations are short and benefit-led.
- **Creator-native**: speaks about "PR contacts", "decks", "moodboards", "collabs", "reach" rather than "leads", "prospects", "outreach automation".
- **Empathetic for paywalls**: locked screens explain *why* something is gated and *what tier unlocks it*, never just "Upgrade required".

### Email & attachment rendering

- HTML from brands is rendered **as-is** at full container width via `prose prose-base max-w-none` — fidelity to the original is intentional, even if it makes hero images stretch on wide monitors.
- Attachment cards mirror the brand's email design: a 9×11 gradient block bearing the file extension (PDF red/orange, DOCX blue/cyan, ZIP violet/pink, etc.), filename, size, and a download button that streams from GridFS.

---

## Local development

### Prerequisites
- Node.js 20.x
- MongoDB connection string (Atlas free tier works)
- Resend API key + verified domain
- Resend Inbound (or Postmark — both supported) for receiving brand replies
- Stripe test keys (only if testing billing flows)
- OpenAI API key (only if testing AI template generator)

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

### Demo data scripts

```bash
cd backend
npx tsx scripts/seedFormattedEmail.ts --apply   # rich HTML email + downloadable PDF in demo inbox
npx tsx scripts/setDemoPlan.ts max              # bump demo account to a tier
npx tsx scripts/seedEmailVarietyData.ts --apply # randomize email validity states across brand contacts
npx tsx scripts/seedCampaignDemo.ts --apply     # spin up a sample campaign
npx tsx scripts/seedBounceData.ts --apply       # ensure some brands have bounced emails
npx tsx scripts/backfillBrandStats.ts           # recompute Brand.stats (popularity ranking) from current convs/messages — idempotent
npx tsx scripts/resetDemoTour.ts                # clear demo's product-tour flags so onboarding tours fire again
```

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

# --- Email outbound (Resend) ---
RESEND_API_KEY=
RESEND_WEBHOOK_SECRET=               # signs the bounce/delivered/complained webhook
MAIL_FROM_DOMAIN=wecollably.com      # subdomain verified in Resend

# --- Browser / PWA push (separate from email) ---
# Generate once with: cd backend && npx web-push generate-vapid-keys
# Keep the same pair for the lifetime of subscriptions; private key is server-only.
WEB_PUSH_PUBLIC_KEY=
WEB_PUSH_PRIVATE_KEY=
WEB_PUSH_SUBJECT=mailto:support@wecollably.com

# --- Email inbound (Resend Inbound or Postmark — autodetected) ---
# Shared bearer token configured on the provider's webhook URL.
# Resend: set the webhook URL to .../webhooks/inbound-reply?token=<value>
# Postmark: same, or send Authorization: Bearer <value> header.
INBOUND_WEBHOOK_TOKEN=

# --- Stripe ---
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_PRO=price_...           # recurring price for Pro tier
STRIPE_PRICE_PLUS=price_...          # recurring price for Plus tier
STRIPE_PRICE_MAX=price_...           # recurring price for Max tier
# Legacy fallbacks — code still reads STRIPE_PRICE_STARTER / STRIPE_PRICE_PRO_PLUS
# if the new names aren't set, so prod can be migrated without downtime.

# --- Plan price display (for admin EST fallback when Stripe API is down) ---
PRO_PRICE_USD=9.99
PLUS_PRICE_USD=29.99
MAX_PRICE_USD=59.99
PRO_PRICE_CURRENCY=USD

# --- AI (OpenAI) ---
OPENAI_API_KEY=

# --- Social OAuth ---
SOCIAL_TOKEN_ENC_KEY=                # openssl rand -hex 32 (32-byte hex for AES-256-GCM)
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

# --- Anti-spam / cron tuning ---
MANUAL_SEND_COOLDOWN_HOURS=72
FOLLOWUP_CRON=*/20 * * * *
CAMPAIGN_CRON=*/2 * * * *
TRASH_PURGE_CRON=15 3 * * *
ADMIN_GRANT_EXPIRY_CRON=5 * * * *
SCHEDULER_TZ=America/Sao_Paulo
PUBLIC_API_BASE_URL=http://localhost:8181   # used in tracking pixel + reply VERP URLs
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

## Webhooks

Three webhooks need to be configured pointing at the backend:

| Provider | Path | Purpose |
|---|---|---|
| Resend | `/webhooks/resend-events` | Bounce / delivered / complained / opened events → updates `Message.status` + `Brand.emailList[].bouncedAt`/`lastDeliveredAt` |
| Resend Inbound (or Postmark) | `/webhooks/inbound-reply?token=<INBOUND_WEBHOOK_TOKEN>` | Brand replies → routed to the right conversation, attachments stored in GridFS. Payload format autodetected. |
| Stripe | `/webhooks/stripe` | Subscription lifecycle → updates `user.plan` + `user.stripe.*` |

---

## Deployment

- **Backend** → [Render](https://render.com) Web Service running `npm --prefix backend run start` (after `npm --prefix backend run build`)
- **Frontend** → [Vercel](https://vercel.com) static deploy of `/frontend`
- **DB** → MongoDB Atlas (GridFS attachments live in the same cluster — no extra infra)
- **Outbound email** → Resend (DNS-verified `MAIL_FROM_DOMAIN`)
- **Inbound email** → Resend Inbound (default — same provider as outbound, single bill) or Postmark, depending on which MX records the reply subdomain points to. The webhook handler autodetects either payload.
- **DNS** → A/AAAA records for the frontend domain + CNAME for the API subdomain + MX/SPF/DKIM for the outbound mail domain (Resend's instructions) + MX records for the inbound reply subdomain pointing at whichever provider you picked.

Cron jobs (`followup`, `monthly-usage`, `trashPurger`, `campaign`, `adminGrantExpiry`) run **in-process** on the backend node — no external scheduler needed. On Render, scale to 1 instance to avoid double-firing.

### Production migration checklist
Whenever shipping a release that touches plans or pricing:

1. **Plan rename** — run `MONGO_URI="<prod>" npx tsx backend/scripts/migrateRenamePlans.ts --apply` after the deploy is live (already applied; safe to re-run, idempotent).
2. **Stripe price env vars** — rename `STRIPE_PRICE_STARTER/PRO/PRO_PLUS` → `STRIPE_PRICE_PRO/PLUS/MAX` in Render (legacy fallback exists, so this is non-blocking).
3. **Resend webhook secret** — make sure `RESEND_WEBHOOK_SECRET` matches the secret configured at the Resend dashboard for `/webhooks/resend-events`.
4. **Brand stats backfill** — first deploy of the popularity-ranking feature: run `MONGO_URI="<prod>" npx tsx backend/scripts/backfillBrandStats.ts` after the deploy is live to compute `Brand.stats` for every brand from the existing conversations/messages. Without this, all brands start at `score: 0` and the directory order is pseudo-random until natural traffic fills the stats. Idempotent, safe to re-run.

---

## Conventions

- **Commits use gitmoji** (✨ feature, 🐛 fix, 🎨 ui, 🔥 removal, 💰 pricing, 🛠️ chore, etc.) followed by a short imperative subject, optional body explaining the *why*.
- **`main` branch** = production-deployable. Pushed after the change has been tested on `development` locally.
- **`development` branch** = active work. Merges fast-forward into `main` for each release.
- **No premature abstractions** — three similar lines beat a generic helper. Refactor when the pattern actually repeats.
- **Comments explain *why*, not *what***. Identifier naming carries the *what*.
- **Quota changes only when the period anchor changes**. Don't reset counters on every plan change — use `getQuotaPeriodKey` to detect period boundaries lazily.
- **Attachments**: metadata + binary always together (GridFS upload happens before `Message.attachments` is patched). If the upload fails, the row is created without a `gridfsId` (UI shows "no download" rather than a broken state).
- **Admin-side never triggers tracking**: HTML served to `/adm/emails` and `/adm/users` conversation views has the tracking pixel stripped at the API layer.
- The backend's `tsx watch` doesn't reload on `.env` changes — restart the dev server after editing env vars.

---

## Roadmap

- [x] Per-creator inbox + threading
- [x] Auto follow-ups (Plus+)
- [x] AI template generator (GPT-4o-mini, credit-metered)
- [x] Opened-but-no-reply conditional follow-up
- [x] Campaigns (single active per account, deterministic scheduler, full schedule visualization, cycle-aware re-runs, swap modal)
- [x] AI-written campaign emails (per-brand initial + follow-ups + ONR, credit-metered, auto-pause when credits run out)
- [x] Campaign UX pass — 3-step setup with advanced blocks collapsed, expandable per-brand cards with follow-up timings and anti-spam holds
- [x] Multi-address profile (per-country for mailbox forwarders)
- [x] YouTube OAuth (channel + Analytics demographics)
- [x] TikTok OAuth (Login Kit + video.list metrics)
- [x] 4-tier plan ladder (Free / Pro / Plus / Max) with Campaigns gated to Max
- [x] Email validity tracking (Resend webhook → bounce + delivered + open)
- [x] Inbox UX overhaul — email-client view (no chat bubbles), 3-line list rows
- [x] Real attachments end-to-end (GridFS storage + download)
- [x] Admin grant of temp paid plans (acts like a subscription, expires automatically)
- [x] Brand directory ranked by engagement (precomputed `stats.score` updated on send / reply / open) + Popular badge with explainer popover + reply rate + contact-count signals on the card and details popup
- [ ] Instagram OAuth — code complete, awaiting Meta App Review
- [x] Consolidate inbound on Resend (autodetected — Postmark still works as fallback)
- [ ] Cross-platform aggregated metrics (overall ER, total reach, creator tier)
- [ ] Periodic background sync of connected accounts (cron)
- [ ] Brand fit recommendations (niche × creator profile)
- [ ] Multi-campaign per account (currently 1 active campaign cap)
- [ ] Attachment download in Email logs / Conversation admin view (currently only on the creator inbox)
