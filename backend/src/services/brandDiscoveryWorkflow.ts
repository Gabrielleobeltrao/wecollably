import { randomUUID } from "node:crypto"
import { User } from "../models/user.js"
import { AiTeamAssignment } from "../models/aiTeamAssignment.js"
import { AiTeamConversation } from "../models/aiTeamConversation.js"
import { AiTeamExecution } from "../models/aiTeamExecution.js"
import { AiTeamSettings } from "../models/aiTeamSettings.js"
import { ensureAiTeamCaseConversation } from "./aiTeamCaseConversations.js"
import { isActiveMaxCreatorPlan, isCreatorWorkspaceAccount, recommendBrandsForCreator } from "./aiTeamManager.js"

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
      const profile = settings.brandDiscoveryUseProfile === false ? {} : user.creatorProfile || {}
      const categories: string[] = Array.isArray(settings.brandDiscoveryCategories) ? settings.brandDiscoveryCategories.map(String).slice(0, 6) : []
      const limit = [3, 5, 10].includes(Number(settings.brandDiscoveryMaxResults)) ? Number(settings.brandDiscoveryMaxResults) : 5
      const excludePreviouslyContacted = settings.brandDiscoveryExcludeContacted !== false
      const brands = await recommendBrandsForCreator({ user, profile, brandCategories: categories, excludePreviouslyContacted, limit, execution })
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
