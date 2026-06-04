// One-off seed pra mostrar os 3 estados (pending/sent/replied) na campanha
// ativa da conta demo. Idempotente: re-rodar não duplica convs.
//
// Uso:
//   cd backend && npx tsx scripts/seedCampaignDemo.ts

import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { User } from "../src/models/user.js"
import { Campaign } from "../src/models/campaign.js"
import { Conversation } from "../src/models/conversation.js"
import { Message } from "../src/models/message.js"

const DEMO_EMAIL = "demo@wecollably.com"

function genReplyToken() {
  return Math.random().toString(36).slice(2, 12).padStart(10, "0")
}

async function main() {
  await connectDB()

  const user = await User.findOne({ email: DEMO_EMAIL }).lean() as any
  if (!user) throw new Error(`User ${DEMO_EMAIL} not found`)
  console.log(`✓ user ${user._id} (${DEMO_EMAIL})`)

  // Pega a campanha ativa, ou a mais recente
  let campaign = await Campaign.findOne({ userId: user._id, status: "active" }) as any
  if (!campaign) campaign = await Campaign.findOne({ userId: user._id }).sort({ createdAt: -1 }) as any
  if (!campaign) throw new Error("No campaign on demo account — cria uma primeiro")
  console.log(`✓ campaign ${campaign._id} (status=${campaign.status})`)

  const MAIL_FROM_DOMAIN = (process.env.MAIL_FROM_DOMAIN || "wecollably.com").trim()
  const localPart = (user as any).username || "demo"
  const replyAddress = `${localPart}@${MAIL_FROM_DOMAIN}`

  let createdSent = 0
  let createdReplied = 0
  let skipped = 0

  for (const q of campaign.queue || []) {
    const emails: string[] = Array.isArray(q.emails) ? q.emails : []
    if (emails.length === 0) continue

    // Distribui estados pelos emails da brand: o 1º fica pendente, o 2º vira "sent",
    // o 3º vira "replied". Brand com 1 email só não recebe nada (já tá pending por default).
    const plans: Array<{ email: string; status: "open" | "replied" }> = []
    if (emails[1]) plans.push({ email: emails[1].toLowerCase(), status: "open" })     // sent (sem reply)
    if (emails[2]) plans.push({ email: emails[2].toLowerCase(), status: "replied" })  // replied
    // se a brand tem só 2 emails, dá um replied no segundo pra ter variedade
    if (emails.length === 2 && plans.length === 1) {
      // sobrescreve: vira replied
      plans[0].status = "replied"
    }

    for (const plan of plans) {
      const exists = await Conversation.findOne({
        campaignId: campaign._id, brandId: q.brandId, brandEmail: plan.email,
      }).select("_id").lean()
      if (exists) { skipped++; continue }

      const convId = new mongoose.Types.ObjectId()
      const now = new Date()
      const conv = await Conversation.create({
        _id:           convId,
        userId:        user._id,
        brandId:       q.brandId,
        brandEmail:    plan.email,
        replyAddress,
        replyToken:    genReplyToken(),
        subject:       "[demo] Seed conv",
        lastMessageAt: now,
        status:        plan.status,
        unreadCount:   plan.status === "replied" ? 1 : 0,
        followupIndex: 0,
        followupMax:   0,
        followupDelayDays: 7,
        nextFollowupAt:    null,
        campaignId:        campaign._id,
      })

      // Cria a mensagem outbound (envio inicial fake) + se status=replied, a inbound também
      await Message.create({
        conversationId: conv._id,
        userId:         user._id,
        direction:      "outbound",
        fromAddress:    replyAddress,
        fromName:       [user.firstName, user.lastName].filter(Boolean).join(" "),
        toAddress:      plan.email,
        subject:        "[demo] Seed initial",
        html:           "<p>Hi! This is a seeded demo outbound for UI testing.</p>",
        text:           "Hi! This is a seeded demo outbound for UI testing.",
        provider:       "resend",
        status:         "sent",
        trackingId:     null,
      })
      if (plan.status === "replied") {
        await Message.create({
          conversationId: conv._id,
          userId:         user._id,
          direction:      "inbound",
          fromAddress:    plan.email,
          fromName:       "",
          toAddress:      replyAddress,
          subject:        "Re: [demo] Seed initial",
          html:           "<p>Thanks for reaching out! Let's chat next week.</p>",
          text:           "Thanks for reaching out! Let's chat next week.",
          status:         "received",
        })
        createdReplied++
      } else {
        createdSent++
      }
    }
  }

  // Atualiza stats da campanha pra refletir o seed
  await Campaign.updateOne(
    { _id: campaign._id },
    {
      $inc: {
        "stats.totalSent":    createdSent + createdReplied,
        "stats.totalReplied": createdReplied,
      },
      $set: { "stats.lastSentAt": new Date() },
    },
  )

  console.log(`\nSeed done:`)
  console.log(`  sent (open)    : ${createdSent}`)
  console.log(`  replied        : ${createdReplied}`)
  console.log(`  skipped (dup)  : ${skipped}`)
  console.log(`\nAbre /campaigns no app pra ver as pílulas coloridas no bloco Campaign brands.`)

  await mongoose.disconnect()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
