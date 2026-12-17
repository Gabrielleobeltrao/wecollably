import { AiEmailAnalysis } from "../models/aiEmailAnalysis.js"
import { Brand } from "../models/brand.js"
import { BusinessCampaign } from "../models/businessCampaign.js"
import { BusinessCampaignApplication } from "../models/businessCampaignApplication.js"
import { Conversation } from "../models/conversation.js"
import { creatorVisibleBrandFilter } from "../lib/brandVisibility.js"

export type BrandIntelligenceRow = {
  id: string; name: string; tags: string[]; imageMime: string | null
  relevanceScore: number; responseRate: number | null; humanResponseRate: number | null; outreachCount: number; replyCount: number
  estimatedHumanReplyCount: number; estimatedAutomatedReplyCount: number; humanReplyMomentum: number
  campaignApplicationCount: number; decidedApplicationCount: number; acceptedApplicationCount: number; campaignCloseRate: number | null
  openPaidCampaignCount: number; openGiftCampaignCount: number
  classifiedOpportunityCount: number; paidOfferSignalCount: number; prOfferSignalCount: number; addressRequestSignalCount: number
  paidActivityEstimate: "high" | "moderate" | "emerging" | "no_signal"
  prActivityEstimate: "high" | "moderate" | "emerging" | "no_signal"
  lastOpportunityAt: string | null; evidenceConfidence: "high" | "medium" | "limited"
}

let cachedRows: BrandIntelligenceRow[] | null = null
let cachedAt = 0
let pendingRefresh: Promise<BrandIntelligenceRow[]> | null = null
const CACHE_MS = 5 * 60_000
const EMAIL_SIGNAL_HALF_LIFE_DAYS = 30

/** Computes explainable platform-level brand signals from stored delivery,
 * campaign, and classifier metadata. No email bodies or creator identities. */
export async function getBrandIntelligenceRows(force = false): Promise<BrandIntelligenceRow[]> {
  if (!force && cachedRows && Date.now() - cachedAt < CACHE_MS) return cachedRows
  if (pendingRefresh) return pendingRefresh
  pendingRefresh = (async () => {
    const now = new Date()
    const decayRatePerMillisecond = Math.LN2 / (EMAIL_SIGNAL_HALF_LIFE_DAYS * 86_400_000)
    const [brands, emailSignals, campaignSignals, campaignApplications] = await Promise.all([
      Brand.find(creatorVisibleBrandFilter()).select({ _id: 1, name: 1, tags: 1, imageMime: 1, stats: 1 }).lean() as any,
      AiEmailAnalysis.aggregate([
        // This is a forecasting feature, not a verified-deal classifier. Keep
        // the full signal history. Recency decays continuously; there is no
        // fixed date cutoff that suddenly removes a brand's activity.
        { $match: { $or: [
          { "replyTriage.route": "brand_opportunity" },
          { "replyTriage.responseType": { $in: ["human", "automated"] } },
          { "replyTriage.isOutOfOffice": true },
        ] } },
        { $lookup: { from: Conversation.collection.name, let: { conversationId: "$conversationId" }, pipeline: [
          { $match: { $expr: { $and: [{ $eq: ["$_id", "$$conversationId"] }, { $eq: ["$deletedAt", null] }, { $ne: ["$brandId", null] }] } } },
          { $project: { _id: 1, brandId: 1, repliedAt: 1 } },
        ], as: "conversation" } },
        { $unwind: "$conversation" },
        { $addFields: { signalDecay: { $exp: { $multiply: [decayRatePerMillisecond, { $subtract: ["$analyzedAt", now] }] } } } },
        { $group: { _id: { brandId: "$conversation.brandId", conversationId: "$conversation._id" },
          opportunity: { $max: { $cond: [{ $eq: ["$replyTriage.route", "brand_opportunity"] }, { $multiply: ["$replyTriage.confidence", "$signalDecay"] }, 0] } },
          paid: { $max: { $cond: ["$replyTriage.hasPaymentOrCompensation", { $multiply: ["$replyTriage.confidence", "$signalDecay"] }, 0] } },
          pr: { $max: { $cond: ["$replyTriage.giftedProductOffer", { $multiply: ["$replyTriage.confidence", "$signalDecay"] }, { $cond: ["$replyTriage.requestsShippingAddress", { $multiply: [{ $multiply: ["$replyTriage.confidence", 0.65] }, "$signalDecay"] }, 0] }] } },
          address: { $max: { $cond: ["$replyTriage.requestsShippingAddress", { $multiply: ["$replyTriage.confidence", "$signalDecay"] }, 0] } },
          humanReplySupport: { $max: { $cond: [{ $and: [{ $eq: ["$replyTriage.responseType", "human"] }, { $ne: ["$conversation.repliedAt", null] }] }, "$replyTriage.confidence", 0] } },
          automatedReplySupport: { $max: { $cond: [{ $and: [{ $or: [
            { $eq: ["$replyTriage.responseType", "automated"] },
            { $and: [{ $ne: ["$replyTriage.responseType", "human"] }, { $eq: ["$replyTriage.isOutOfOffice", true] }] },
          ] }, { $ne: ["$conversation.repliedAt", null] }] }, "$replyTriage.confidence", 0] } },
          humanReplyMomentum: { $max: { $cond: [{ $and: [{ $eq: ["$replyTriage.responseType", "human"] }, { $ne: ["$conversation.repliedAt", null] }] }, { $multiply: ["$replyTriage.confidence", "$signalDecay"] }, 0] } },
          automatedReplyMomentum: { $max: { $cond: [{ $and: [{ $or: [
            { $eq: ["$replyTriage.responseType", "automated"] },
            { $and: [{ $ne: ["$replyTriage.responseType", "human"] }, { $eq: ["$replyTriage.isOutOfOffice", true] }] },
          ] }, { $ne: ["$conversation.repliedAt", null] }] }, { $multiply: ["$replyTriage.confidence", "$signalDecay"] }, 0] } },
          lastAt: { $max: { $cond: [{ $eq: ["$replyTriage.route", "brand_opportunity"] }, "$analyzedAt", null] } },
        } },
        { $group: { _id: "$_id.brandId",
          opportunityCount: { $sum: "$opportunity" }, paidCount: { $sum: "$paid" }, prCount: { $sum: "$pr" }, addressCount: { $sum: "$address" },
          humanReplySupport: { $sum: "$humanReplySupport" },
          automatedReplySupport: { $sum: { $cond: [{ $gt: ["$humanReplySupport", 0] }, 0, "$automatedReplySupport"] } },
          humanReplyMomentum: { $sum: "$humanReplyMomentum" },
          automatedReplyMomentum: { $sum: { $cond: [{ $gt: ["$humanReplySupport", 0] }, 0, "$automatedReplyMomentum"] } },
          lastOpportunityAt: { $max: "$lastAt" },
        } },
      ]),
      BusinessCampaign.aggregate([
        { $match: { status: "open", $or: [{ applicationDeadline: null }, { applicationDeadline: { $gt: now } }] } },
        { $group: { _id: "$brandId",
          openPaid: { $sum: { $cond: [{ $eq: ["$compensation.type", "paid"] }, 1, 0] } },
          openGift: { $sum: { $cond: [{ $eq: ["$compensation.type", "gift"] }, 1, 0] } },
        } },
      ]),
      BusinessCampaignApplication.aggregate([
        { $group: { _id: "$brandId",
          applications: { $sum: 1 },
          accepted: { $sum: { $cond: [{ $eq: ["$status", "accepted"] }, 1, 0] } },
          decided: { $sum: { $cond: [{ $in: ["$status", ["accepted", "declined"]] }, 1, 0] } },
        } },
      ]),
    ])
    const emailById = new Map(emailSignals.map((item: any) => [String(item._id), item]))
    const campaignsById = new Map(campaignSignals.map((item: any) => [String(item._id), item]))
    const applicationsById = new Map(campaignApplications.map((item: any) => [String(item._id), item]))
    const rows = (brands as any[]).map((brand) => {
      const id = String(brand._id)
      const emails: any = emailById.get(id) || {}
      const campaigns: any = campaignsById.get(id) || {}
      const apps: any = applicationsById.get(id) || {}
      const outreachCount = Math.max(0, Number(brand.stats?.conversationCount || 0))
      const replyCount = Math.max(0, Number(brand.stats?.replyCount || 0))
      const accepted = Math.max(0, Number(apps.accepted || 0))
      const decided = Math.max(0, Number(apps.decided || 0))
      const responseRate = outreachCount ? replyCount / outreachCount : null
      const estimatedAutomatedReplyCount = Math.min(replyCount, Math.max(0, Number(emails.automatedReplySupport || 0)))
      const estimatedHumanReplyCount = Math.max(0, replyCount - estimatedAutomatedReplyCount)
      const humanResponseRate = outreachCount ? estimatedHumanReplyCount / outreachCount : null
      const humanReplyMomentum = Math.max(0, Number(emails.humanReplyMomentum || 0))
      const closeRate = decided ? accepted / decided : null
      const responseScore = 20 * ((estimatedHumanReplyCount + 2) / (outreachCount + 5)) * (0.35 + 0.65 * outreachCount / (outreachCount + 10))
        + 8 * Math.min(1, humanReplyMomentum / 5)
      const closeScore = 20 * ((accepted + 1) / (decided + 4)) * (decided / (decided + 8))
      const activePaidScore = Number(campaigns.openPaid || 0) > 0 ? 14 : 0
      const activeGiftScore = Number(campaigns.openGift || 0) > 0 ? 10 : 0
      const paidOfferCount = Number(emails.paidCount || 0)
      const prOfferCount = Number(emails.prCount || 0)
      const opportunityScore = 12 * Math.min(1, Number(emails.opportunityCount || 0) / 5)
      const paidSignalScore = 6 * Math.min(1, paidOfferCount / 4)
      const prSignalScore = 4 * Math.min(1, prOfferCount / 4)
      const lastDate = emails.lastOpportunityAt ? new Date(emails.lastOpportunityAt) : null
      const ageDays = lastDate ? Math.max(0, (now.getTime() - lastDate.getTime()) / 86_400_000) : Number.POSITIVE_INFINITY
      const recencyScore = Number.isFinite(ageDays) ? 6 * Math.exp(-Math.LN2 * ageDays / EMAIL_SIGNAL_HALF_LIFE_DAYS) : 0
      const paidActivityPoints = Number(campaigns.openPaid || 0) * 35 + paidOfferCount * 20
      const prActivityPoints = Number(campaigns.openGift || 0) * 35 + prOfferCount * 20 + Number(emails.addressCount || 0) * 10
      const activityTier = (points: number): "high" | "moderate" | "emerging" | "no_signal" => points >= 70 ? "high" : points >= 35 ? "moderate" : points > 0 ? "emerging" : "no_signal"
      const confidence: BrandIntelligenceRow["evidenceConfidence"] = outreachCount >= 20 || decided >= 15 || Number(emails.opportunityCount || 0) >= 10 ? "high"
        : outreachCount >= 5 || decided >= 4 || Number(emails.opportunityCount || 0) >= 3 ? "medium" : "limited"
      const score = Math.max(0, Math.min(100, responseScore + closeScore + activePaidScore + activeGiftScore + opportunityScore + paidSignalScore + prSignalScore + recencyScore))
      return {
        id, name: String(brand.name || "Brand"), tags: (brand.tags || []).map(String).slice(0, 6), imageMime: brand.imageMime ? String(brand.imageMime) : null,
        relevanceScore: Math.round(score * 10) / 10,
        responseRate: responseRate == null ? null : Math.round(responseRate * 1000) / 10,
        humanResponseRate: humanResponseRate == null ? null : Math.round(humanResponseRate * 1000) / 10,
        outreachCount, replyCount,
        estimatedHumanReplyCount: Math.round(estimatedHumanReplyCount * 10) / 10,
        estimatedAutomatedReplyCount: Math.round(estimatedAutomatedReplyCount * 10) / 10,
        humanReplyMomentum: Math.round(humanReplyMomentum * 100) / 100,
        campaignApplicationCount: Number(apps.applications || 0), decidedApplicationCount: decided, acceptedApplicationCount: accepted,
        campaignCloseRate: closeRate == null ? null : Math.round(closeRate * 1000) / 10,
        openPaidCampaignCount: Number(campaigns.openPaid || 0), openGiftCampaignCount: Number(campaigns.openGift || 0),
        classifiedOpportunityCount: Math.round(Number(emails.opportunityCount || 0) * 10) / 10,
        paidOfferSignalCount: Math.round(paidOfferCount * 10) / 10,
        prOfferSignalCount: Math.round(prOfferCount * 10) / 10,
        addressRequestSignalCount: Math.round(Number(emails.addressCount || 0) * 10) / 10,
        paidActivityEstimate: activityTier(paidActivityPoints), prActivityEstimate: activityTier(prActivityPoints),
        lastOpportunityAt: emails.lastOpportunityAt ? new Date(emails.lastOpportunityAt).toISOString() : null,
        evidenceConfidence: confidence,
      }
    })
    rows.sort((a, b) => b.relevanceScore - a.relevanceScore || b.estimatedHumanReplyCount - a.estimatedHumanReplyCount || a.name.localeCompare(b.name))
    cachedRows = rows
    cachedAt = Date.now()
    return rows
  })()
  try { return await pendingRefresh } finally { pendingRefresh = null }
}

export async function listBrandIntelligence(input: { limit?: number; offset?: number; q?: string } = {}) {
  const all = await getBrandIntelligenceRows()
  const query = String(input.q || "").trim().toLocaleLowerCase().slice(0, 100)
  const filtered = query ? all.filter((row) => `${row.name} ${row.tags.join(" ")}`.toLocaleLowerCase().includes(query)) : all
  const limit = Math.max(1, Math.min(100, Math.floor(Number(input.limit) || 5)))
  const offset = Math.max(0, Math.floor(Number(input.offset) || 0))
  return { total: filtered.length, items: filtered.slice(offset, offset + limit), computedAt: cachedAt ? new Date(cachedAt).toISOString() : new Date().toISOString(), scoreVersion: "brand-relevance-v1" }
}
