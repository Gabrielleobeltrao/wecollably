import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { Brand } from "../src/models/brand.js"
import { Conversation } from "../src/models/conversation.js"
import { Message } from "../src/models/message.js"
import { TalentManager } from "../src/models/talentManager.js"
import { TalentRelationship } from "../src/models/talentRelationship.js"
import { User } from "../src/models/user.js"

const DEMO_MANAGER_EMAIL = "demo@wecollably.com"
const DEMO_PREFIX = "[DEMO CONTACT HISTORY]"
const day = (offset: number) => new Date(Date.now() - offset * 86_400_000)

function slug(value: string) {
  return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 36) || "creator"
}

async function main() {
  await connectDB()
  if (mongoose.connection.name !== "wecollably_dev") throw new Error(`Refusing to seed Talent contact history into ${mongoose.connection.name}`)
  const manager: any = await User.findOne({ email: DEMO_MANAGER_EMAIL }).select({ _id: 1 }).lean()
  if (!manager || !await TalentManager.exists({ managerUserId: manager._id, status: "active" })) throw new Error("The demo account is not an active Talent manager")
  const links: any[] = await TalentRelationship.find({ managerUserId: manager._id, status: "active" }).sort({ createdAt: 1 }).select({ creatorUserId: 1 }).lean()
  if (!links.length) throw new Error("The demo manager has no active Talent creators")
  const brands: any[] = await Brand.find({}).sort({ name: 1, _id: 1 }).select({ name: 1, emailList: 1 }).lean()
  const contactableBrands = brands.flatMap((brand) => {
    const email = (Array.isArray(brand.emailList) ? brand.emailList : [])
      .map((entry: any) => String(entry?.email || "").trim().toLowerCase())
      .find((value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
    return email ? [{ ...brand, demoRecipient: email }] : []
  }).slice(0, 8)
  if (!contactableBrands.length) throw new Error("No brands with listed email contacts are available to attach demo contact history")

  let createdThreads = 0
  let createdMessages = 0
  let updatedRecipients = 0
  for (const [creatorIndex, link] of links.entries()) {
    const creator: any = await User.findById(link.creatorUserId).select({ firstName: 1, lastName: 1, username: 1 }).lean()
    if (!creator) continue
    const creatorName = [creator.firstName, creator.lastName].filter(Boolean).join(" ").trim() || "Demo Creator"
    const senderSlug = slug(String(creator.username || creatorName))
    const fromAddress = `${senderSlug}@wecollably.com`

    for (const [brandIndex, brand] of contactableBrands.entries()) {
      const brandName = String(brand.name || "Brand")
      const recipient = String(brand.demoRecipient)
      const threadSubject = `${DEMO_PREFIX} ${creatorName} · ${brandName}`
      let conversation: any = await Conversation.findOne({ userId: link.creatorUserId, talentManagerUserId: manager._id, talentManagerPrivate: true, brandId: brand._id, subject: threadSubject })
      if (!conversation) {
        conversation = await Conversation.create({
          userId: link.creatorUserId,
          talentManagerPrivate: true,
          talentManagerUserId: manager._id,
          brandId: brand._id,
          brandEmail: recipient,
          replyAddress: fromAddress,
          replyToken: `demo-${String(link.creatorUserId).slice(-5)}-${String(brand._id).slice(-5)}`,
          subject: threadSubject,
          status: "open",
          unreadCount: 0,
          lastMessageAt: day(14 + ((creatorIndex * 13 + brandIndex * 7) % 150)),
          deletedAt: null,
        })
        createdThreads += 1
      } else if (String(conversation.brandEmail || "").toLowerCase() !== recipient) {
        await Conversation.updateOne({ _id: conversation._id }, { $set: { brandEmail: recipient } })
        conversation.brandEmail = recipient
      }

      // Keep earlier demo history visible in the per-contact panel, which
      // intentionally filters by the exact recipient selected from the brand.
      const recipientUpdate = await Message.updateMany(
        { conversationId: conversation._id, sentByTalentManagerUserId: manager._id, direction: "outbound", toAddress: { $ne: recipient } },
        { $set: { toAddress: recipient } },
      )
      updatedRecipients += recipientUpdate.modifiedCount

      const sentMessages = await Message.countDocuments({ conversationId: conversation._id, sentByTalentManagerUserId: manager._id, direction: "outbound" })
      const targetMessages = 2 + ((creatorIndex + brandIndex) % 2)
      for (let messageIndex = sentMessages; messageIndex < targetMessages; messageIndex += 1) {
        const contactedAt = day(12 + ((creatorIndex * 17 + brandIndex * 11 + messageIndex * 21) % 165))
        const subject = messageIndex === 0
          ? `Creator partnership idea for ${brandName}`
          : messageIndex === 1
            ? `Following up · ${brandName} and ${creatorName}`
            : `A quick check-in about ${brandName}`
        const text = messageIndex === 0
          ? `Hi there, I’m reaching out on behalf of ${creatorName} with a creator partnership idea for ${brandName}. We would love to share a tailored concept for your team to review.`
          : messageIndex === 1
            ? `Hi, just following up on our partnership idea for ${brandName}. If the timing is not right, we would be happy to reconnect around a future campaign.`
            : `Hello, checking once more in case the earlier note got buried. Please let us know if there is a better contact for creator partnerships at ${brandName}.`
        await Message.create({
          conversationId: conversation._id,
          userId: link.creatorUserId,
          sentByTalentManagerUserId: manager._id,
          direction: "outbound",
          fromAddress,
          fromName: creatorName,
          toAddress: conversation.brandEmail,
          subject,
          html: `<p>${text}</p><p>Best,<br>${creatorName}</p>`,
          text: `${text}\n\nBest,\n${creatorName}`,
          status: messageIndex % 2 === 0 ? "delivered" : "sent",
          sentAt: contactedAt,
          createdAt: contactedAt,
          updatedAt: contactedAt,
          isFollowup: messageIndex > 0,
          followupIndex: messageIndex > 0 ? messageIndex : null,
          countsTowardEmailQuota: false,
        })
        createdMessages += 1
      }
      const latest = await Message.findOne({ conversationId: conversation._id, direction: "outbound" }).sort({ sentAt: -1, _id: -1 }).select({ sentAt: 1 }).lean() as any
      if (latest?.sentAt) await Conversation.updateOne({ _id: conversation._id }, { $set: { lastMessageAt: latest.sentAt } })
    }
  }
  console.log(`Added ${createdMessages} fake sent-contact record(s), updated ${updatedRecipients} demo recipient address(es), and created ${createdThreads} demo thread(s) for ${DEMO_MANAGER_EMAIL}. Demo sends are local-only; no email was sent.`)
}

main().catch((error) => { console.error(error); process.exitCode = 1 }).finally(async () => { await mongoose.disconnect() })
