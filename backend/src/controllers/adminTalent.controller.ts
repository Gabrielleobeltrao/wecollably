import { Request, Response } from "express"
import mongoose from "mongoose"
import { User } from "../models/user.js"
import { Message } from "../models/message.js"
import { Conversation } from "../models/conversation.js"
import { TalentAdminEvent } from "../models/talentAdminEvent.js"
import { TalentManager } from "../models/talentManager.js"
import { TalentRelationship } from "../models/talentRelationship.js"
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
  }
  return labels[action] || "Talent access updated"
}

async function recordAdminEvent(input: { actorId: string; managerId: string; creatorId?: string | null; action: string; note?: string }) {
  await TalentAdminEvent.create({
    actorAdminUserId: new mongoose.Types.ObjectId(input.actorId),
    managerUserId: new mongoose.Types.ObjectId(input.managerId),
    creatorUserId: input.creatorId && validId(input.creatorId) ? new mongoose.Types.ObjectId(input.creatorId) : null,
    action: input.action,
    note: String(input.note || "").trim().slice(0, 240),
  })
}

/** GET /admin/talents — overview and account activity across linked creators only. */
export async function getAdminTalentOverview(req: Request, res: Response) {
  try {
    const requestedDays = Number(req.query.days || 30)
    const days = PERIOD_OPTIONS.has(requestedDays) ? requestedDays : 30
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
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
    const [messageRows, conversationRows] = creatorObjectIds.length ? await Promise.all([
      Message.aggregate([
        { $match: { userId: { $in: creatorObjectIds }, createdAt: { $gte: since } } },
        { $group: {
          _id: "$userId",
          sent: { $sum: { $cond: [{ $and: [{ $eq: ["$direction", "outbound"] }, { $ne: ["$status", "failed"] }] }, 1, 0] } },
          received: { $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] } },
          latestMessageAt: { $max: "$createdAt" },
        } },
      ]),
      Conversation.aggregate([
        { $match: { userId: { $in: creatorObjectIds }, deletedAt: null } },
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
      const key = idOf(row._id)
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

/** GET /admin/talents/creators?q=...&purpose=manager|creator — search existing Creator accounts. */
export async function searchAdminTalentCreators(req: Request, res: Response) {
  const q = String(req.query.q || "").trim().slice(0, 100)
  if (q.length < 2) return res.json({ ok: true, creators: [] })
  try {
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
    const [relationships, existingManagers, creators] = await Promise.all([
      TalentRelationship.find({ status: { $in: ["active", "paused"] } }).select({ creatorUserId: 1, managerUserId: 1, status: 1 }).lean(),
      TalentManager.find({}).select({ managerUserId: 1, status: 1 }).lean(),
      User.find({ role: { $in: CREATOR_WORKSPACE_ROLES }, status: { $in: ["active", "pending"] }, $or: [{ firstName: regex }, { lastName: regex }, { email: regex }, { username: regex }] })
        .select({ firstName: 1, lastName: 1, email: 1, username: 1, role: 1, status: 1 }).sort({ firstName: 1 }).limit(20).lean(),
    ])
    const managerByUserId = new Map((existingManagers as any[]).map((item) => [idOf(item.managerUserId), item.status]))
    const relationshipByCreatorId = new Map((relationships as any[]).map((item) => [idOf(item.creatorUserId), item]))
    // Keep already assigned accounts visible so Admin can tell why a demo/user
    // cannot be selected. Paused assignments remain selectable for reactivation.
    return res.json({ ok: true, creators: (creators as any[]).map((user) => ({
      ...serializeAccount(user),
      accountStatus: String(user?.status || "pending"),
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
    const managerUser = await User.findOne({ _id: managerId, role: { $in: CREATOR_WORKSPACE_ROLES }, status: "active" }).select({ _id: 1 }).lean()
    if (!managerUser) return res.status(404).json({ error: "active_creator_account_required" })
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
  try {
    const [manager, creator] = await Promise.all([
      TalentManager.findOne({ managerUserId: managerId, status: "active" }).lean(),
      User.findOne({ _id: creatorId, role: { $in: CREATOR_WORKSPACE_ROLES }, status: "active" }).select({ _id: 1 }).lean(),
    ])
    if (!manager) return res.status(404).json({ error: "active_talent_manager_required" })
    if (!creator) return res.status(404).json({ error: "active_creator_account_required" })
    const existing = await TalentRelationship.findOne({ creatorUserId: creatorId, status: { $in: ["active", "paused"] } }).lean() as any
    if (existing && idOf(existing.managerUserId) !== managerId) return res.status(409).json({ error: "creator_already_linked_to_another_manager" })
    const previous = await TalentRelationship.findOne({ managerUserId: managerId, creatorUserId: creatorId }).lean() as any
    if (previous?.status === "active") return res.status(409).json({ error: "creator_already_linked_to_manager" })
    const relationship = await TalentRelationship.findOneAndUpdate(
      { managerUserId: new mongoose.Types.ObjectId(managerId), creatorUserId: new mongoose.Types.ObjectId(creatorId) },
      { $set: { status: "active", updatedByAdminUserId: new mongoose.Types.ObjectId(actorId), endedAt: null }, $setOnInsert: { assignedByAdminUserId: new mongoose.Types.ObjectId(actorId) } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    ).lean()
    await recordAdminEvent({ actorId, managerId, creatorId, action: previous ? "creator_reactivated" : "creator_linked" })
    return res.status(previous ? 200 : 201).json({ ok: true, relationshipId: idOf((relationship as any)._id), status: (relationship as any).status })
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "creator_already_linked_to_another_manager" })
    console.error("[admin/talents] creator link failed:", error)
    return res.status(500).json({ error: "could_not_link_talent_creator" })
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
      const creator = await User.findOne({ _id: relationship.creatorUserId, role: { $in: CREATOR_WORKSPACE_ROLES }, status: "active" }).select({ _id: 1 }).lean()
      if (!creator) return res.status(409).json({ error: "active_creator_account_required" })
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
