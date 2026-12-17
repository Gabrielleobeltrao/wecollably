import mongoose from "mongoose"
import { AiInboxCategorizationJob } from "../models/aiInboxCategorizationJob.js"
import { AiInboxCategorizationWorkerLock } from "../models/aiInboxCategorizationWorkerLock.js"
import { AiTeamAssignment } from "../models/aiTeamAssignment.js"
import { AiTeamExecution } from "../models/aiTeamExecution.js"
import { AiTeamSettings } from "../models/aiTeamSettings.js"
import { Conversation } from "../models/conversation.js"
import { Message } from "../models/message.js"
import {
  classifyAndOrganizeInbox,
  getAiTeamUser,
  isActiveMaxCreatorPlan,
  isCreatorWorkspaceAccount,
  loadInboxConversationsForCategorization,
} from "./aiTeamManager.js"
import { getAiTeamPlatformControl } from "./aiTeamPlatformControl.js"

const WORKER_LEASE_MS = 5 * 60_000
const WORKER_HEARTBEAT_MS = 60_000
const STALE_JOB_MS = 15 * 60_000
const MAX_JOBS_PER_DRAIN = 20
const MAX_ATTEMPTS = 5
const localDrainScheduled = new Set<string>()
let localWorkerRunning = false

async function createAutomationExecution(user: any, automationId: string) {
  const userId = String(user?._id || user?.id || "")
  const assignment = automationId === "inbox-auto-categorize"
    ? await AiTeamAssignment.findOne({ userId: new mongoose.Types.ObjectId(userId), automationId, assignmentKey: "default" }).select({ _id: 1 }).lean()
    : null
  return AiTeamExecution.create({
    userId: new mongoose.Types.ObjectId(userId),
    automationId,
    assignmentId: assignment?._id || null,
    trigger: "event",
    status: "running",
    planSnapshot: String(user?.plan || "free"),
    requestSummary: "Automatic inbox categorization event.",
    startedAt: new Date(),
  })
}

function validOwnerId(value: unknown) {
  const id = String(value || "")
  return mongoose.isValidObjectId(id) ? id : ""
}

async function isAutoCategorizationAllowed(userId: string) {
  const [user, settings] = await Promise.all([
    getAiTeamUser(userId),
    AiTeamSettings.findOne({ userId: new mongoose.Types.ObjectId(userId) }).lean() as any,
  ])
  const eligibilityStart = settings?.maxInboxDataEligibleSince ? new Date(settings.maxInboxDataEligibleSince) : null
  const allowed = Boolean(
    user && isCreatorWorkspaceAccount(user) && isActiveMaxCreatorPlan(user)
    && eligibilityStart && Number.isFinite(eligibilityStart.getTime())
    && settings && settings.automationsEnabled !== false
    && settings.inboxReadEnabled === true
    && ((settings.autoCategorizeEnabled === true && settings.inboxCategoryWriteEnabled === true)
      || settings.inboxReplyWorkflowEnabled === true
      || settings.brandOpportunityWorkflowEnabled === true
      || settings.outreachFollowupWorkflowEnabled === true),
  )
  return { user, settings, allowed, eligibilityStart }
}

/** Queue an inbound event. Repeated replies to an already queued thread coalesce to its newest context. */
export async function enqueueAiInboxCategorizationJob({
  userId: rawUserId,
  conversationId: rawConversationId,
  messageId: rawMessageId,
  queuedAt = new Date(),
}: {
  userId: string
  conversationId: string
  messageId: string
  queuedAt?: Date
}) {
  const userId = validOwnerId(rawUserId)
  const conversationId = validOwnerId(rawConversationId)
  const messageId = validOwnerId(rawMessageId)
  if (!userId || !conversationId || !messageId) return false
  const { allowed, eligibilityStart } = await isAutoCategorizationAllowed(userId)
  if (!allowed || !eligibilityStart) return false
  const eligibleMessage = await Message.findOne({
    _id: new mongoose.Types.ObjectId(messageId), userId: new mongoose.Types.ObjectId(userId),
    conversationId: new mongoose.Types.ObjectId(conversationId), direction: "inbound", createdAt: { $gte: eligibilityStart },
  }).select({ _id: 1 }).lean()
  if (!eligibleMessage) return false

  const identity = {
    userId: new mongoose.Types.ObjectId(userId),
    conversationId: new mongoose.Types.ObjectId(conversationId),
  }
  const enqueuedAt = queuedAt instanceof Date && Number.isFinite(queuedAt.getTime()) ? queuedAt : new Date()
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current: any = await AiInboxCategorizationJob.findOne(identity).select({ _id: 1, status: 1, messageId: 1 }).lean()
    if (!current) {
      try {
        await AiInboxCategorizationJob.create({ ...identity, messageId: new mongoose.Types.ObjectId(messageId), source: "inbound_webhook", status: "queued", queuedAt: enqueuedAt })
        triggerAiInboxCategorizationWorker()
        return true
      } catch (error: any) {
        if (error?.code === 11000) continue
        throw error
      }
    }

    const isSameInboundMessage = String(current.messageId || "") === messageId
    if (current.status === "completed" && isSameInboundMessage) return false
    if (current.status === "skipped" && isSameInboundMessage) return false

    if (current.status === "queued") {
      if (isSameInboundMessage) {
        triggerAiInboxCategorizationWorker()
        return true
      }
      await AiInboxCategorizationJob.updateOne({ _id: current._id, status: "queued" }, {
        $set: { messageId: new mongoose.Types.ObjectId(messageId), source: "inbound_webhook", nextAttemptAt: null, lastErrorCode: null },
      })
      triggerAiInboxCategorizationWorker()
      return true
    }
    if (current.status === "processing") {
      if (isSameInboundMessage) return true
      await AiInboxCategorizationJob.updateOne({ _id: current._id, status: "processing" }, {
        $set: { messageId: new mongoose.Types.ObjectId(messageId), source: "inbound_webhook", pendingQueuedAt: enqueuedAt },
      })
      return true
    }

    await AiInboxCategorizationJob.updateOne({ _id: current._id, status: current.status }, {
      $set: {
        messageId: new mongoose.Types.ObjectId(messageId),
        source: "inbound_webhook",
        status: "queued",
        queuedAt: enqueuedAt,
        nextAttemptAt: null,
        attempts: 0,
        lastErrorCode: null,
      },
      $unset: { claimedAt: 1, claimId: 1, pendingQueuedAt: 1 },
    })
    triggerAiInboxCategorizationWorker()
    return true
  }
  return false
}

/**
 * Seed the existing unassigned inbox once when this workflow is enabled.
 * New mail after that point is queued by the inbound webhook, so the worker
 * never polls inbox conversations to discover new work.
 */
export async function initializeAiInboxCategorizationBackfill(userId: string) {
  const ownerId = validOwnerId(userId)
  if (!ownerId) return
  const { allowed, eligibilityStart } = await isAutoCategorizationAllowed(ownerId)
  const settings: any = await AiTeamSettings.findOne({ userId: new mongoose.Types.ObjectId(ownerId) }).select({ autoCategorizeEnabled: 1, inboxCategoryWriteEnabled: 1, autoCategorizeCreateCategoriesEnabled: 1 }).lean()
  if (!allowed || !eligibilityStart || settings?.autoCategorizeEnabled !== true || settings?.inboxCategoryWriteEnabled !== true) return
  const leaseId = new mongoose.Types.ObjectId().toString()
  const now = new Date()
  const claimed: any = await AiTeamSettings.findOneAndUpdate({
    userId: new mongoose.Types.ObjectId(ownerId),
    autoCategorizeEnabled: true,
    autoCategorizeBackfillInitializedAt: null,
    $or: [
      { autoCategorizeBackfillLeaseUntil: null },
      { autoCategorizeBackfillLeaseUntil: { $lte: now } },
    ],
  }, { $set: {
    autoCategorizeBackfillLeaseId: leaseId,
    autoCategorizeBackfillLeaseUntil: new Date(now.getTime() + WORKER_LEASE_MS),
  } }, { new: true }).lean()
  if (!claimed) return

  try {
    const ownerObjectId = new mongoose.Types.ObjectId(ownerId)
    const cursor = Conversation.aggregate([
      { $match: {
        userId: ownerObjectId,
        deletedAt: null,
        status: { $in: ["open", "replied", "archived", "closed"] },
        $or: [
          { categoryId: null, managerAutoCategorizedMessageId: null },
          { categoryId: null, managerAutoCategoryNeedsReview: true },
          { managerAutoCategoryNeedsReview: true, $expr: { $eq: ["$categoryId", "$managerAutoCategorizedCategoryId"] } },
        ],
      } },
      { $lookup: {
        from: Message.collection.name,
        let: { conversationId: "$_id" },
        pipeline: [
          { $match: { $expr: { $and: [
            { $eq: ["$conversationId", "$$conversationId"] },
            { $eq: ["$userId", ownerObjectId] },
            { $eq: ["$direction", "inbound"] },
            { $gte: ["$createdAt", eligibilityStart] },
          ] } } },
          { $sort: { createdAt: -1, _id: -1 } },
          { $limit: 1 },
          { $project: { _id: 1, createdAt: 1 } },
        ],
        as: "latestInbound",
      } },
      { $unwind: "$latestInbound" },
      { $sort: { lastMessageAt: 1, _id: 1 } },
      { $project: { _id: 1, lastMessageAt: 1, messageId: "$latestInbound._id", inboundCreatedAt: "$latestInbound.createdAt" } },
    ]).cursor({ batchSize: 100 })

    let operations: any[] = []
    for await (const row of cursor) {
      operations.push({ updateOne: {
        filter: { userId: ownerObjectId, conversationId: row._id },
        update: { $setOnInsert: {
          userId: ownerObjectId,
          conversationId: row._id,
          messageId: row.messageId,
          source: "categorization_backfill",
          status: "queued",
          queuedAt: row.inboundCreatedAt || row.lastMessageAt || now,
          nextAttemptAt: null,
        } },
        upsert: true,
      } })
      if (operations.length >= 250) {
        await AiInboxCategorizationJob.bulkWrite(operations, { ordered: false })
        operations = []
      }
    }
    if (operations.length) await AiInboxCategorizationJob.bulkWrite(operations, { ordered: false })
    await AiTeamSettings.updateOne({ _id: claimed._id, autoCategorizeBackfillLeaseId: leaseId }, {
      $set: { autoCategorizeBackfillInitializedAt: new Date() },
      $unset: { autoCategorizeBackfillLeaseId: 1, autoCategorizeBackfillLeaseUntil: 1 },
    })
    triggerAiInboxCategorizationWorker()
  } catch (error) {
    await AiTeamSettings.updateOne({ _id: claimed._id, autoCategorizeBackfillLeaseId: leaseId }, {
      $set: { autoCategorizeBackfillLeaseUntil: new Date(Date.now() + 60_000) },
      $unset: { autoCategorizeBackfillLeaseId: 1 },
    })
    throw error
  }
}

function triggerAiInboxCategorizationWorker() {
  if (localWorkerRunning || localDrainScheduled.has("global")) return
  localDrainScheduled.add("global")
  setTimeout(() => {
    localDrainScheduled.delete("global")
    void drainAiInboxCategorizationQueue().catch((error) => {
      console.error("[ai-team] inbox categorization queue worker failed:", String((error as any)?.code || "queue_error").slice(0, 100))
    })
  }, 0)
}

async function automationPlatformIsEnabled() {
  try {
    const control: any = await getAiTeamPlatformControl()
    return control?.automationsEnabled !== false
  } catch {
    return false
  }
}

async function claimGlobalWorkerLease() {
  const now = new Date()
  await AiInboxCategorizationWorkerLock.updateOne(
    { key: "global" },
    { $setOnInsert: { key: "global" } },
    { upsert: true, setDefaultsOnInsert: true },
  ).catch((error: any) => { if (error?.code !== 11000) throw error })
  const leaseId = new mongoose.Types.ObjectId().toString()
  const locked = await AiInboxCategorizationWorkerLock.findOneAndUpdate({
    key: "global",
    $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }],
  }, { $set: { leaseId, leaseUntil: new Date(now.getTime() + WORKER_LEASE_MS) } }, { new: true }).lean()
  return locked ? { leaseId, lockId: locked._id } : null
}

async function deferQueueJob(job: any, claimId: string, minutes: number, errorCode = "workflow_paused") {
  await AiInboxCategorizationJob.updateOne({ _id: job._id, status: "processing", claimId }, {
    $set: { status: "queued", nextAttemptAt: new Date(Date.now() + minutes * 60_000), lastErrorCode: errorCode },
    $unset: { claimedAt: 1, claimId: 1, pendingQueuedAt: 1 },
  })
}

async function processNextQueueJob() {
  const now = new Date()
  const staleBefore = new Date(now.getTime() - STALE_JOB_MS)
  const claimId = new mongoose.Types.ObjectId().toString()
  const job: any = await AiInboxCategorizationJob.findOneAndUpdate({
    $or: [
      { status: "queued", $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }] },
      { status: "processing", claimedAt: { $lte: staleBefore } },
    ],
  }, { $set: { status: "processing", claimedAt: now, claimId } }, {
    new: true,
    sort: { queuedAt: 1, _id: 1 },
  }).lean()
  if (!job) return false

  const startedAt = new Date()
  let execution: any = null
  try {
    const userId = String(job.userId || "")
    const { user, settings, allowed, eligibilityStart } = await isAutoCategorizationAllowed(userId)
    if (!user || !settings || !eligibilityStart) {
      await AiInboxCategorizationJob.updateOne({ _id: job._id, status: "processing", claimId }, {
        $set: { status: "skipped", lastErrorCode: "max_inbox_eligibility_start_missing" },
        $unset: { claimedAt: 1, claimId: 1, pendingQueuedAt: 1, nextAttemptAt: 1 },
      })
      return true
    }
    if (!allowed) {
      await deferQueueJob(job, claimId, 15)
      return true
    }

    const messages = await loadInboxConversationsForCategorization(userId, [String(job.conversationId)], eligibilityStart, true)
    if (!messages.length) {
      await AiInboxCategorizationJob.updateOne({ _id: job._id, status: "processing", claimId }, {
        $set: { status: "skipped", lastErrorCode: null },
        $unset: { claimedAt: 1, claimId: 1, pendingQueuedAt: 1, nextAttemptAt: 1 },
      })
      return true
    }

    const effectiveMessageId = String(messages[0].messageId)
    // Bring the queue pointer to the newest thread snapshot read by the worker.
    await AiInboxCategorizationJob.updateOne({
      _id: job._id, status: "processing", claimId, messageId: job.messageId,
    }, { $set: { messageId: new mongoose.Types.ObjectId(effectiveMessageId) } })

    const categorizationEnabled = settings.autoCategorizeEnabled === true && settings.inboxCategoryWriteEnabled === true
    execution = await createAutomationExecution(user, categorizationEnabled ? "inbox-auto-categorize" : "inbox-event-router")
    execution.startedAt = startedAt
    execution.intent = "inbox_auto_categorization"
    execution.requestSummary = categorizationEnabled
      ? "Classify and categorize one newly received inbox conversation, then route its saved metadata to opted-in workflows."
      : "Classify one newly received inbox conversation and route its saved metadata to opted-in workflows."
    execution.planSnapshot = "max"
    await classifyAndOrganizeInbox({
      user,
      execution,
      settings,
      requestedBy: "automation",
      since: eligibilityStart,
      messages,
      routeToWorkflows: job.source === "inbound_webhook",
    })

    const current: any = await AiInboxCategorizationJob.findOne({ _id: job._id, status: "processing", claimId }).select({ messageId: 1, pendingQueuedAt: 1 }).lean()
    if (current && String(current.messageId) !== effectiveMessageId) {
      await AiInboxCategorizationJob.updateOne({ _id: job._id, status: "processing", claimId }, {
        $set: { status: "queued", queuedAt: current.pendingQueuedAt || new Date(), nextAttemptAt: null, lastExecutionId: execution._id },
        $unset: { claimedAt: 1, claimId: 1, pendingQueuedAt: 1, lastErrorCode: 1 },
      })
    } else {
      const completed = await AiInboxCategorizationJob.updateOne({ _id: job._id, status: "processing", claimId, messageId: new mongoose.Types.ObjectId(effectiveMessageId) }, {
        $set: { status: "completed", lastExecutionId: execution._id, lastErrorCode: null },
        $unset: { claimedAt: 1, claimId: 1, pendingQueuedAt: 1, nextAttemptAt: 1 },
      })
      if (!completed.modifiedCount) {
        const latest: any = await AiInboxCategorizationJob.findOne({ _id: job._id, status: "processing", claimId }).select({ pendingQueuedAt: 1 }).lean()
        if (latest) await AiInboxCategorizationJob.updateOne({ _id: job._id, status: "processing", claimId }, {
          $set: { status: "queued", queuedAt: latest.pendingQueuedAt || new Date(), nextAttemptAt: null, lastExecutionId: execution._id },
          $unset: { claimedAt: 1, claimId: 1, pendingQueuedAt: 1, lastErrorCode: 1 },
        })
      }
    }
    return true
  } catch (error: any) {
    const code = String(error?.code || "inbox_auto_categorization_failed").slice(0, 100)
    if (execution) {
      const usage = error?.details && typeof error.details === "object" ? error.details : null
      if (usage) {
        execution.model = usage.model || null
        execution.inputTokens = Number(usage.inputTokens || 0)
        execution.outputTokens = Number(usage.outputTokens || 0)
        execution.creditsCharged = Number(usage.creditsCharged || 0)
        execution.estimatedCostUsd = usage.estimatedCostUsd ?? null
      }
      execution.status = "failed"
      execution.errorCode = code
      execution.resultSummary = "The inbound inbox categorization could not be completed; no outbound email was sent."
      execution.completedAt = new Date()
      execution.durationMs = Math.max(0, execution.completedAt.getTime() - startedAt.getTime())
      await execution.save().catch(() => undefined)
    }
    const attempts = Number(job.attempts || 0) + 1
    const terminal = attempts >= MAX_ATTEMPTS
    const retryMinutes = Math.min(15, Math.max(1, 2 ** Math.min(attempts - 1, 4)))
    await AiInboxCategorizationJob.updateOne({ _id: job._id, status: "processing", claimId }, {
      $set: {
        status: terminal ? "failed" : "queued",
        attempts,
        lastErrorCode: code,
        nextAttemptAt: terminal ? null : new Date(Date.now() + retryMinutes * 60_000),
        ...(execution?._id ? { lastExecutionId: execution._id } : {}),
      },
      $unset: { claimedAt: 1, claimId: 1, pendingQueuedAt: 1 },
    })
    console.error("[ai-team] inbound inbox categorization attempt failed:", code)
    return true
  }
}

async function drainAiInboxCategorizationQueue() {
  if (localWorkerRunning || !await automationPlatformIsEnabled()) return
  localWorkerRunning = true
  let lease: { leaseId: string; lockId: any } | null = null
  let processed = 0
  let heartbeat: ReturnType<typeof setInterval> | null = null
  try {
    lease = await claimGlobalWorkerLease()
    if (!lease) return
    heartbeat = setInterval(() => {
      void AiInboxCategorizationWorkerLock.updateOne({ _id: lease?.lockId, leaseId: lease?.leaseId }, {
        $set: { leaseUntil: new Date(Date.now() + WORKER_LEASE_MS) },
      }).catch(() => undefined)
    }, WORKER_HEARTBEAT_MS)
    ;(heartbeat as any).unref?.()
    while (processed < MAX_JOBS_PER_DRAIN && await automationPlatformIsEnabled()) {
      const didWork = await processNextQueueJob()
      if (!didWork) break
      processed += 1
    }
  } finally {
    if (heartbeat) clearInterval(heartbeat)
    if (lease) {
      await AiInboxCategorizationWorkerLock.updateOne({ _id: lease.lockId, leaseId: lease.leaseId }, {
        $set: { leaseUntil: null }, $unset: { leaseId: 1 },
      }).catch(() => undefined)
    }
    localWorkerRunning = false
  }

  if (processed >= MAX_JOBS_PER_DRAIN) {
    setTimeout(() => triggerAiInboxCategorizationWorker(), 250)
  }
}

/** Queue recovery only: reads persisted work items, never scans inbox messages. */
export async function recoverAiInboxCategorizationQueue() {
  if (!await automationPlatformIsEnabled()) return

  const backfillSettings: any[] = await AiTeamSettings.find({
    automationsEnabled: { $ne: false },
    autoCategorizeEnabled: true,
    inboxReadEnabled: true,
    inboxCategoryWriteEnabled: true,
    autoCategorizeBackfillInitializedAt: null,
    $or: [{ autoCategorizeBackfillLeaseUntil: null }, { autoCategorizeBackfillLeaseUntil: { $lte: new Date() } }],
  }).sort({ _id: 1 }).limit(20).select({ userId: 1 }).lean()
  for (const settings of backfillSettings) {
    await initializeAiInboxCategorizationBackfill(String(settings.userId)).catch((error) => {
      console.warn("[ai-team] inbox categorization backfill could not be initialized:", String((error as any)?.code || "backfill_failed").slice(0, 100))
    })
  }

  const oldest: any = await AiInboxCategorizationJob.findOne({
    $or: [
      { status: "queued", $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: new Date() } }] },
      { status: "processing", claimedAt: { $lte: new Date(Date.now() - STALE_JOB_MS) } },
    ],
  }).sort({ queuedAt: 1, _id: 1 }).select({ _id: 1 }).lean()
  if (oldest) triggerAiInboxCategorizationWorker()
}

/** Wake suspended FIFO items and initialize any newly enabled one-time backfill. */
export async function wakeAiInboxCategorizationQueue(userId: string) {
  const ownerId = validOwnerId(userId)
  if (!ownerId) return
  await AiInboxCategorizationJob.updateMany({
    userId: new mongoose.Types.ObjectId(ownerId),
    status: "queued",
  }, { $set: { nextAttemptAt: null } })
  await initializeAiInboxCategorizationBackfill(ownerId)
  triggerAiInboxCategorizationWorker()
}
