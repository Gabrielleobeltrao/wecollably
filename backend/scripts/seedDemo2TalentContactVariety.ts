import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { Brand } from "../src/models/brand.js"
import { Conversation } from "../src/models/conversation.js"
import { Message } from "../src/models/message.js"
import { TalentManager } from "../src/models/talentManager.js"
import { TalentRelationship } from "../src/models/talentRelationship.js"
import { User } from "../src/models/user.js"

const DEMO_CREATOR_EMAIL = "demo2@dev-test.local"
const DEMO_MANAGER_EMAIL = "demo@wecollably.com"
const DEMO_PREFIX = "[DEMO2 CONTACT VARIETY]"
const CONTACT_LABELS = ["partnerships", "creators", "press"] as const
const ageInDays = (days: number) => new Date(Date.now() - days * 86_400_000)

function slug(value: string) {
  return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 36) || "brand"
}

async function main() {
  await connectDB()
  if (mongoose.connection.name !== "wecollably_dev") throw new Error(`Refusing to seed Demo 2 contacts into ${mongoose.connection.name}`)

  const creator: any = await User.findOne({ email: DEMO_CREATOR_EMAIL }).select({ _id: 1, firstName: 1, lastName: 1, username: 1 }).lean()
  const manager: any = await User.findOne({ email: DEMO_MANAGER_EMAIL }).select({ _id: 1, email: 1 }).lean()
  if (!creator || !manager) throw new Error("Demo 2 or its Demo manager account is missing")
  if (!await TalentManager.exists({ managerUserId: manager._id, status: "active" })) throw new Error("Demo manager is not active")
  if (!await TalentRelationship.exists({ managerUserId: manager._id, creatorUserId: creator._id, status: "active" })) throw new Error("Demo 2 is not actively linked to the Demo manager")

  const conversations: any[] = await Conversation.find({
    userId: creator._id,
    talentManagerPrivate: true,
    talentManagerUserId: manager._id,
    brandId: { $ne: null },
    deletedAt: null,
  }).sort({ lastMessageAt: -1, _id: 1 }).select({ _id: 1, brandId: 1 }).lean()
  const byBrand = new Map<string, any>()
  for (const conversation of conversations) if (!byBrand.has(String(conversation.brandId))) byBrand.set(String(conversation.brandId), conversation)
  const selected = [...byBrand.values()].slice(0, 8)
  if (!selected.length) throw new Error("Demo 2 has no brand contact threads to add address variety to")

  const creatorName = [creator.firstName, creator.lastName].filter(Boolean).join(" ").trim() || "Demo Two"
  const fromAddress = `${slug(String(creator.username || creatorName))}@wecollably.com`
  let created = 0
  let skipped = 0
  for (const [brandIndex, conversation] of selected.entries()) {
    const brand: any = await Brand.findById(conversation.brandId).select({ name: 1 }).lean()
    const brandName = String(brand?.name || "Brand")
    const brandSlug = slug(brandName).replaceAll("-", "")
    for (const [addressIndex, label] of CONTACT_LABELS.entries()) {
      const recipient = `${label}@${brandSlug}.example`
      const subject = `${DEMO_PREFIX} ${brandName} · ${label}`
      const alreadyExists = await Message.exists({ conversationId: conversation._id, sentByTalentManagerUserId: manager._id, subject })
      if (alreadyExists) { skipped += 1; continue }
      const sentAt = ageInDays(brandIndex * 4 + addressIndex + 1)
      const text = `Demo-only contact to the ${label} team at ${brandName}, sent on behalf of ${creatorName}. This record is for previewing multiple brand contact addresses.`
      await Message.create({
        conversationId: conversation._id,
        userId: creator._id,
        sentByTalentManagerUserId: manager._id,
        direction: "outbound",
        fromAddress,
        fromName: creatorName,
        toAddress: recipient,
        subject,
        html: `<p>${text}</p><p>Best,<br>${creatorName}</p>`,
        text: `${text}\n\nBest,\n${creatorName}`,
        status: addressIndex === 1 ? "sent" : "delivered",
        sentAt,
        createdAt: sentAt,
        updatedAt: sentAt,
        isFollowup: false,
        followupIndex: null,
        countsTowardEmailQuota: false,
      })
      created += 1
    }
    const latest = await Message.findOne({ conversationId: conversation._id, sentByTalentManagerUserId: manager._id, direction: "outbound" }).sort({ sentAt: -1, _id: -1 }).select({ sentAt: 1 }).lean() as any
    if (latest?.sentAt) await Conversation.updateOne({ _id: conversation._id }, { $set: { lastMessageAt: latest.sentAt } })
  }

  console.log(`Added ${created} local demo contact(s) across ${selected.length} brands for Demo Two; skipped ${skipped} existing sample(s). Addresses use reserved .example domains; no email was sent.`)
}

main().catch((error) => { console.error(error); process.exitCode = 1 }).finally(async () => { await mongoose.disconnect() })
