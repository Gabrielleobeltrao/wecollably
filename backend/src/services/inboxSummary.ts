import mongoose from "mongoose"
import { Conversation } from "../models/conversation.js"
import { Campaign } from "../models/campaign.js"
import { InboxSummaryCache } from "../models/inboxSummary.js"

export type InboxSummaryScope = "active" | "archived" | "trash"
export type InboxSummary = {
  total: number
  received: number
  sent: number
  followups: number
  campaign: number
  unread: number
  thisWeek: number
}

const CACHE_FRESH_MS = 30_000
const inFlight = new Set<string>()

export async function invalidateInboxSummary(userId: string): Promise<void> {
  if (!mongoose.isValidObjectId(userId)) return
  await InboxSummaryCache.updateMany(
    { userId: new mongoose.Types.ObjectId(userId) },
    { $set: { computedAt: new Date(0) } },
  ).catch(error => console.error("[inbox-summary] invalidate failed:", error))
}

async function computeSummary(userId: string, scope: InboxSummaryScope): Promise<InboxSummary> {
  const userObjectId = new mongoose.Types.ObjectId(userId)
  const match: any = { userId: userObjectId }
  if (scope === "trash") match.deletedAt = { $ne: null }
  else {
    match.deletedAt = null
    match.status = scope === "archived" ? "archived" : { $ne: "archived" }
  }

  const statusOrder: Record<string, number> = { active: 0, paused: 1, draft: 2, completed: 3, archived: 4 }
  const campaignDocs = await Campaign.find({ userId: userObjectId })
    .select({ status: 1, queue: 1 })
    .lean()
  campaignDocs.sort((a, b) => (statusOrder[a.status] ?? 99) - (statusOrder[b.status] ?? 99))
  const topCampaign = campaignDocs[0] as any
  const campaignIds = (topCampaign?.queue || []).map((item: any) => item.conversationId).filter(Boolean)
  const campaignTargets = (topCampaign?.queue || []).flatMap((item: any) =>
    (item.emails || []).map((email: string) => ({ brandId: item.brandId, brandEmail: email.toLowerCase() })),
  )
  const campaignQuery = topCampaign
    ? { $or: [
        ...(campaignIds.length ? [{ _id: { $in: campaignIds } }] : []),
        ...campaignTargets.map((target: any) => ({ brandId: target.brandId, brandEmail: target.brandEmail })),
      ] }
    : null

  const [aggregate] = await Conversation.aggregate([
    { $match: match },
    {
      $lookup: {
        from: "messages",
        let: { conversationId: "$_id" },
        pipeline: [
          { $match: { $expr: { $eq: ["$conversationId", "$$conversationId"] } } },
          { $sort: { createdAt: -1 } },
          { $limit: 1 },
          { $project: { direction: 1 } },
        ],
        as: "latestMessage",
      },
    },
    { $addFields: { lastDirection: { $arrayElemAt: ["$latestMessage.direction", 0] } } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        received: { $sum: { $cond: [{ $eq: ["$lastDirection", "inbound"] }, 1, 0] } },
        sent: { $sum: { $cond: [{ $eq: ["$lastDirection", "outbound"] }, 1, 0] } },
        followups: { $sum: { $cond: [{ $gt: [{ $ifNull: ["$followupIndex", 0] }, 0] }, 1, 0] } },
        unread: { $sum: { $ifNull: ["$unreadCount", 0] } },
        thisWeek: { $sum: { $cond: [{ $gte: ["$lastMessageAt", new Date(Date.now() - 7 * 86_400_000)] }, 1, 0] } },
      },
    },
  ])

  const campaignCount = campaignQuery
    ? await Conversation.countDocuments({ ...match, ...campaignQuery })
    : 0
  return {
    total: aggregate?.total || 0,
    received: aggregate?.received || 0,
    sent: aggregate?.sent || 0,
    followups: aggregate?.followups || 0,
    campaign: campaignCount,
    unread: aggregate?.unread || 0,
    thisWeek: aggregate?.thisWeek || 0,
  }
}

function refreshInBackground(userId: string, scope: InboxSummaryScope): void {
  const key = `${userId}:${scope}`
  if (inFlight.has(key)) return
  inFlight.add(key)
  void computeSummary(userId, scope)
    .then(summary => InboxSummaryCache.findOneAndUpdate(
      { userId: new mongoose.Types.ObjectId(userId), scope },
      { $set: { ...summary, computedAt: new Date() } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ))
    .catch(error => console.error(`[inbox-summary] refresh failed (${scope}):`, error))
    .finally(() => inFlight.delete(key))
}

export async function getCachedInboxSummary(userId: string, scope: InboxSummaryScope, forceRefresh = false) {
  const cached = await InboxSummaryCache.findOne({ userId: new mongoose.Types.ObjectId(userId), scope }).lean()
  const isStale = forceRefresh || !cached?.computedAt || Date.now() - cached.computedAt.getTime() >= CACHE_FRESH_MS
  if (isStale) refreshInBackground(userId, scope)
  if (!cached?.computedAt) return { summary: null, computedAt: null, stale: true }
  const { total, received, sent, followups, campaign, unread, thisWeek, computedAt } = cached
  return { summary: { total, received, sent, followups, campaign, unread, thisWeek }, computedAt, stale: isStale }
}
