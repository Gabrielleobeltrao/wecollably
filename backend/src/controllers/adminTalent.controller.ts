import { Request, Response } from "express"
import mongoose from "mongoose"
import { adminWindowStart, newYorkDateEnd, newYorkDateStart } from "../lib/adminDateRange.js"
import { User } from "../models/user.js"
import { Message } from "../models/message.js"
import { Conversation } from "../models/conversation.js"
import { TalentAdminEvent } from "../models/talentAdminEvent.js"
import { TalentManager } from "../models/talentManager.js"
import { TalentRelationship } from "../models/talentRelationship.js"
import { TalentInboxCategory } from "../models/talentInboxCategory.js"
import { TalentTemplate } from "../models/talentTemplate.js"
import { TalentOffer } from "../models/talentOffer.js"
import { TalentPeerConversation } from "../models/talentPeerConversation.js"
import { CREATOR_WORKSPACE_ROLES } from "../services/creatorPlanEntitlement.js"

const OBJECT_ID_RE = /^[a-f\d]{24}$/i
const PERIOD_OPTIONS = new Set([7, 30, 90, 365])

function idOf(value: unknown) { return String(value || "") }
function adminId(req: Request) { return idOf((req.user as any)?._id) }
function validId(value: unknown) { return OBJECT_ID_RE.test(String(value || "")) }
function displayName(user: any) {
  return [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim() || String(user?.email || "Creator")
}
function serializeAccount(user: any) {
  return { id: idOf(user?._id), name: displayName(user), email: String(user?.email || ""), username: String(user?.username || ""), role: String(user?.role || "Creator") }
}
function actionLabel(action: string) {
  const labels: Record<string, string> = {
    manager_enabled: "Talent manager enabled",
    manager_paused: "Talent manager paused",
    manager_reactivated: "Talent manager reactivated",
    creator_linked: "Creator linked to manager",
    creator_paused: "Creator relationship paused",
    creator_reactivated: "Creator relationship reactivated",
    creator_unlinked: "Creator unlinked from manager",
    creator_reassigned: "Creator reassigned to a new manager",
  }
  return labels[action] || "Talent access updated"
}

async function recordAdminEvent(input: { actorId: string; managerId: string; creatorId?: string | null; action: string; note?: string }, session?: mongoose.ClientSession) {
  await TalentAdminEvent.create([{
    actorAdminUserId: new mongoose.Types.ObjectId(input.actorId),
    managerUserId: new mongoose.Types.ObjectId(input.managerId),
    creatorUserId: input.creatorId && validId(input.creatorId) ? new mongoose.Types.ObjectId(input.creatorId) : null,
    action: input.action,
    note: String(input.note || "").trim().slice(0, 240),
  }], session ? { session } : undefined)
}

async function transferTalentCreatorWorkspace(creatorId: mongoose.Types.ObjectId, newManagerId: mongoose.Types.ObjectId, newRelationshipId: mongoose.Types.ObjectId, session: mongoose.ClientSession) {
  const creatorKey = idOf(creatorId)
  const newManagerKey = idOf(newManagerId)
  const historicalRelationships: any[] = await TalentRelationship.find({ creatorUserId: creatorId, managerUserId: { $ne: newManagerId } }).select({ _id: 1, managerUserId: 1 }).session(session).lean()
  const historicalManagerIds = [...new Set(historicalRelationships.map((row) => idOf(row.managerUserId)).filter(validId))]
    .map((id) => new mongoose.Types.ObjectId(id))

  const privateConversations: any[] = await Conversation.find({ userId: creatorId, talentManagerPrivate: true, talentManagerUserId: { $ne: newManagerId } })
    .select({ _id: 1, talentManagerUserId: 1, talentCategoryId: 1 }).session(session).lean()
  const conversationIds = privateConversations.map((row) => row._id)
  const oldCategoryIds = [...new Set(privateConversations.map((row) => idOf(row.talentCategoryId)).filter(validId))]
  const oldCategories: any[] = oldCategoryIds.length
    ? await TalentInboxCategory.find({ _id: { $in: oldCategoryIds } }).session(session).lean()
    : []
  const newCategoryByName = new Map<string, any>()
  if (oldCategories.length) {
    const existingCategories: any[] = await TalentInboxCategory.find({ managerUserId: newManagerId, creatorUserId: creatorId }).session(session).lean()
    for (const category of existingCategories) newCategoryByName.set(String(category.normalizedName), category)
    for (const category of oldCategories) {
      const normalizedName = String(category.normalizedName || category.name || "").trim().toLowerCase()
      if (!normalizedName || newCategoryByName.has(normalizedName)) continue
      const [created] = await TalentInboxCategory.create([{
        managerUserId: newManagerId, creatorUserId: creatorId, name: category.name, normalizedName,
        color: category.color || "#5e51a8", icon: category.icon || "tag",
      }], { session })
      newCategoryByName.set(normalizedName, created)
    }
    for (const category of oldCategories) {
      const target = newCategoryByName.get(String(category.normalizedName || category.name || "").trim().toLowerCase())
      if (target) await Conversation.updateMany({ _id: { $in: conversationIds }, talentCategoryId: category._id }, { $set: { talentCategoryId: target._id } }, { session })
    }
  }
  if (conversationIds.length) {
    await Conversation.updateMany({ _id: { $in: conversationIds }, userId: creatorId, talentManagerPrivate: true }, { $set: { talentManagerUserId: newManagerId } }, { session })
  }

  const offerTransfer = await TalentOffer.updateMany({ creatorUserId: creatorId, managerUserId: { $ne: newManagerId } }, { $set: { managerUserId: newManagerId, relationshipId: newRelationshipId } }, { session })

  if (historicalManagerIds.length) {
    const templates: any[] = await TalentTemplate.find({
      managerUserId: { $in: historicalManagerIds },
      $or: [{ availableToAll: true }, { creatorUserIds: creatorId }],
    }).session(session).lean()
    for (const template of templates) {
      const wasDefault = (template.defaultCreatorUserIds || []).some((id: any) => idOf(id) === creatorKey)
      const alreadyTransferred = await TalentTemplate.findOne({
        managerUserId: newManagerId, type: template.type, name: template.name, subject: template.subject || "", body: template.body,
        availableToAll: false, creatorUserIds: creatorId,
      }).session(session).select({ _id: 1, defaultCreatorUserIds: 1 }).lean() as any
      if (alreadyTransferred) {
        if (wasDefault && !(alreadyTransferred.defaultCreatorUserIds || []).some((id: any) => idOf(id) === creatorKey)) {
          await TalentTemplate.updateOne({ _id: alreadyTransferred._id }, { $addToSet: { defaultCreatorUserIds: creatorId } }, { session })
        }
      } else {
        await TalentTemplate.create([{
          managerUserId: newManagerId, name: template.name, type: template.type, signatureKey: template.signatureKey || "",
          subject: template.subject || "", body: template.body, availableToAll: false,
          creatorUserIds: [creatorId], defaultCreatorUserIds: wasDefault ? [creatorId] : [],
        }], { session })
      }
      if (template.availableToAll === false) {
        const remainingCreatorIds = (template.creatorUserIds || []).filter((id: any) => idOf(id) !== creatorKey)
        if (remainingCreatorIds.length) {
          await TalentTemplate.updateOne({ _id: template._id }, { $set: { creatorUserIds: remainingCreatorIds }, $pull: { defaultCreatorUserIds: creatorId } }, { session })
        } else {
          await TalentTemplate.deleteOne({ _id: template._id }, { session })
        }
      } else if (wasDefault || (template.creatorUserIds || []).some((id: any) => idOf(id) === creatorKey)) {
        await TalentTemplate.updateOne({ _id: template._id }, { $pull: { creatorUserIds: creatorId, defaultCreatorUserIds: creatorId } }, { session })
      }
    }
  }

  const oldPeerChats: any[] = await TalentPeerConversation.find({ creatorUserId: creatorId, managerUserId: { $ne: newManagerId } }).session(session).lean()
  const newPeerChat: any = await TalentPeerConversation.findOne({ relationshipId: newRelationshipId }).session(session)
  if (oldPeerChats.length) {
    const priorMessages = oldPeerChats.flatMap((chat) => chat.messages || [])
    if (newPeerChat) {
      const allMessages = [...(newPeerChat.messages || []), ...priorMessages]
      const byId = new Map(allMessages.map((message: any) => [idOf(message._id), message]))
      newPeerChat.messages = [...byId.values()].sort((left: any, right: any) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()) as any
      newPeerChat.managerUnreadCount = Number(newPeerChat.managerUnreadCount || 0) + oldPeerChats.reduce((sum, chat) => sum + Number(chat.managerUnreadCount || 0), 0)
      newPeerChat.creatorUnreadCount = Number(newPeerChat.creatorUnreadCount || 0) + oldPeerChats.reduce((sum, chat) => sum + Number(chat.creatorUnreadCount || 0), 0)
      const latestMessageAt = (newPeerChat.messages || []).map((message: any) => message.createdAt).filter(Boolean).sort((a: Date, b: Date) => new Date(b).getTime() - new Date(a).getTime())[0]
      newPeerChat.lastMessageAt = latestMessageAt || newPeerChat.lastMessageAt
      newPeerChat.managerUserId = newManagerId
      await newPeerChat.save({ session })
      await TalentPeerConversation.deleteMany({ _id: { $in: oldPeerChats.map((chat) => chat._id) } }, { session })
    } else {
      const primary = oldPeerChats.sort((left, right) => new Date(right.lastMessageAt).getTime() - new Date(left.lastMessageAt).getTime())[0]
      const messages = oldPeerChats.flatMap((chat) => chat.messages || []).sort((left: any, right: any) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime())
      await TalentPeerConversation.updateOne({ _id: primary._id }, { $set: {
        relationshipId: newRelationshipId, managerUserId: newManagerId, messages,
        managerUnreadCount: oldPeerChats.reduce((sum, chat) => sum + Number(chat.managerUnreadCount || 0), 0),
        creatorUnreadCount: oldPeerChats.reduce((sum, chat) => sum + Number(chat.creatorUnreadCount || 0), 0),
        lastMessageAt: messages[messages.length - 1]?.createdAt || primary.lastMessageAt,
      } }, { session })
      const extraIds = oldPeerChats.filter((chat) => idOf(chat._id) !== idOf(primary._id)).map((chat) => chat._id)
      if (extraIds.length) await TalentPeerConversation.deleteMany({ _id: { $in: extraIds } }, { session })
    }
  }
  return { conversations: conversationIds.length, offers: offerTransfer.modifiedCount, templatesCopied: historicalManagerIds.length ? await TalentTemplate.countDocuments({ managerUserId: newManagerId, creatorUserIds: creatorId, availableToAll: false }).session(session) : 0 }
}

/** GET /admin/talents — overview and account activity across linked creators only. */
export async function getAdminTalentOverview(req: Request, res: Response) {
  try {
    const requestedWindow = String(req.query.window || "")
    const requestedDays = Number(req.query.days || 30)
    const days = PERIOD_OPTIONS.has(requestedDays) ? requestedDays : 30
    const since = adminWindowStart(requestedWindow) || new Date(Date.now() - days * 24 * 60 * 60 * 1000)
    const [managerDocs, relationshipDocs, recentEvents] = await Promise.all([
      TalentManager.find({}).sort({ updatedAt: -1 }).lean(),
      TalentRelationship.find({ status: { $in: ["active", "paused"] } }).sort({ createdAt: -1 }).lean(),
      TalentAdminEvent.find({}).sort({ createdAt: -1 }).limit(60).lean(),
    ])
    const accountIds = [...new Set([
      ...managerDocs.map((row: any) => idOf(row.managerUserId)),
      ...relationshipDocs.map((row: any) => idOf(row.creatorUserId)),
    ])].filter(validId)
    const objectIds = accountIds.map((id) => new mongoose.Types.ObjectId(id))
    const users = objectIds.length
      ? await User.find({ _id: { $in: objectIds } }).select({ firstName: 1, lastName: 1, email: 1, username: 1, role: 1, status: 1 }).lean()
      : []
    const userById = new Map(users.map((user: any) => [idOf(user._id), user]))
    const creatorIds = [...new Set(relationshipDocs.map((row: any) => idOf(row.creatorUserId)))].filter(validId)
    const creatorObjectIds = creatorIds.map((id) => new mongoose.Types.ObjectId(id))
    const relationshipManagerIds = [...new Set(relationshipDocs.map((row: any) => idOf(row.managerUserId)))].filter(validId).map((id) => new mongoose.Types.ObjectId(id))
    const [messageRows, conversationRows] = creatorObjectIds.length ? await Promise.all([
      Message.aggregate([
        { $match: { userId: { $in: creatorObjectIds }, createdAt: { $gte: since } } },
        { $lookup: { from: "conversations", localField: "conversationId", foreignField: "_id", as: "conversation" } },
        { $unwind: "$conversation" },
        { $match: { "conversation.talentManagerPrivate": true, "conversation.talentManagerUserId": { $in: relationshipManagerIds }, "conversation.deletedAt": null } },
        { $group: {
          _id: { userId: "$userId", managerUserId: "$conversation.talentManagerUserId" },
          sent: { $sum: { $cond: [{ $and: [{ $eq: ["$direction", "outbound"] }, { $ne: ["$status", "failed"] }] }, 1, 0] } },
          received: { $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] } },
          latestMessageAt: { $max: "$createdAt" },
        } },
      ]),
      Conversation.aggregate([
        { $match: { userId: { $in: creatorObjectIds }, deletedAt: null, talentManagerPrivate: true, talentManagerUserId: { $in: relationshipManagerIds } } },
        { $group: {
          _id: "$userId",
          conversations: { $sum: 1 },
          unreadConversations: { $sum: { $cond: [{ $gt: ["$unreadCount", 0] }, 1, 0] } },
          latestConversationAt: { $max: "$lastMessageAt" },
        } },
      ]),
    ]) : [[], []]
    const metricsByCreator = new Map<string, { sent: number; received: number; conversations: number; unreadConversations: number; latestActivityAt: Date | null }>()
    for (const creatorId of creatorIds) metricsByCreator.set(creatorId, { sent: 0, received: 0, conversations: 0, unreadConversations: 0, latestActivityAt: null })
    for (const row of messageRows as any[]) {
      const key = idOf(row._id.userId)
      const metrics = metricsByCreator.get(key)
      if (!metrics) continue
      metrics.sent = Number(row.sent || 0)
      metrics.received = Number(row.received || 0)
      metrics.latestActivityAt = row.latestMessageAt || null
    }
    for (const row of conversationRows as any[]) {
      const key = idOf(row._id)
      const metrics = metricsByCreator.get(key)
      if (!metrics) continue
      metrics.conversations = Number(row.conversations || 0)
      metrics.unreadConversations = Number(row.unreadConversations || 0)
      if (row.latestConversationAt && (!metrics.latestActivityAt || new Date(row.latestConversationAt).getTime() > new Date(metrics.latestActivityAt).getTime())) {
        metrics.latestActivityAt = row.latestConversationAt
      }
    }
    const relationshipsByManager = new Map<string, any[]>()
    for (const relation of relationshipDocs as any[]) {
      const managerId = idOf(relation.managerUserId)
      relationshipsByManager.set(managerId, [...(relationshipsByManager.get(managerId) || []), relation])
    }
    const managers = (managerDocs as any[]).flatMap((manager) => {
      const managerId = idOf(manager.managerUserId)
      const managerUser = userById.get(managerId)
      if (!managerUser) return []
      const creators = (relationshipsByManager.get(managerId) || []).flatMap((relationship) => {
        const creatorId = idOf(relationship.creatorUserId)
        const creatorUser = userById.get(creatorId)
        if (!creatorUser) return []
        const metrics = metricsByCreator.get(creatorId) || { sent: 0, received: 0, conversations: 0, unreadConversations: 0, latestActivityAt: null }
        return [{
          relationshipId: idOf(relationship._id),
          status: relationship.status,
          linkedAt: relationship.createdAt,
          creator: serializeAccount(creatorUser),
          activity: metrics,
        }]
      })
      const activeCreatorCount = manager.status === "active" ? creators.filter((creator) => creator.status === "active").length : 0
      const aggregate = creators.reduce((total, creator) => ({
        sent: total.sent + creator.activity.sent,
        received: total.received + creator.activity.received,
        conversations: total.conversations + creator.activity.conversations,
        unreadConversations: total.unreadConversations + creator.activity.unreadConversations,
      }), { sent: 0, received: 0, conversations: 0, unreadConversations: 0 })
      const latestActivityAt = creators.map((creator) => creator.activity.latestActivityAt).filter(Boolean)
        .sort((a: any, b: any) => new Date(b).getTime() - new Date(a).getTime())[0] || null
      return [{
        id: managerId,
        status: manager.status,
        enabledAt: manager.createdAt,
        updatedAt: manager.updatedAt,
        manager: serializeAccount(managerUser),
        metrics: { linkedCreators: creators.length, activeCreators: activeCreatorCount, ...aggregate, latestActivityAt },
        creators,
      }]
    }).sort((a, b) => a.manager.name.localeCompare(b.manager.name))
    const totals = managers.reduce((total, manager) => ({
      managers: total.managers + 1,
      activeManagers: total.activeManagers + (manager.status === "active" ? 1 : 0),
      linkedCreators: total.linkedCreators + manager.metrics.linkedCreators,
      activeCreators: total.activeCreators + manager.metrics.activeCreators,
      sent: total.sent + manager.metrics.sent,
      received: total.received + manager.metrics.received,
      unreadConversations: total.unreadConversations + manager.metrics.unreadConversations,
    }), { managers: 0, activeManagers: 0, linkedCreators: 0, activeCreators: 0, sent: 0, received: 0, unreadConversations: 0 })
    const eventIds = [...new Set((recentEvents as any[]).flatMap((event) => [idOf(event.managerUserId), ...(event.creatorUserId ? [idOf(event.creatorUserId)] : []), idOf(event.actorAdminUserId)]))].filter(validId)
    const eventUsers = eventIds.length
      ? await User.find({ _id: { $in: eventIds.map((id) => new mongoose.Types.ObjectId(id)) } }).select({ firstName: 1, lastName: 1, email: 1 }).lean()
      : []
    const eventUserById = new Map(eventUsers.map((user: any) => [idOf(user._id), user]))
    return res.json({
      ok: true,
      periodDays: days,
      totals,
      managers,
      events: (recentEvents as any[]).map((event) => ({
        id: idOf(event._id), action: event.action, label: actionLabel(event.action), note: event.note || "", createdAt: event.createdAt,
        actor: serializeAccount(eventUserById.get(idOf(event.actorAdminUserId)) || { _id: event.actorAdminUserId, email: "Admin" }),
        manager: serializeAccount(eventUserById.get(idOf(event.managerUserId)) || { _id: event.managerUserId, email: "Unavailable account" }),
        creator: event.creatorUserId ? serializeAccount(eventUserById.get(idOf(event.creatorUserId)) || { _id: event.creatorUserId, email: "Unavailable account" }) : null,
      })),
    })
  } catch (error) {
    console.error("[admin/talents] overview failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_overview" })
  }
}

/** GET /admin/talents/financial-summary — compact counts and offer finance for Admin Overview. */
export async function getAdminTalentFinancialSummary(req: Request, res: Response) {
  try {
    const feeWindow = String(req.query.window || "all")
    const validFeeWindows = new Set(["24h", "today", "7d", "30d", "90d", "all"])
    const fromStr = String(req.query.from || "").trim()
    const toStr = String(req.query.to || "").trim()
    const customStart = fromStr && toStr ? newYorkDateStart(fromStr) : null
    const customEnd = fromStr && toStr ? newYorkDateEnd(toStr) : null
    const isCustom = Boolean(customStart && customEnd && customEnd >= customStart)
    const normalizedFeeWindow = isCustom ? "custom" : validFeeWindows.has(feeWindow) ? feeWindow : "all"
    const feeWindowStart = isCustom ? customStart : adminWindowStart(normalizedFeeWindow)
    const feeWindowEnd = isCustom ? customEnd! : new Date()
    const yearStart = new Date(new Date().getFullYear(), 0, 1)
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
    const [managerCount, activeManagerCount, activeCreatorIds, talentConversationIds] = await Promise.all([
      TalentManager.countDocuments({}),
      TalentManager.countDocuments({ status: "active" }),
      TalentRelationship.distinct("creatorUserId", { status: "active" }),
      Conversation.distinct("_id", { talentManagerPrivate: true, deletedAt: null }),
    ])
    const [financeRows, pendingOfferRows, platformFeeRows, yearRows, emailRows, campaignStatusRows, prStatusRows, prDeliveryRows] = await Promise.all([
      TalentOffer.aggregate([
        { $match: { kind: "paid", status: "approved" } },
        { $group: {
          _id: { currency: "$currency", payoutStatus: "$payoutStatus" },
          offers: { $sum: 1 },
          grossAmount: { $sum: { $ifNull: ["$grossAmount", 0] } },
          creatorAmount: { $sum: { $ifNull: ["$creatorNetAmount", 0] } },
          feeAmount: { $sum: { $ifNull: ["$managerCommissionAmount", 0] } },
        } },
      ]),
      TalentOffer.aggregate([
        { $match: { kind: "paid", status: "pending" } },
        { $group: { _id: "$currency", grossAmount: { $sum: { $ifNull: ["$grossAmount", 0] } } } },
      ]),
      TalentOffer.aggregate([
        { $match: { kind: "paid", status: "approved" } },
        { $group: { _id: "$currency",
          received: { $sum: { $cond: [{ $and: [
            { $eq: ["$payoutStatus", "paid"] },
            ...(feeWindowStart ? [{ $gte: ["$paidAt", feeWindowStart] }, { $lte: ["$paidAt", feeWindowEnd] }] : []),
          ] }, { $ifNull: ["$managerCommissionAmount", 0] }, 0] } },
          pending: { $sum: { $cond: [{ $and: [
            { $ne: ["$payoutStatus", "paid"] },
            ...(feeWindowStart ? [{ $gte: ["$updatedAt", feeWindowStart] }, { $lte: ["$updatedAt", feeWindowEnd] }] : []),
          ] }, { $ifNull: ["$managerCommissionAmount", 0] }, 0] } },
        } },
      ]),
      TalentOffer.aggregate([
        { $match: { kind: "paid", status: "approved", payoutStatus: "paid", paidAt: { $gte: yearStart } } },
        { $group: { _id: "$currency", feeAmount: { $sum: { $ifNull: ["$managerCommissionAmount", 0] } } } },
      ]),
      Message.aggregate([
        { $match: { $or: [
          { direction: "outbound", sentByTalentManagerUserId: { $ne: null } },
          ...(talentConversationIds.length ? [{ direction: "inbound", conversationId: { $in: talentConversationIds } }] : []),
        ] } },
        { $group: {
          _id: null,
          sentAllTime: { $sum: { $cond: [{ $and: [{ $eq: ["$direction", "outbound"] }, { $ne: ["$sentByTalentManagerUserId", null] }, { $ne: ["$status", "failed"] }] }, 1, 0] } },
          sentLast30Days: { $sum: { $cond: [{ $and: [{ $eq: ["$direction", "outbound"] }, { $ne: ["$sentByTalentManagerUserId", null] }, { $ne: ["$status", "failed"] }, { $gte: ["$createdAt", thirtyDaysAgo] }] }, 1, 0] } },
          repliesAllTime: { $sum: { $cond: [{ $and: [{ $eq: ["$direction", "inbound"] }, { $in: ["$conversationId", talentConversationIds] }] }, 1, 0] } },
          repliesLast30Days: { $sum: { $cond: [{ $and: [{ $eq: ["$direction", "inbound"] }, { $in: ["$conversationId", talentConversationIds] }, { $gte: ["$createdAt", thirtyDaysAgo] }] }, 1, 0] } },
        } },
      ]),
      TalentOffer.aggregate([
        { $match: { kind: "paid" } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      TalentOffer.aggregate([
        { $match: { kind: "pr" } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      TalentOffer.aggregate([
        { $match: { kind: "pr", status: "approved" } },
        { $group: {
          _id: { $cond: [{ $ne: [{ $ifNull: ["$shippedAt", null] }, null] }, "shipped", "awaitingShipment"] },
          count: { $sum: 1 },
        } },
      ]),
    ])
    const finance = {
      pendingOfferGross: {} as Record<string, number>,
      creatorPending: {} as Record<string, number>,
      creatorReceived: {} as Record<string, number>,
      feePending: {} as Record<string, number>,
      feeReceived: {} as Record<string, number>,
      approvedOffers: 0,
    }
    const platformFees = { received: {} as Record<string, number>, pending: {} as Record<string, number> }
    for (const row of platformFeeRows as any[]) {
      const currency = String(row._id || "USD").toUpperCase()
      platformFees.received[currency] = Number(row.received || 0)
      platformFees.pending[currency] = Number(row.pending || 0)
    }
    for (const row of pendingOfferRows as any[]) {
      finance.pendingOfferGross[String(row._id || "USD").toUpperCase()] = Number(row.grossAmount || 0)
    }
    for (const row of financeRows as any[]) {
      const currency = String(row._id.currency || "USD").toUpperCase()
      const isPaid = row._id.payoutStatus === "paid"
      finance.approvedOffers += Number(row.offers || 0)
      finance[isPaid ? "creatorReceived" : "creatorPending"][currency] = Number(row.creatorAmount || 0)
      finance[isPaid ? "feeReceived" : "feePending"][currency] = Number(row.feeAmount || 0)
    }
    const feeReceivedYearToDate: Record<string, number> = {}
    for (const row of yearRows as any[]) {
      feeReceivedYearToDate[String(row._id || "USD").toUpperCase()] = Number(row.feeAmount || 0)
    }
    const campaigns = { pending: 0, approved: 0, declined: 0, expired: 0, cancelled: 0, total: 0 }
    for (const row of campaignStatusRows as any[]) {
      const key = String(row._id || "") as keyof typeof campaigns
      if (key in campaigns) campaigns[key] = Number(row.count || 0)
      campaigns.total += Number(row.count || 0)
    }
    const prs = { pending: 0, approved: 0, declined: 0, expired: 0, cancelled: 0, total: 0, awaitingShipment: 0, shipped: 0 }
    for (const row of prStatusRows as any[]) {
      const key = String(row._id || "") as keyof typeof prs
      if (["pending", "approved", "declined", "expired", "cancelled"].includes(key)) prs[key] = Number(row.count || 0)
      prs.total += Number(row.count || 0)
    }
    for (const row of prDeliveryRows as any[]) {
      const key = String(row._id || "") as "awaitingShipment" | "shipped"
      if (key === "awaitingShipment" || key === "shipped") prs[key] = Number(row.count || 0)
    }
    const emailActivity = (emailRows as any[])[0] || {}
    return res.json({
      ok: true,
      managers: Number(managerCount || 0),
      activeManagers: Number(activeManagerCount || 0),
      talentUsers: activeCreatorIds.length,
      emailActivity: {
        sentAllTime: Number(emailActivity.sentAllTime || 0),
        sentLast30Days: Number(emailActivity.sentLast30Days || 0),
        repliesAllTime: Number(emailActivity.repliesAllTime || 0),
        repliesLast30Days: Number(emailActivity.repliesLast30Days || 0),
      },
      campaigns,
      prs,
      finance,
      platformFees: { window: normalizedFeeWindow, ...platformFees },
      feeReceivedYearToDate,
    })
  } catch (error) {
    console.error("[admin/talents] financial summary failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_financial_summary" })
  }
}

/** GET /admin/talents/creators?q=...&purpose=manager|creator — search existing Creator accounts. */
export async function searchAdminTalentCreators(req: Request, res: Response) {
  const q = String(req.query.q || "").trim().slice(0, 100)
  if (q.length < 2) return res.json({ ok: true, creators: [] })
  try {
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
    const [relationships, existingManagers, creators] = await Promise.all([
      TalentRelationship.find({ status: { $in: ["active", "paused"] } }).select({ creatorUserId: 1, managerUserId: 1, status: 1 }).lean(),
      TalentManager.find({}).select({ managerUserId: 1, status: 1 }).lean(),
      User.find({ role: { $in: CREATOR_WORKSPACE_ROLES }, $or: [{ firstName: regex }, { lastName: regex }, { email: regex }, { username: regex }] })
        .select({ firstName: 1, lastName: 1, email: 1, username: 1, role: 1, status: 1 }).sort({ firstName: 1 }).limit(20).lean(),
    ])
    const managerByUserId = new Map((existingManagers as any[]).map((item) => [idOf(item.managerUserId), item.status]))
    const relationshipByCreatorId = new Map((relationships as any[]).map((item) => [idOf(item.creatorUserId), item]))
    // Keep already assigned accounts visible so Admin can tell why a demo/user
    // cannot be selected. Paused assignments remain selectable for reactivation.
    return res.json({ ok: true, creators: (creators as any[]).map((user) => ({
      ...serializeAccount(user),
      talentManagerStatus: managerByUserId.get(idOf(user._id)) || null,
      talentRelationship: relationshipByCreatorId.has(idOf(user._id))
        ? {
            status: relationshipByCreatorId.get(idOf(user._id)).status,
            managerUserId: idOf(relationshipByCreatorId.get(idOf(user._id)).managerUserId),
          }
        : null,
    })) })
  } catch (error) {
    console.error("[admin/talents] creator search failed:", error)
    return res.status(500).json({ error: "could_not_search_talent_creators" })
  }
}

/** POST /admin/talents/managers — designate an existing Creator account. */
export async function enableAdminTalentManager(req: Request, res: Response) {
  const managerId = String(req.body?.managerUserId || "")
  const actorId = adminId(req)
  if (!validId(managerId)) return res.status(400).json({ error: "invalid_manager_id" })
  try {
    const managerUser = await User.findOne({ _id: managerId, role: { $in: CREATOR_WORKSPACE_ROLES } }).select({ _id: 1 }).lean()
    if (!managerUser) return res.status(404).json({ error: "creator_account_required" })
    const current = await TalentManager.findOne({ managerUserId: managerId }).lean() as any
    if (current?.status === "active") return res.status(409).json({ error: "talent_manager_already_enabled" })
    const manager = await TalentManager.findOneAndUpdate(
      { managerUserId: new mongoose.Types.ObjectId(managerId) },
      { $set: { status: "active", updatedByAdminUserId: new mongoose.Types.ObjectId(actorId) }, $setOnInsert: { createdByAdminUserId: new mongoose.Types.ObjectId(actorId) } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    ).lean()
    await recordAdminEvent({ actorId, managerId, action: current ? "manager_reactivated" : "manager_enabled" })
    return res.status(current ? 200 : 201).json({ ok: true, managerId: idOf((manager as any).managerUserId), status: (manager as any).status })
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "talent_manager_already_enabled" })
    console.error("[admin/talents] manager enable failed:", error)
    return res.status(500).json({ error: "could_not_enable_talent_manager" })
  }
}

/** PATCH /admin/talents/managers/:managerId — pause or reactivate the manager. */
export async function updateAdminTalentManager(req: Request, res: Response) {
  const managerId = String(req.params.managerId || "")
  const status = String(req.body?.status || "")
  const actorId = adminId(req)
  if (!validId(managerId)) return res.status(400).json({ error: "invalid_manager_id" })
  if (!(["active", "paused"] as string[]).includes(status)) return res.status(400).json({ error: "invalid_manager_status" })
  try {
    const updated = await TalentManager.findOneAndUpdate(
      { managerUserId: new mongoose.Types.ObjectId(managerId) },
      { $set: { status, updatedByAdminUserId: new mongoose.Types.ObjectId(actorId) } },
      { new: true, runValidators: true },
    ).lean()
    if (!updated) return res.status(404).json({ error: "talent_manager_not_found" })
    await recordAdminEvent({ actorId, managerId, action: status === "paused" ? "manager_paused" : "manager_reactivated" })
    return res.json({ ok: true, status: updated.status })
  } catch (error) {
    console.error("[admin/talents] manager update failed:", error)
    return res.status(500).json({ error: "could_not_update_talent_manager" })
  }
}

/** POST /admin/talents/managers/:managerId/creators — attach an existing account. */
export async function linkAdminTalentCreator(req: Request, res: Response) {
  const managerId = String(req.params.managerId || "")
  const creatorId = String(req.body?.creatorUserId || "")
  const actorId = adminId(req)
  if (!validId(managerId)) return res.status(400).json({ error: "invalid_manager_id" })
  if (!validId(creatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  if (managerId === creatorId) return res.status(400).json({ error: "manager_cannot_manage_self" })
  const session = await mongoose.startSession()
  try {
    let response: any = null
    await session.withTransaction(async () => {
      const [manager, creator] = await Promise.all([
        TalentManager.findOne({ managerUserId: managerId, status: "active" }).session(session).lean(),
        User.findOne({ _id: creatorId, role: { $in: CREATOR_WORKSPACE_ROLES } }).select({ _id: 1 }).session(session).lean(),
      ])
      if (!manager) throw Object.assign(new Error("active_talent_manager_required"), { statusCode: 404 })
      if (!creator) throw Object.assign(new Error("creator_account_required"), { statusCode: 404 })
      const creatorObjectId = new mongoose.Types.ObjectId(creatorId)
      const managerObjectId = new mongoose.Types.ObjectId(managerId)
      const current = await TalentRelationship.findOne({ creatorUserId: creatorObjectId, status: { $in: ["active", "paused"] } }).session(session).lean() as any
      const previousForTarget = await TalentRelationship.findOne({ managerUserId: managerObjectId, creatorUserId: creatorObjectId }).session(session).lean() as any
      const wasActiveForTarget = previousForTarget?.status === "active"
      if (wasActiveForTarget && current && idOf(current._id) === idOf(previousForTarget._id)) {
        throw Object.assign(new Error("creator_already_linked_to_manager"), { statusCode: 409 })
      }

      const isReassignment = Boolean(current && idOf(current.managerUserId) !== managerId)
      if (isReassignment) {
        await TalentRelationship.updateOne({ _id: current._id, status: { $in: ["active", "paused"] } }, {
          $set: { status: "ended", endedAt: new Date(), updatedByAdminUserId: new mongoose.Types.ObjectId(actorId) },
        }, { session })
      }
      const relationship: any = await TalentRelationship.findOneAndUpdate(
        { managerUserId: managerObjectId, creatorUserId: creatorObjectId },
        { $set: { status: "active", updatedByAdminUserId: new mongoose.Types.ObjectId(actorId), endedAt: null }, $setOnInsert: { assignedByAdminUserId: new mongoose.Types.ObjectId(actorId) } },
        { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true, session },
      ).lean()
      const transferred = await transferTalentCreatorWorkspace(creatorObjectId, managerObjectId, relationship._id, session)
      const action = isReassignment ? "creator_reassigned" : previousForTarget ? "creator_reactivated" : "creator_linked"
      await recordAdminEvent({ actorId, managerId, creatorId, action, note: isReassignment ? `Previous manager: ${idOf(current.managerUserId)}` : "" }, session)
      response = { relationshipId: idOf(relationship._id), status: relationship.status, reassigned: isReassignment, transferred }
    })
    return res.status(response?.reassigned || response?.status === "active" ? 200 : 201).json({ ok: true, ...response })
  } catch (error: any) {
    if (error?.statusCode) return res.status(error.statusCode).json({ error: error.message })
    if (error?.code === 11000) return res.status(409).json({ error: "creator_already_linked_to_another_manager" })
    console.error("[admin/talents] creator link failed:", error)
    return res.status(500).json({ error: "could_not_link_talent_creator" })
  } finally {
    await session.endSession()
  }
}

/** PATCH /admin/talents/relationships/:relationshipId — pause, resume or end a link. */
export async function updateAdminTalentRelationship(req: Request, res: Response) {
  const relationshipId = String(req.params.relationshipId || "")
  const status = String(req.body?.status || "")
  const actorId = adminId(req)
  if (!validId(relationshipId)) return res.status(400).json({ error: "invalid_relationship_id" })
  if (!(["active", "paused", "ended"] as string[]).includes(status)) return res.status(400).json({ error: "invalid_relationship_status" })
  try {
    const relationship: any = await TalentRelationship.findById(relationshipId).lean()
    if (!relationship) return res.status(404).json({ error: "talent_relationship_not_found" })
    if (status === "active") {
      const manager = await TalentManager.findOne({ managerUserId: relationship.managerUserId, status: "active" }).lean()
      if (!manager) return res.status(409).json({ error: "active_talent_manager_required" })
      const creator = await User.findOne({ _id: relationship.creatorUserId, role: { $in: CREATOR_WORKSPACE_ROLES } }).select({ _id: 1 }).lean()
      if (!creator) return res.status(409).json({ error: "creator_account_required" })
      const otherActive = await TalentRelationship.findOne({ creatorUserId: relationship.creatorUserId, status: { $in: ["active", "paused"] }, _id: { $ne: relationship._id } }).lean()
      if (otherActive) return res.status(409).json({ error: "creator_already_linked_to_another_manager" })
    }
    await TalentRelationship.updateOne({ _id: relationship._id }, {
      $set: { status, updatedByAdminUserId: new mongoose.Types.ObjectId(actorId), endedAt: status === "ended" ? new Date() : null },
    }, { runValidators: true })
    const action = status === "ended" ? "creator_unlinked" : status === "paused" ? "creator_paused" : "creator_reactivated"
    await recordAdminEvent({ actorId, managerId: idOf(relationship.managerUserId), creatorId: idOf(relationship.creatorUserId), action })
    return res.json({ ok: true, status })
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "creator_already_linked_to_another_manager" })
    console.error("[admin/talents] relationship update failed:", error)
    return res.status(500).json({ error: "could_not_update_talent_relationship" })
  }
}
