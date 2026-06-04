// Seed pra mostrar variedade de estados de ciclo na UI da conta demo:
// - Pending · C2  (conv antiga sem reply, cooldown bateu → próximo ciclo)
// - Sent · C2     (conv antiga + nova → atualmente no ciclo 2)
// - Replied       (qualquer ciclo, banido)
// Idempotente — re-rodar não duplica nada.

import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { User } from "../src/models/user.js"
import { Campaign } from "../src/models/campaign.js"
import { Conversation } from "../src/models/conversation.js"
import { Message } from "../src/models/message.js"

const DEMO_EMAIL = "demo@wecollably.com"
const DAY = 86_400_000

function randomToken() {
  return Math.random().toString(36).slice(2, 12).padStart(10, "0")
}

async function createSeedConv(opts: {
  userId: any
  brandId: any
  email: string
  replyAddress: string
  campaignId: any
  fromAddress: string
  fromName: string
  ageDays: number              // quantos dias atrás criar
  status?: "open" | "replied"
}) {
  const createdAt = new Date(Date.now() - opts.ageDays * DAY)
  const conv = await Conversation.create({
    _id:           new mongoose.Types.ObjectId(),
    userId:        opts.userId,
    brandId:       opts.brandId,
    brandEmail:    opts.email,
    replyAddress:  opts.replyAddress,
    replyToken:    randomToken(),
    subject:       "[demo] Seeded cycle conv",
    lastMessageAt: createdAt,
    status:        opts.status || "open",
    unreadCount:   opts.status === "replied" ? 1 : 0,
    followupIndex: 0,
    followupMax:   0,
    followupDelayDays: 7,
    nextFollowupAt: null,
    campaignId:    opts.campaignId,
  })
  // Sobrescreve createdAt direto (Mongoose normalmente bloqueia, mas updateOne com $set funciona)
  await Conversation.updateOne({ _id: conv._id }, { $set: { createdAt, updatedAt: createdAt } })
  await Message.create({
    conversationId: conv._id,
    userId:         opts.userId,
    direction:      "outbound",
    fromAddress:    opts.fromAddress,
    fromName:       opts.fromName,
    toAddress:      opts.email,
    subject:        "[demo] Initial",
    html:           "<p>Seeded.</p>",
    text:           "Seeded.",
    provider:       "resend",
    status:         "sent",
  })
  if (opts.status === "replied") {
    await Message.create({
      conversationId: conv._id,
      userId:         opts.userId,
      direction:      "inbound",
      fromAddress:    opts.email,
      fromName:       "",
      toAddress:      opts.replyAddress,
      subject:        "Re: [demo] Initial",
      html:           "<p>Thanks!</p>",
      text:           "Thanks!",
      status:         "received",
    })
  }
  return conv
}

async function main() {
  await connectDB()

  const user = await User.findOne({ email: DEMO_EMAIL }).lean() as any
  if (!user) throw new Error(`User ${DEMO_EMAIL} not found`)

  let campaign = await Campaign.findOne({ userId: user._id, status: "active" }) as any
  if (!campaign) campaign = await Campaign.findOne({ userId: user._id }).sort({ createdAt: -1 }) as any
  if (!campaign) throw new Error("No campaign on demo account")

  const cooldownDays = Number((campaign as any).schedule?.loopCooldownDays) || 30
  console.log(`✓ campaign ${campaign._id} (loopCooldownDays=${cooldownDays})`)

  const MAIL_FROM_DOMAIN = (process.env.MAIL_FROM_DOMAIN || "wecollably.com").trim()
  const localPart = (user as any).username || "demo"
  const replyAddress = `${localPart}@${MAIL_FROM_DOMAIN}`
  const fromName = [user.firstName, user.lastName].filter(Boolean).join(" ")

  // Pega brands com pelo menos 3 emails — usa pra distribuir cenários
  const queue = (campaign.queue || []).filter((q: any) => Array.isArray(q.emails) && q.emails.length >= 1)
  if (queue.length === 0) throw new Error("Campaign queue is empty — roda seedCampaignDemo primeiro")

  let pendingC2 = 0   // Pending · C2 (conv antiga sem reply, cooldown bateu)
  let sentC2 = 0      // Sent · C2 (conv antiga + nova recente)
  let sentC3 = 0      // Sent · C3 (2 convs antigas + 1 nova)
  let skipped = 0

  // Distribui cenários pelos primeiros brands
  for (let i = 0; i < queue.length; i++) {
    const q = queue[i]
    const emails: string[] = q.emails
    // Scenario rotation: 0=pendingC2, 1=sentC2, 2=sentC3, 3=skip
    const scenario = i % 4
    if (scenario === 3) { skipped++; continue }
    const targetEmail = String(emails[0]).toLowerCase()

    // Limpa convs anteriores desse pair pra evitar misturar com seed antigo
    const existing = await Conversation.find({
      campaignId: campaign._id, brandId: q.brandId, brandEmail: targetEmail,
    }).select("_id").lean() as any[]
    if (existing.length > 0) {
      const ids = existing.map((c) => c._id)
      await Conversation.deleteMany({ _id: { $in: ids } })
      await Message.deleteMany({ conversationId: { $in: ids } })
    }

    if (scenario === 0) {
      // Pending · C2 — 1 conv antiga (60d), sem reply
      await createSeedConv({
        userId: user._id, brandId: q.brandId, email: targetEmail,
        replyAddress, campaignId: campaign._id,
        fromAddress: replyAddress, fromName,
        ageDays: Math.max(45, cooldownDays + 15), status: "open",
      })
      pendingC2++
    } else if (scenario === 1) {
      // Sent · C2 — 1 antiga + 1 recente (hoje)
      await createSeedConv({
        userId: user._id, brandId: q.brandId, email: targetEmail,
        replyAddress, campaignId: campaign._id,
        fromAddress: replyAddress, fromName,
        ageDays: Math.max(45, cooldownDays + 15), status: "open",
      })
      await createSeedConv({
        userId: user._id, brandId: q.brandId, email: targetEmail,
        replyAddress, campaignId: campaign._id,
        fromAddress: replyAddress, fromName,
        ageDays: 1, status: "open",
      })
      sentC2++
    } else if (scenario === 2) {
      // Sent · C3 — 2 antigas + 1 recente
      await createSeedConv({
        userId: user._id, brandId: q.brandId, email: targetEmail,
        replyAddress, campaignId: campaign._id,
        fromAddress: replyAddress, fromName,
        ageDays: Math.max(120, cooldownDays * 4), status: "open",
      })
      await createSeedConv({
        userId: user._id, brandId: q.brandId, email: targetEmail,
        replyAddress, campaignId: campaign._id,
        fromAddress: replyAddress, fromName,
        ageDays: Math.max(60, cooldownDays + 30), status: "open",
      })
      await createSeedConv({
        userId: user._id, brandId: q.brandId, email: targetEmail,
        replyAddress, campaignId: campaign._id,
        fromAddress: replyAddress, fromName,
        ageDays: 2, status: "open",
      })
      sentC3++
    }
  }

  console.log(`\nSeed cycles done:`)
  console.log(`  Pending · C2 : ${pendingC2}`)
  console.log(`  Sent · C2    : ${sentC2}`)
  console.log(`  Sent · C3    : ${sentC3}`)
  console.log(`  skipped      : ${skipped}`)
  console.log(`\nAbre /campaigns no app pra ver as pílulas com indicador "·C2" / "·C3".`)

  await mongoose.disconnect()
}

main().catch((err) => { console.error(err); process.exit(1) })
