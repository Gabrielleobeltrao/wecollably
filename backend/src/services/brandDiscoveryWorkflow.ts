import { randomUUID } from "node:crypto"
import { User } from "../models/user.js"
import { AiTeamAssignment } from "../models/aiTeamAssignment.js"
import { AiTeamConversation } from "../models/aiTeamConversation.js"
import { AiTeamExecution } from "../models/aiTeamExecution.js"
import { AiTeamSettings } from "../models/aiTeamSettings.js"
import { ensureAiTeamCaseConversation } from "./aiTeamCaseConversations.js"
import { findBrandsForCreator, isActiveMaxCreatorPlan, isCreatorWorkspaceAccount } from "./aiTeamManager.js"
import { getBrandIntelligenceRows } from "./brandIntelligence.js"

const LEASE_MS = 10 * 60_000
const BATCH_LIMIT = 10

/** Scheduled directory discovery. Suggestions stay in a private workflow case;
 * contacting a brand still goes through the creator's existing review composer. */
export async function processDueBrandDiscoveryWorkflows(now = new Date()) {
  const due: any[] = await AiTeamAssignment.find({
    automationId: "brand-discovery", status: "active", trigger: "schedule",
    nextRunAt: { $lte: now }, $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }],
  }).sort({ nextRunAt: 1, _id: 1 }).limit(BATCH_LIMIT).lean()

  for (const row of due) {
    const leaseId = randomUUID()
    const leaseUntil = new Date(now.getTime() + LEASE_MS)
    const claimed = await AiTeamAssignment.findOneAndUpdate({
      _id: row._id, status: "active", nextRunAt: { $lte: now },
      $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }],
    }, { $set: { leaseId, leaseUntil } }, { new: true }).lean() as any
    if (!claimed) continue

    const startedAt = new Date()
    const userId = String(claimed.userId)
    let execution: any = null
    try {
      const [user, settings] = await Promise.all([
        User.findById(claimed.userId).select({ role: 1, plan: 1, planExpiresAt: 1, stripe: 1, creatorProfile: 1 }).lean() as any,
        AiTeamSettings.findOne({ userId: claimed.userId }).lean() as any,
      ])
      if (!user || !isCreatorWorkspaceAccount(user) || !isActiveMaxCreatorPlan(user)
        || settings?.automationsEnabled === false || settings?.brandSearchEnabled === false || settings?.brandDiscoveryEnabled !== true) {
        await AiTeamAssignment.updateOne({ _id: claimed._id, leaseId }, { $set: { status: "paused", nextRunAt: null, leaseId: null, leaseUntil: null } })
        continue
      }

      execution = await AiTeamExecution.create({
        userId: claimed.userId, assignmentId: claimed._id, automationId: "brand-discovery", trigger: "schedule",
        status: "running", intent: "brand_discovery", requestSummary: "Scheduled brand directory matching",
        planSnapshot: String(user.plan || "free"), startedAt,
      })
      const profile = user.creatorProfile || {}
      const searchTerms = settings.brandDiscoveryUseProfile === false ? [] : [profile.niche, profile.bio].filter(Boolean).map((value) => String(value).slice(0, 600))
      const categories: string[] = Array.isArray(settings.brandDiscoveryCategories) ? settings.brandDiscoveryCategories.map(String).slice(0, 6) : []
      const limit = [3, 5, 10].includes(Number(settings.brandDiscoveryMaxResults)) ? Number(settings.brandDiscoveryMaxResults) : 5
      const excludePreviouslyContacted = settings.brandDiscoveryExcludeContacted !== false
      const byId = new Map<string, any>()
      if (categories.length) {
        const categoryMatches = await findBrandsForCreator({ user, searchTerms: [], brandCategories: categories, excludePreviouslyContacted, limit: 0, execution })
        for (const brand of categoryMatches) byId.set(brand.id, brand)
      }
      // Run profile matching separately so category matches and profile matches
      // can both contribute evidence, without pretending category tags are text.
      if (searchTerms.length) {
        const profileMatches = await findBrandsForCreator({ user, searchTerms, excludePreviouslyContacted, limit: 0, execution })
        for (const brand of profileMatches) {
          const existing = byId.get(brand.id)
          byId.set(brand.id, existing ? { ...existing, matchedTerms: [...new Set([...(existing.matchedTerms || []), ...(brand.matchedTerms || [])])] } : brand)
        }
      }
      const candidates = [...byId.values()]
      const intelligenceRows = await getBrandIntelligenceRows()
      const intelligenceById = new Map(intelligenceRows.map((row) => [row.id, row]))
      const ranked = candidates.map((brand) => {
        const insight = intelligenceById.get(brand.id)
        const matchedTerms: string[] = Array.isArray(brand.matchedTerms) ? brand.matchedTerms : []
        const categoryHits = (brand.tags || []).filter((tag: string) => categories.some((category) => category.toLocaleLowerCase() === String(tag).toLocaleLowerCase())).length
        const fitScore = categories.length && categoryHits ? Math.min(100, 78 + categoryHits * 8 + Math.min(14, matchedTerms.length * 2))
          : matchedTerms.length ? Math.min(78, 42 + matchedTerms.length * 8) : 45
        const platformScore = Number(insight?.relevanceScore || 0)
        const platformSignals = [
          insight?.humanResponseRate != null && insight.outreachCount ? `${insight.humanResponseRate}% estimated human response rate (${insight.estimatedHumanReplyCount} of ${insight.outreachCount}; raw replies ${insight.responseRate ?? 0}%)` : "",
          insight?.estimatedAutomatedReplyCount ? `${insight.estimatedAutomatedReplyCount} likely automated replies discounted` : "",
          insight?.acceptedApplicationCount ? `${insight.acceptedApplicationCount} accepted marketplace collaboration${insight.acceptedApplicationCount === 1 ? "" : "s"}` : "",
          insight?.openPaidCampaignCount ? `${insight.openPaidCampaignCount} paid campaign${insight.openPaidCampaignCount === 1 ? "" : "s"} open now` : "",
          insight?.openGiftCampaignCount ? `${insight.openGiftCampaignCount} PR/gift campaign${insight.openGiftCampaignCount === 1 ? "" : "s"} open now` : "",
          insight?.paidActivityEstimate && insight.paidActivityEstimate !== "no_signal" ? `Estimated paid activity: ${insight.paidActivityEstimate}` : "",
          insight?.prActivityEstimate && insight.prActivityEstimate !== "no_signal" ? `Estimated PR/gift activity: ${insight.prActivityEstimate}` : "",
        ].filter(Boolean).slice(0, 4)
        return { ...brand, replyRate: insight?.humanResponseRate ?? brand.replyRate, estimatedHumanReplyRate: insight?.humanResponseRate ?? null, relevanceScore: Math.round((fitScore * 0.6 + platformScore * 0.4) * 10) / 10, platformSignals, platformEvidenceConfidence: insight?.evidenceConfidence || "limited" }
      }).sort((a, b) => b.relevanceScore - a.relevanceScore || b.eligibleContactCount - a.eligibleContactCount || a.name.localeCompare(b.name))
      const brands = ranked.slice(0, limit)
      const summary = brands.length
        ? `Found ${brands.length} directory brand${brands.length === 1 ? "" : "s"} matching your selected categories or saved profile. Choose any brand below to review a pitch and contact options.`
        : "This search did not find any visible brands with an eligible contact that matched your selected categories or saved profile. You can change the categories or profile matching in this workflow’s settings."
      execution.status = "succeeded"
      execution.resultSummary = summary
      execution.completedAt = new Date()
      execution.durationMs = execution.completedAt.getTime() - startedAt.getTime()
      await execution.save()

      const dueKey = new Date(claimed.nextRunAt || now).getTime()
      const conversation = await ensureAiTeamCaseConversation({
        userId, collabId: "workflow:brand-discovery", workflowId: "brand-discovery", sourceType: "campaign",
        sourceId: `${String(claimed._id)}:${dueKey}`, title: `Brand search · ${new Date(claimed.nextRunAt || now).toLocaleDateString("en-US")}`,
      })
      const alreadyAdded = (conversation.messages || []).some((message: any) => String(message.executionId || "") === String(execution._id))
      if (!alreadyAdded) await AiTeamConversation.updateOne({ _id: conversation._id }, { $push: { messages: {
          role: "assistant", content: summary, executionId: execution._id,
          metadata: brands.length ? { kind: "brand_search_results", brands, scheduled: true } : null,
          createdAt: new Date(),
        } }, $inc: { unreadCount: 1 } })

      const intervalHours = [168, 336, 720].includes(Number(settings.brandDiscoveryIntervalHours)) ? Number(settings.brandDiscoveryIntervalHours) : 168
      await AiTeamAssignment.updateOne({ _id: claimed._id, leaseId }, { $set: {
        lastRunAt: new Date(), lastExecutionId: execution._id,
        nextRunAt: new Date(Date.now() + intervalHours * 60 * 60_000), leaseId: null, leaseUntil: null,
      } })
    } catch (error: any) {
      const message = String(error?.message || "brand_discovery_failed").slice(0, 100)
      if (execution) {
        execution.status = "failed"
        execution.errorCode = message.replace(/[^a-zA-Z0-9_-]/g, "_")
        execution.resultSummary = "The scheduled brand search failed and will retry."
        execution.completedAt = new Date()
        execution.durationMs = execution.completedAt.getTime() - startedAt.getTime()
        await execution.save().catch(() => undefined)
      }
      await AiTeamAssignment.updateOne({ _id: claimed._id, leaseId }, { $set: {
        lastRunAt: new Date(), lastExecutionId: execution?._id || null,
        nextRunAt: new Date(Date.now() + 15 * 60_000), leaseId: null, leaseUntil: null,
      } })
      console.error("[ai-team] scheduled brand discovery failed:", message)
    }
  }
}
