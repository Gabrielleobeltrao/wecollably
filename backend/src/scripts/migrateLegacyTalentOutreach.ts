import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../bd.js"
import { Conversation } from "../models/conversation.js"
import { InboxCategory } from "../models/inboxCategory.js"
import { Message } from "../models/message.js"
import { TalentInboxCategory } from "../models/talentInboxCategory.js"
import { TalentManager } from "../models/talentManager.js"
import { TalentOffer } from "../models/talentOffer.js"
import { TalentRelationship } from "../models/talentRelationship.js"
import { TalentTemplate } from "../models/talentTemplate.js"
import { User } from "../models/user.js"

// One-time migration for creators whose manager used their normal Creator
// workspace before the isolated Talent workspace existed. This script is
// deliberately manual; it must never run as part of server startup/deploy.
const args = Object.fromEntries(process.argv.slice(2).filter((arg) => arg.startsWith("--")).map((arg) => {
  const [key, ...rest] = arg.slice(2).split("=")
  return [key, rest.join("=") || "true"]
}))

function normalizeEmail(value: unknown) { return String(value || "").trim().toLowerCase() }
function sameId(left: unknown, right: unknown) { return String(left || "") === String(right || "") }
function maskedAddress(value: unknown) {
  const email = normalizeEmail(value)
  const at = email.lastIndexOf("@")
  return at > 0 ? `${email.slice(0, Math.min(3, at))}***${email.slice(at)}` : "address unavailable"
}

function requiredEmail(key: string) {
  const value = normalizeEmail(args[key])
  if (!value || !value.includes("@")) throw new Error(`--${key}=email is required`)
  return value
}

function parseCreatorEmails() {
  const emails = String(args["creator-emails"] || "").split(",").map(normalizeEmail).filter(Boolean)
  if (!emails.length || emails.some((email) => !email.includes("@"))) throw new Error("--creator-emails=email1,email2 is required")
  if (new Set(emails).size !== emails.length) throw new Error("Creator emails must be unique")
  return emails
}

async function main() {
  await connectDB()
  const managerEmail = requiredEmail("manager-email")
  const creatorEmails = parseCreatorEmails()
  const managerUser: any = await User.findOne({ email: managerEmail }).select({ _id: 1, email: 1 }).lean()
  if (!managerUser) throw new Error(`Manager account not found: ${managerEmail}`)
  const managerId = managerUser._id as mongoose.Types.ObjectId
  if (!await TalentManager.exists({ managerUserId: managerId, status: "active" })) throw new Error("The manager must already be enabled as an active Talent Manager")

  const creators: any[] = await User.find({ email: { $in: creatorEmails } }).select({ _id: 1, email: 1, firstName: 1, lastName: 1, templates: 1, followupTemplates: 1 }).lean()
  const creatorByEmail = new Map(creators.map((creator) => [normalizeEmail(creator.email), creator]))
  const missingEmails = creatorEmails.filter((email) => !creatorByEmail.has(email))
  if (missingEmails.length) throw new Error(`Creator account(s) not found: ${missingEmails.join(", ")}`)

  const creatorIds = creators.map((creator) => creator._id as mongoose.Types.ObjectId)
  const relationships: any[] = await TalentRelationship.find({ managerUserId: managerId, creatorUserId: { $in: creatorIds }, status: "active" }).select({ creatorUserId: 1, _id: 1 }).lean()
  const activeCreatorIds = new Set(relationships.map((relationship) => String(relationship.creatorUserId)))
  if (creatorIds.some((id) => !activeCreatorIds.has(String(id)))) throw new Error("Link both Creator accounts to this manager in Admin before running this migration")

  const report: any[] = []
  for (const creator of creators) {
    const conversations = await Conversation.find({ userId: creator._id }).select({ _id: 1, subject: 1, brandEmail: 1, talentManagerPrivate: 1, talentManagerUserId: 1, categoryId: 1, talentCategoryId: 1 }).lean()
    const conversationIds = conversations.map((conversation: any) => conversation._id)
    const messageCounts = conversationIds.length ? await Message.aggregate([
      { $match: { userId: creator._id, conversationId: { $in: conversationIds } } },
      { $group: { _id: "$direction", count: { $sum: 1 }, outboundUnattributed: { $sum: { $cond: [{ $and: [{ $eq: ["$direction", "outbound"] }, { $eq: ["$sentByTalentManagerUserId", null] }] }, 1, 0] } } } },
    ]) : []
    const outbound = messageCounts.find((row: any) => row._id === "outbound")
    const inbound = messageCounts.find((row: any) => row._id === "inbound")
    const creatorTemplates: any[] = Array.isArray(creator.templates) ? creator.templates : []
    const followupTemplates: any[] = Array.isArray(creator.followupTemplates) ? creator.followupTemplates : []
    const templateAttachments = creatorTemplates.reduce((count, template) => count + (Array.isArray(template.attachments) ? template.attachments.length : 0), 0)
    const offers = await TalentOffer.countDocuments({ creatorUserId: creator._id })
    const categories = await InboxCategory.countDocuments({ userId: creator._id })
    report.push({
      creator,
      conversationIds,
      conversations,
      summary: {
        account: normalizeEmail(creator.email),
        conversations: conversations.length,
        messagesOutbound: Number(outbound?.count || 0),
        messagesInbound: Number(inbound?.count || 0),
        outboundWithoutManagerAttribution: Number(outbound?.outboundUnattributed || 0),
        templates: creatorTemplates.length,
        followupTemplates: followupTemplates.length,
        templateAttachments,
        offers,
        categories,
      },
    })
  }

  if (args.apply !== "true") {
    console.log(`Connected database: ${mongoose.connection.name}`)
    console.log("PREVIEW ONLY — no database records were changed.")
    console.log(`Talent Manager: ${managerEmail} (${managerId})`)
    for (const item of report) {
      console.log(`\nCreator: ${item.summary.account} (${item.creator._id})`)
      console.log(JSON.stringify(item.summary, null, 2))
      console.log("Conversations to migrate:")
      for (const conversation of item.conversations) {
        console.log(`  ${conversation._id} | ${new Date((conversation as any).lastMessageAt || (conversation as any).updatedAt || Date.now()).toISOString()} | ${maskedAddress((conversation as any).brandEmail)} | ${String((conversation as any).subject || "(no subject)").replace(/\s+/g, " ").slice(0, 100)}`)
      }
    }
    console.log("\nAfter reviewing the complete list, run once with --apply=true --confirm-all-legacy-data-belongs-to-manager=true.")
    return
  }

  if (args["confirm-all-legacy-data-belongs-to-manager"] !== "true") throw new Error("Apply requires --confirm-all-legacy-data-belongs-to-manager=true")
  const expectedDb = String(args["expected-db"] || "").trim()
  if (!expectedDb) throw new Error("Apply requires --expected-db=<exact production database name> from the reviewed preview")
  if (mongoose.connection.name !== expectedDb) throw new Error(`Connected database mismatch: expected '${expectedDb}', connected to '${mongoose.connection.name}'. Nothing was changed.`)
  for (const item of report) {
    const session = await mongoose.startSession()
    let alreadyMigrated = false
    try {
      await session.withTransaction(async () => {
        const creator = item.creator
        const legacyTemplates: any[] = Array.isArray(creator.templates) ? creator.templates : []
        const legacyFollowups: any[] = Array.isArray(creator.followupTemplates) ? creator.followupTemplates : []
        if (item.conversations.length > 0 && legacyTemplates.length === 0 && legacyFollowups.length === 0 && item.conversations.every((conversation: any) => conversation.talentManagerPrivate === true && sameId(conversation.talentManagerUserId, managerId))) {
          alreadyMigrated = true
          return
        }
        const relationship: any = await TalentRelationship.findOne({ managerUserId: managerId, creatorUserId: creator._id, status: "active" }).session(session).lean()
        if (!relationship) throw new Error(`Active relationship disappeared for ${creator.email}; transaction rolled back`)

        const conflicts = await Conversation.exists({ userId: creator._id, talentManagerPrivate: true, talentManagerUserId: { $ne: managerId } }).session(session)
        if (conflicts) throw new Error(`Creator ${creator.email} already has Talent conversations owned by another manager; transaction rolled back`)

        const legacyCategories: any[] = await InboxCategory.find({ userId: creator._id }).session(session).lean()
        const managerCategories: any[] = await TalentInboxCategory.find({ managerUserId: managerId, creatorUserId: creator._id }).session(session).lean()
        const categoriesByName = new Map(managerCategories.map((category) => [String(category.normalizedName), category]))
        const categoryMap = new Map<string, mongoose.Types.ObjectId>()
        for (const category of legacyCategories) {
          let target: any = categoriesByName.get(String(category.normalizedName))
          if (!target) {
            const [created] = await TalentInboxCategory.create([{
              managerUserId: managerId, creatorUserId: creator._id, name: category.name, normalizedName: category.normalizedName,
              color: category.color || "#5e51a8", icon: category.icon || "tag",
            }], { session })
            target = created
            categoriesByName.set(String(category.normalizedName), created)
          }
          categoryMap.set(String(category._id), target._id)
        }

        const conversationUpdates = item.conversations.map((conversation: any) => {
          const oldCategoryId = String(conversation.categoryId || "")
          const talentCategoryId = categoryMap.get(oldCategoryId) || conversation.talentCategoryId || null
          return {
            updateOne: {
              filter: { _id: conversation._id, userId: creator._id },
              update: { $set: { talentManagerPrivate: true, talentManagerUserId: managerId, talentCategoryId } },
            },
          }
        })
        if (conversationUpdates.length) {
          await Conversation.bulkWrite(conversationUpdates, { session, ordered: false })
        }
        if (item.conversationIds.length) {
          const unattributedFromOtherManager = await Message.exists({
            userId: creator._id, conversationId: { $in: item.conversationIds }, direction: "outbound",
            sentByTalentManagerUserId: { $exists: true, $nin: [null, managerId] },
          }).session(session)
          if (unattributedFromOtherManager) throw new Error(`An outbound message for ${creator.email} is attributed to a different manager; transaction rolled back`)
          await Message.updateMany({ userId: creator._id, conversationId: { $in: item.conversationIds }, direction: "outbound", sentByTalentManagerUserId: null }, { $set: { sentByTalentManagerUserId: managerId } }, { session })
        }

        const templateIdMap = new Map<string, string>()
        for (const template of legacyTemplates) {
          const [migrated] = await TalentTemplate.create([{
            managerUserId: managerId, creatorUserIds: [creator._id], defaultCreatorUserIds: [], availableToAll: false,
            name: String(template.name || "Migrated Creator template").slice(0, 80),
            type: ["initial", "followup", "opened_noreply", "signature"].includes(template.type) ? template.type : "initial",
            signatureKey: String(template.signatureKey || "").slice(0, 60),
            subject: String(template.title || "").slice(0, 500),
            body: String(template.body || ""),
            attachments: Array.isArray(template.attachments) ? template.attachments : [],
          }], { session })
          if (template._id) templateIdMap.set(String(template._id), String(migrated._id))
        }
        for (const [index, template] of legacyFollowups.entries()) {
          const [migrated] = await TalentTemplate.create([{
            managerUserId: managerId, creatorUserIds: [creator._id], defaultCreatorUserIds: [], availableToAll: false,
            name: `Migrated follow-up ${index + 1}`.slice(0, 80), type: "followup", subject: "", body: String(template.body || ""),
          }], { session })
          if (template._id) templateIdMap.set(String(template._id), String(migrated._id))
        }
        const conversationsWithSchedules: any[] = item.conversationIds.length
          ? await Conversation.find({ _id: { $in: item.conversationIds }, userId: creator._id }).session(session)
            .select({ followupTemplateIds: 1, followupSteps: 1, openedNoreplyTemplateId: 1 }).lean()
          : []
        const scheduleUpdates = conversationsWithSchedules.flatMap((conversation: any) => {
          const followupTemplateIds = (conversation.followupTemplateIds || []).map((templateId: string) => templateIdMap.get(String(templateId)) || String(templateId))
          const followupSteps = (conversation.followupSteps || []).map((step: any) => ({ ...step, templateId: templateIdMap.get(String(step.templateId || "")) || String(step.templateId || "") }))
          const openedNoreplyTemplateId = templateIdMap.get(String(conversation.openedNoreplyTemplateId || "")) || String(conversation.openedNoreplyTemplateId || "")
          const changed = (conversation.followupTemplateIds || []).some((id: string, index: number) => id !== followupTemplateIds[index])
            || (conversation.followupSteps || []).some((step: any, index: number) => String(step.templateId || "") !== String(followupSteps[index]?.templateId || ""))
            || String(conversation.openedNoreplyTemplateId || "") !== openedNoreplyTemplateId
          return changed ? [{ updateOne: { filter: { _id: conversation._id, userId: creator._id }, update: { $set: { followupTemplateIds, followupSteps, openedNoreplyTemplateId } } } }] : []
        })
        if (scheduleUpdates.length) await Conversation.bulkWrite(scheduleUpdates, { session, ordered: false })
        await User.updateOne({ _id: creator._id }, { $set: { templates: [], followupTemplates: [] } }, { session })

        await TalentOffer.updateMany({ creatorUserId: creator._id, managerUserId: { $ne: managerId } }, { $set: { managerUserId: managerId, relationshipId: relationship._id } }, { session })
      })
      console.log(alreadyMigrated
        ? `Skipped ${normalizeEmail(item.creator.email)}: migration was already complete.`
        : `Migrated ${normalizeEmail(item.creator.email)}: ${item.conversationIds.length} conversations, ${item.summary.templates + item.summary.followupTemplates} templates/follow-ups, ${item.summary.offers} offers.`)
    } finally {
      await session.endSession()
    }
  }
  console.log(`Migration complete for ${report.length} Creator accounts. All normal Creator conversations were moved into the Talent inbox; legacy templates/follow-ups were moved and removed from Creator accounts; offers were reassigned.`)
}

main().catch((error) => {
  console.error(`[legacy Talent workspace migration] ${error.message}`)
  process.exitCode = 1
}).finally(async () => {
  await mongoose.disconnect()
})
