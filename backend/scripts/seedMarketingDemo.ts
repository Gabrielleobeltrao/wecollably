import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { User } from "../src/models/user.js"
import { MarketingCampaign, MarketingSend, EmailTrigger, MarketingTemplate } from "../src/models/marketing.js"

/**
 * Seed do _dev — broadcasts + triggers + templates em vários estados pra
 * inspecionar o layout. Idempotente: usa nomes fixos e replaceia.
 *
 * Roda: cd backend && npx tsx scripts/seedMarketingDemo.ts
 */
async function main() {
  await connectDB()
  if (mongoose.connection.name !== "wecollably_dev") {
    throw new Error(`Refusing — connected to ${mongoose.connection.name}`)
  }

  // createdBy: primeiro user Adm que achar; senão demo@wecollably.com
  const admin: any = await User.findOne({ role: "Adm" }).select("_id email").lean()
    || await User.findOne({ email: "demo@wecollably.com" }).select("_id email").lean()
  if (!admin) throw new Error("No admin/demo user found to use as createdBy")
  console.log(`Using ${admin.email} as createdBy`)

  const now = new Date()
  const tomorrow = new Date(now.getTime() + 86400000)
  const yesterday = new Date(now.getTime() - 86400000)
  const dateStr = (d: Date) => d.toISOString().slice(0, 10)

  // ===== TEMPLATES =====
  const templates = [
    {
      name:    "Onboarding nudge v1",
      subject: "Hey {{firstName}} — ready to send your first pitch?",
      html: `<p>Hey <strong>{{firstName}}</strong>,</p>
<p>Noticed you've been exploring WeCollably for a bit but haven't fired off your first pitch yet. The hardest part is the first send — after that, the muscle memory kicks in.</p>
<p>Quickest path: pick one brand you already love, drop our default template in, hit send. Done.</p>
<p><a href="https://wecollably.com/brands" style="color:#5e51a8;font-weight:600">→ Open the brands directory</a></p>
<p>Cheers,<br>The team</p>`,
    },
    {
      name:    "Feature announcement template",
      subject: "New: AI brand-fit recommendations",
      html: `<p>Hey <strong>{{firstName}}</strong>,</p>
<p>We just shipped <strong>AI brand-fit recommendations</strong> — it scans your niche + social stats and surfaces brands that match you best. Less digging, more sending.</p>
<ul><li>Personalized to your audience</li><li>Free on all plans (including {{plan}})</li><li>Updated weekly</li></ul>
<p><a href="https://wecollably.com/brands?tab=recos" style="color:#5e51a8;font-weight:600">→ Try it now</a></p>`,
    },
    {
      name:    "Upgrade nudge — Plus",
      subject: "{{firstName}}, you're 80% through your monthly sends",
      html: `<p>Hey <strong>{{firstName}}</strong>,</p>
<p>Quick heads up — you've used 80% of your monthly send quota on the {{plan}} plan. Plus gives you 3× more sends, plus auto follow-ups and opened-no-reply pings.</p>
<p><a href="https://wecollably.com/profile-influencer" style="color:#5e51a8;font-weight:600">→ See the upgrade options</a></p>
<p>(If you'd rather wait, your quota resets on your next billing date.)</p>`,
    },
  ]
  await MarketingTemplate.deleteMany({ name: { $in: templates.map(t => t.name) } })
  await MarketingTemplate.insertMany(
    templates.map(t => ({ ...t, createdBy: admin._id })),
  )
  console.log(`✓ ${templates.length} templates seeded`)

  // ===== CAMPAIGNS =====
  const campaignNames = [
    "Q3 newsletter — draft",
    "Feature announcement — scheduled",
    "Plus tier upsell — scheduled (user_local)",
    "Welcome blast — sent",
    "Maintenance heads-up — canceled",
  ]
  await MarketingCampaign.deleteMany({ name: { $in: campaignNames } })
  await MarketingSend.deleteMany({}) // limpa logs antigos do seed pra estatísticas baterem

  // 1) DRAFT
  await MarketingCampaign.create({
    name:    campaignNames[0],
    subject: "WeCollably in Q3 — what's new",
    html:    `<p>Hey <strong>{{firstName}}</strong>,</p><p>Quick recap of what shipped this quarter: AI brand recs, plan rename to Pro/Plus/Max, inbox redesign, and (drumroll) campaigns are out of beta on Max.</p><p>Full notes <a href="https://wecollably.com/changelog">here</a>.</p>`,
    filter:  {},
    status:  "draft",
    deliveryMode: "absolute",
    createdBy: admin._id,
  })

  // 2) SCHEDULED absolute, amanhã 10am
  await MarketingCampaign.create({
    name:    campaignNames[1],
    subject: "New: AI brand-fit recommendations",
    html:    `<p>Hey <strong>{{firstName}}</strong>,</p><p>We just shipped AI brand-fit recommendations. Try it from the Brands page — left sidebar, "Recommended for you".</p>`,
    filter:  {},
    status:  "scheduled",
    deliveryMode: "absolute",
    scheduledAt: new Date(tomorrow.setHours(10, 0, 0, 0)),
    createdBy: admin._id,
  })

  // 3) SCHEDULED user_local, daqui a 2 dias 9am hora local de cada user
  await MarketingCampaign.create({
    name:    campaignNames[2],
    subject: "{{firstName}}, your inbox could be busier",
    html:    `<p>Hey <strong>{{firstName}}</strong>,</p><p>Plus gets you 3× more sends, follow-ups, and the open-no-reply nudge. Quick math: if you booked even one collab, it'd pay for itself.</p><p><a href="https://wecollably.com/profile-influencer">→ See Plus</a></p>`,
    filter:  { plans: ["free", "pro"] },
    status:  "scheduled",
    deliveryMode: "user_local",
    scheduledLocalDate: dateStr(new Date(now.getTime() + 2 * 86400000)),
    scheduledLocalHour: 9,
    createdBy: admin._id,
  })

  // 4) SENT — completa com stats reais
  const sentCampaign = await MarketingCampaign.create({
    name:    campaignNames[3],
    subject: "{{firstName}}, welcome to WeCollably 🎉",
    html: `<h2 style="margin:0 0 10px;color:#2f2b54;font-size:22px;">Welcome aboard, {{firstName}} 👋</h2>
<p>You're in. Here's the <strong>3-step playbook</strong> creators use to get their first brand reply in their first week:</p>
<ol style="padding-left:18px;line-height:1.7;">
  <li><strong>Connect a social.</strong> Brands trust audience stats more than promises.</li>
  <li><strong>Save a template.</strong> AI drafts one in 30 seconds; edit and you're done.</li>
  <li><strong>Send to one brand today.</strong> Doesn't matter which — the first pitch breaks the seal.</li>
</ol>
<p style="margin:20px 0;">
  <a href="https://wecollably.com/brands" style="display:inline-block;padding:11px 22px;border-radius:999px;background:linear-gradient(135deg,#2f2b54,#6f6aa1);color:#fff;font-weight:700;text-decoration:none;font-size:14px;">Browse the brand directory →</a>
</p>
<p style="font-size:13px;color:#64748b;">You're on the <strong>{{plan}}</strong> plan. Need a hand? Reply to this email — a real human is on the other side.</p>`,
    filter:  {},
    status:  "sent",
    deliveryMode: "absolute",
    scheduledAt: yesterday,
    sentAt:      yesterday,
    stats: {
      recipients:    42,
      sent:          39,
      failed:        1,
      skippedOptOut: 2,
      opened:        18,
      bounced:       3,
      unsubscribed:  1,
    },
    createdBy: admin._id,
  })

  // Gera alguns MarketingSend pro detail view ficar populado
  const fakeEmails = [
    "alice@example.com", "bob@example.com", "carol@example.com",
    "diego@studio.io", "elena@gmail.com", "felipe@madhippie.com",
    "grace@auroraskin.com", "henry@example.com", "iris@example.com",
    "jane@example.com",
  ]
  const FAKE_UAS = [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Edg/123.0",
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
  ]
  const FAKE_IPS = ["186.220.10.4", "201.86.55.91", "189.45.78.220", "200.140.18.5", "73.140.221.10"]
  // Pega 10 users reais pra associar com os sends (precisa de userId)
  const randomUsers: any[] = await User.find().select("_id").limit(10).lean()
  if (randomUsers.length > 0) {
    // 5 sends têm cliques (alguns múltiplos), pra exercitar a UI de histórico.
    const campaignLink = "https://wecollably.com/changelog"
    const clickProfiles = [
      [{ offsetMs: 130_000, url: campaignLink }, { offsetMs: 600_000, url: campaignLink }],
      [{ offsetMs: 90_000,  url: campaignLink }],
      [{ offsetMs: 180_000, url: campaignLink }, { offsetMs: 1200_000, url: "https://wecollably.com/templates" }],
      [{ offsetMs: 240_000, url: "https://wecollably.com/profile-influencer" }],
      [],
    ]
    await MarketingSend.insertMany(fakeEmails.slice(0, randomUsers.length).map((email, i) => {
      const sentAt = new Date(yesterday.getTime() + i * 60_000)
      const profile = i < clickProfiles.length ? clickProfiles[i] : []
      const clicks = profile.map((c, k) => ({
        at:  new Date(sentAt.getTime() + c.offsetMs),
        url: c.url,
        ip:  FAKE_IPS[(i + k) % FAKE_IPS.length],
        ua:  FAKE_UAS[(i + k) % FAKE_UAS.length],
      }))
      return {
        campaignId: sentCampaign._id,
        userId: randomUsers[i]._id,
        email,
        sentAt,
        firstOpenAt: i < 5 ? new Date(sentAt.getTime() + 120_000) : null,
        firstClickAt: clicks.length > 0 ? clicks[0].at : null,
        clickCount: clicks.length,
        clicks,
        bouncedAt: i === 7 ? new Date(sentAt.getTime() + 60_000) : null,
        unsubscribedAt: i === 8 ? new Date(sentAt.getTime() + 240_000) : null,
        providerMsgId: `re_demo_${i}`,
        trackingId: `tid_demo_camp_${i}`,
      }
    }))
    const totalClicked = clickProfiles.filter(p => p.length > 0).length
    // Patch o stats.clicked pra bater com os sends
    await MarketingCampaign.updateOne(
      { _id: sentCampaign._id },
      { $set: { "stats.clicked": totalClicked } },
    )
    console.log(`✓ ${randomUsers.length} sample sends for "Welcome blast" (${totalClicked} clicked)`)
  }

  // 5) CANCELED
  await MarketingCampaign.create({
    name:    campaignNames[4],
    subject: "Brief maintenance window tonight",
    html:    `<p>We're doing a quick maintenance window tonight from 11pm–midnight BR. You won't be able to send emails during that window. Sorry for the heads up.</p>`,
    filter:  {},
    status:  "canceled",
    deliveryMode: "absolute",
    createdBy: admin._id,
  })

  console.log(`✓ ${campaignNames.length} campaigns seeded`)

  // ===== TRIGGERS =====
  const triggerNames = [
    "Welcome nudge — 1d signup no send",
    "Verify reminder — 3d signup no verify",
    "First template push — 2d no template",
    "Quota upsell — 80% used",
    "First reply celebration",
    "Reactivate quiet creators — 14d after verify",
  ]
  await EmailTrigger.deleteMany({ name: { $in: triggerNames } })

  // ===== Helpers pra HTML fake mais "completo" no preview =====
  const cta = (href: string, label: string) => `
    <p style="margin:20px 0;">
      <a href="${href}" style="display:inline-block;padding:11px 22px;border-radius:999px;background:linear-gradient(135deg,#2f2b54,#6f6aa1);color:#fff;font-weight:700;text-decoration:none;font-size:14px;">${label}</a>
    </p>`
  const footer = `
    <p style="margin-top:26px;color:#98a2b3;font-size:12px;line-height:1.5;">
      Cheers,<br/>The WeCollably team<br/>
      <em>Reply to this email if you want a human to read it — we actually do.</em>
    </p>`

  const triggers = [
    {
      name:    triggerNames[0],
      subject: "Hey {{firstName}}, ready for your first send?",
      html: `<h2 style="margin:0 0 10px;color:#2f2b54;font-size:20px;">First send is the hardest part 🚀</h2>
<p>Hey <strong>{{firstName}}</strong>,</p>
<p>You signed up yesterday — that's the perfect moment to fire off your first pitch. The 30-second playbook:</p>
<ol style="padding-left:18px;line-height:1.7;">
  <li>Pick <strong>one brand</strong> you already love from the directory.</li>
  <li>Drop our default template (it auto-fills your name + niche).</li>
  <li>Hit send. Done.</li>
</ol>
<p>After the first one, your brain stops treating it like a big deal. We promise.</p>
${cta("https://wecollably.com/brands", "Open the brands directory")}
${footer}`,
      condition: { type: "signup_no_send", daysAfter: 1, requireNoSend: true },
      filter: {},
      isActive: true,
      sendAtHour: 10,
      sendAtMode: "scheduler" as const,
      stats: { totalSent: 47, lastRunAt: new Date(now.getTime() - 4 * 3600_000) },
    },
    {
      name:    triggerNames[1],
      subject: "Quick — verify your email so brand replies actually land",
      html: `<h2 style="margin:0 0 10px;color:#2f2b54;font-size:20px;">One quick step before brands reply to you 📬</h2>
<p>Hey <strong>{{firstName}}</strong>,</p>
<p>You signed up a few days back but your email isn't verified yet. Verification does 2 things:</p>
<ul style="padding-left:18px;line-height:1.7;">
  <li>Routes brand replies into your WeCollably inbox.</li>
  <li>Unlocks send quota on your <strong>{{plan}}</strong> plan.</li>
</ul>
<p>Takes 5 seconds — just click below and we re-send the verification link.</p>
${cta("https://wecollably.com/profile-influencer", "Verify my email")}
${footer}`,
      condition: { type: "signup_no_verify", daysAfter: 3 },
      filter: {},
      isActive: true,
      sendAtHour: null,
      sendAtMode: "scheduler" as const,
      stats: { totalSent: 12, lastRunAt: new Date(now.getTime() - 2 * 86400_000) },
    },
    {
      name:    triggerNames[2],
      subject: "{{firstName}}, save a template — it'll pay for itself by Friday",
      html: `<h2 style="margin:0 0 10px;color:#2f2b54;font-size:20px;">Write once, send 100× ✨</h2>
<p>Hey <strong>{{firstName}}</strong>,</p>
<p>A template with placeholders like <code>{{firstName}}</code> and <code>{{companyName}}</code> means you write it once and send it 100 times. The math gets silly fast.</p>
<p>Don't want to write one from scratch? <strong>AI drafts it for you in 30 seconds</strong> — and you can edit before saving.</p>
${cta("https://wecollably.com/templates", "Open AI template generator")}
<p style="font-size:13px;color:#64748b;">PS: most creators on the {{plan}} plan save their first template in the first week. You're a few clicks away.</p>
${footer}`,
      condition: { type: "signup_no_template", daysAfter: 2, requireNoSend: false },
      filter: { plans: ["free"] },
      isActive: false,
      sendAtHour: 14,
      sendAtMode: "user_local" as const,
      stats: { totalSent: 0, lastRunAt: null },
    },
    {
      name:    triggerNames[3],
      subject: "{{firstName}} — your {{plan}} plan is 80% used 📊",
      html: `<h2 style="margin:0 0 10px;color:#2f2b54;font-size:20px;">You're shipping. Don't slow down. 🏃‍♀️</h2>
<p>Hey <strong>{{firstName}}</strong>,</p>
<p>Quick heads up: you've used <strong>~80% of your monthly send quota</strong> on the {{plan}} plan. If you keep this pace, you'll hit the cap before reset day.</p>
<p>Plus gives you <strong>3× the sends</strong>, plus the things that compound:</p>
<ul style="padding-left:18px;line-height:1.7;">
  <li>Auto follow-ups (a brand that doesn't reply in 7d gets a polite ping).</li>
  <li>Opened-no-reply nudges (you only ping people who saw it but ghosted).</li>
  <li>Wider creator profile features for richer pitches.</li>
</ul>
${cta("https://wecollably.com/profile-influencer", "See Plus pricing")}
<p style="font-size:13px;color:#64748b;">Not ready? Your quota auto-resets — no action needed.</p>
${footer}`,
      condition: { type: "quota_near_limit", daysAfter: 0, quotaPercent: 80 },
      filter: { plans: ["free", "pro"] },
      isActive: true,
      sendAtHour: null,
      sendAtMode: "scheduler" as const,
      stats: { totalSent: 23, lastRunAt: new Date(now.getTime() - 6 * 3600_000) },
    },
    {
      name:    triggerNames[4],
      subject: "{{firstName}} — first brand reply is in! 🎉",
      html: `<h2 style="margin:0 0 10px;color:#bf2d99;font-size:22px;">A brand just replied to you 🎉</h2>
<p>Hey <strong>{{firstName}}</strong>,</p>
<p>This is the moment outreach "clicks" for most creators. Take 2 minutes to write a thoughtful reply — and remember the rules of thumb:</p>
<ul style="padding-left:18px;line-height:1.7;">
  <li>Mirror their tone (warm if warm, business-y if business-y).</li>
  <li>Confirm rates + deliverables before promising specifics.</li>
  <li>Reply within 24h — your odds drop 3× after that.</li>
</ul>
${cta("https://wecollably.com/inbox", "Go to inbox")}
<p style="font-size:13px;color:#64748b;">You did the hard part. Now finish strong.</p>
${footer}`,
      condition: { type: "first_reply_received", daysAfter: 0 },
      filter: {},
      isActive: true,
      sendAtHour: null,
      sendAtMode: "scheduler" as const,
      stats: { totalSent: 8, lastRunAt: new Date(now.getTime() - 30 * 60_000) },
    },
    {
      name:    triggerNames[5],
      subject: "Haven't seen you sending, {{firstName}} — anything blocking you?",
      html: `<h2 style="margin:0 0 10px;color:#2f2b54;font-size:20px;">Just checking in 🫶</h2>
<p>Hey <strong>{{firstName}}</strong>,</p>
<p>You verified your email a couple weeks ago but haven't sent anything yet. No pressure — wanted to ask: anything blocking you?</p>
<p>Common things we hear (with quick fixes):</p>
<ul style="padding-left:18px;line-height:1.7;">
  <li><strong>"I don't know which brand to start with."</strong> Try the directory — sort by "match score".</li>
  <li><strong>"I'm scared of what to write."</strong> Use AI templates — Adjust 2 sentences, send.</li>
  <li><strong>"I haven't connected my socials."</strong> 30 seconds. Unlocks audience stats in pitches.</li>
</ul>
<p>If it's something else, just reply to this email — a real human reads it.</p>
${cta("https://wecollably.com/brands", "Open the directory")}
${footer}`,
      condition: { type: "verify_no_send", daysAfter: 14, requireNoSend: true },
      filter: {},
      isActive: false,
      sendAtHour: 11,
      sendAtMode: "user_local" as const,
      stats: { totalSent: 0, lastRunAt: null },
    },
  ]
  const triggerDocs = await EmailTrigger.insertMany(triggers.map(t => ({ ...t, createdBy: admin._id })))
  console.log(`✓ ${triggers.length} triggers seeded`)

  // ===== TRIGGER SENDS — pra trigger detail popup ter conteúdo =====
  // Mapeia: triggerName → quantos sends + perfil de cliques/opens
  const triggerSeedPlans: Record<string, {
    count: number
    openedRatio: number    // 0..1
    clickedRatio: number   // 0..1
    bouncedIdx?: number    // qual índice fica como bounced
  }> = {
    [triggerNames[0]]: { count: 8, openedRatio: 0.62, clickedRatio: 0.25 },   // welcome nudge
    [triggerNames[1]]: { count: 5, openedRatio: 0.40, clickedRatio: 0.20, bouncedIdx: 3 },
    [triggerNames[3]]: { count: 6, openedRatio: 0.50, clickedRatio: 0.33 },   // quota upsell
    [triggerNames[4]]: { count: 3, openedRatio: 0.66, clickedRatio: 0.33 },   // first reply celebration
  }

  const usersForTriggers: any[] = await User.find().select("_id email firstName lastName plan").limit(10).lean()
  for (const trigger of triggerDocs) {
    const plan = triggerSeedPlans[trigger.name]
    if (!plan || usersForTriggers.length === 0) continue
    const sends: any[] = []
    let opened = 0, clicked = 0
    for (let i = 0; i < plan.count; i++) {
      const u = usersForTriggers[i % usersForTriggers.length]
      const sentAt = new Date(now.getTime() - (plan.count - i) * 3600_000)
      const isOpened  = i / plan.count <= plan.openedRatio
      const isClicked = isOpened && (i / plan.count <= plan.clickedRatio)
      if (isOpened) opened++
      if (isClicked) clicked++
      const clicks = isClicked ? [{
        at:  new Date(sentAt.getTime() + 120_000),
        url: "https://wecollably.com/profile-influencer",
        ip:  FAKE_IPS[i % FAKE_IPS.length],
        ua:  FAKE_UAS[i % FAKE_UAS.length],
      }] : []
      sends.push({
        triggerId: trigger._id,
        userId:    u._id,
        email:     u.email || `seed-${i}@example.com`,
        sentAt,
        firstOpenAt:  isOpened ? new Date(sentAt.getTime() + 90_000) : null,
        firstClickAt: clicks.length > 0 ? clicks[0].at : null,
        clickCount:   clicks.length,
        clicks,
        bouncedAt:    plan.bouncedIdx === i ? new Date(sentAt.getTime() + 30_000) : null,
        providerMsgId: `re_demo_trig_${trigger._id}_${i}`,
        trackingId:    `tid_demo_trig_${trigger._id}_${i}`,
      })
    }
    // Insere ignorando dup keys (caso re-rode o seed e os user IDs colidam)
    try { await MarketingSend.insertMany(sends, { ordered: false }) } catch { /* dedup expected */ }
    await EmailTrigger.updateOne(
      { _id: trigger._id },
      { $set: { "stats.totalOpened": opened, "stats.totalClicked": clicked } },
    )
  }
  console.log(`✓ trigger sends seeded for detail popups`)

  await mongoose.disconnect()
  console.log("\nDone. Open /adm/marketing to inspect.")
}

main().catch(e => { console.error(e); process.exit(1) })
