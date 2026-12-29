import mongoose from "mongoose"
import { AiEmailAnalysis } from "../models/aiEmailAnalysis.js"
import { AiInboxWorkflowEvent } from "../models/aiInboxWorkflowEvent.js"
import { AiTeamExecution } from "../models/aiTeamExecution.js"
import { AiTeamConversation } from "../models/aiTeamConversation.js"
import { AiTeamSettings } from "../models/aiTeamSettings.js"
import { User } from "../models/user.js"
import { isActiveMaxCreatorPlan, isCreatorWorkspaceAccount } from "./creatorPlanEntitlement.js"
import { Conversation } from "../models/conversation.js"
import { replyToConversationHandler } from "../controllers/inbox.controller.js"
import { Message } from "../models/message.js"
import { Brand } from "../models/brand.js"
import { ensureAiTeamCaseConversation } from "./aiTeamCaseConversations.js"
import { getAiTeamPlatformControl } from "./aiTeamPlatformControl.js"

type RoutedWorkflow = "inbox-reply" | "brand-opportunity" | "outreach-followup"

const ROUTES: Record<string, RoutedWorkflow> = {
  simple_question: "inbox-reply",
  creator_decision: "inbox-reply",
  brand_opportunity: "brand-opportunity",
  out_of_office: "outreach-followup",
}

const WORKFLOW_CHAT: Record<RoutedWorkflow, { collabId: string; title: string; workflowId: string }> = {
  "inbox-reply": { collabId: "workflow:inbox-reply", title: "Inbox reply", workflowId: "inbox-reply" },
  "brand-opportunity": { collabId: "workflow:brand-opportunity", title: "Brand opportunity", workflowId: "brand-opportunity" },
  "outreach-followup": { collabId: "workflow:outreach-followup", title: "Follow-up", workflowId: "outreach-followup" },
}
let localWorkflowWorkerRunning = false
let localWorkflowWorkerScheduled = false

function routeEnabled(route: RoutedWorkflow, settings: any) {
  if (route === "inbox-reply") return settings?.inboxReplyWorkflowEnabled === true
  if (route === "brand-opportunity") return settings?.brandOpportunityWorkflowEnabled === true
  return settings?.outreachFollowupWorkflowEnabled === true
}

export function resolveEnabledInboxWorkflowRoutes(triage: any, settings: any): RoutedWorkflow[] {
  const targets = new Set<RoutedWorkflow>()
  const primaryRoute = ROUTES[String(triage?.route || "")]
  if (primaryRoute && routeEnabled(primaryRoute, settings)) targets.add(primaryRoute)
  if (triage?.isOutOfOffice === true && routeEnabled("outreach-followup", settings)) targets.add("outreach-followup")
  return [...targets]
}

function openingText(route: RoutedWorkflow, analysis: any) {
  const triage = analysis?.replyTriage || {}
  const summary = String(analysis?.summary || "The classifier identified a message that may need your attention.").trim().slice(0, 500)
  const action = String(analysis?.requestedAction || "").trim().slice(0, 300)
  const brand = Array.isArray(analysis?.entities?.brands) ? analysis.entities.brands.slice(0, 3).join(", ") : ""
  const date = String(triage.proposedFollowupDate || "")
  if (route === "inbox-reply" && triage.route === "creator_decision") return `This request needs your decision. I have not shared private information or made a commitment.\n\n${summary}${action ? `\n\nThey asked: ${action}` : ""}\n\nThis is a separate case for this email. I can help prepare a response for you to review.`
  if (route === "inbox-reply") return `I found a direct question that may need a reply.\n\n${summary}${action ? `\n\nThey asked: ${action}` : ""}\n\nThis is a separate case for this email. I can help draft a response; sending still needs your approval.`
  if (route === "brand-opportunity") return `I found a possible brand collaboration.\n\n${summary}${brand ? `\n\nBrand: ${brand}` : ""}${action ? `\n\nRequested: ${action}` : ""}\n\nI can help review the offer and prepare an accept, decline, or counterproposal. You decide what gets sent.`
  if (triage.followupDateNeedsYearConfirmation) return `The sender says they are away, but the return date has no clear year.\n\n${summary}\n\nPlease confirm the intended date before a follow-up is scheduled.`
  if (date) return `The sender says they are away and gave a return date of ${date}.\n\n${summary}\n\nThe date is a suggestion for a follow-up. No email has been scheduled or sent; you can review what should happen next.`
  return `The sender says they are away but did not provide a clear return date.\n\n${summary}\n\nI’ll keep this as a separate follow-up case so you can decide what to do.`
}

function localDateAtNineUtc(dateOnly: string, timezone: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return null
  const [year, month, day] = dateOnly.split("-").map(Number)
  const wallClockUtc = new Date(Date.UTC(year, month - 1, day, 9, 0, 0))
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(wallClockUtc)
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
    const representedUtc = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), Number(values.hour) % 24, Number(values.minute), Number(values.second))
    return new Date(wallClockUtc.getTime() - (representedUtc - wallClockUtc.getTime()))
  } catch { return null }
}

export async function tryAutoReplyPublicSocial(input: { userId: string; event: any; analysis: any; settings: any }) {
  const { userId, event, analysis, settings } = input
  const triage = analysis?.replyTriage || {}
  const eligible = settings?.autoReplyPublicSocialEnabled === true
    && settings?.inboxReplyEnabled === true
    && settings?.inboxReplyWorkflowEnabled === true
    && triage.route === "simple_question"
    && triage.asksForPublicSocialHandle === true
    && triage.requiresCreatorAction === false
    && Number(triage.confidence || 0) >= 0.95
    && triage.hasCollaborationProposal !== true
    && triage.requestsShippingAddress !== true
    && triage.hasPaymentOrCompensation !== true
    && triage.hasRequiredContentDeliverable !== true
    && triage.hasContractOrLegalTerms !== true
    && triage.hasUsageRightsOrExclusivity !== true
    && triage.hasDeadlineOrCommitment !== true
    && Array.isArray(triage.requestedSocialPlatforms)
    && triage.requestedSocialPlatforms.length > 0
  if (!eligible) return { attempted: false, sent: false, code: "auto_reply_policy_not_met" }

  const settingsEligibleSince = settings?.maxInboxDataEligibleSince ? new Date(settings.maxInboxDataEligibleSince) : null
  if (!settingsEligibleSince || !Number.isFinite(settingsEligibleSince.getTime())) return { attempted: false, sent: false, code: "inbox_eligibility_missing" }
  const source: any = await Message.findOne({
    _id: event.messageId, userId: event.userId, conversationId: event.conversationId, direction: "inbound", createdAt: { $gte: settingsEligibleSince },
  }).select({ text: 1, html: 1, attachments: 1 }).lean()
  if (!source || (Array.isArray(source.attachments) && source.attachments.length)
    || /https?:\/\/|www\.|href\s*=/i.test(`${source.text || ""}\n${source.html || ""}`)) {
    return { attempted: false, sent: false, code: "auto_reply_message_has_risk_context" }
  }
  const [conversation, latest, user]: any[] = await Promise.all([
    Conversation.findOne({ _id: event.conversationId, userId: event.userId, deletedAt: null, status: { $in: ["open", "replied"] } }).select({ subject: 1, brandEmail: 1 }).lean(),
    Message.findOne({ userId: event.userId, conversationId: event.conversationId }).sort({ createdAt: -1, _id: -1 }).select({ _id: 1, direction: 1 }).lean(),
    User.findById(event.userId).select({ firstName: 1, socialAccounts: 1, role: 1, plan: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1 }).lean(),
  ])
  if (!conversation || !latest || String(latest._id) !== String(event.messageId) || latest.direction !== "inbound" || !user) {
    return { attempted: false, sent: false, code: "auto_reply_thread_changed" }
  }

  const requested = [...new Set((triage.requestedSocialPlatforms as string[]).filter((platform) => ["instagram", "tiktok", "youtube"].includes(platform)))].slice(0, 3)
  const labels: Record<string, string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube" }
  const handles = requested.flatMap((platform) => {
    const row = (user as any).socialAccounts?.[platform]
    const handle = String(row?.handle || "").trim().replace(/^@+/, "")
    return row?.connected === true && /^[A-Za-z0-9._]{1,50}$/.test(handle) ? [`${labels[platform]}: @${handle}`] : []
  })
  if (!handles.length || !conversation.brandEmail) return { attempted: false, sent: false, code: "public_handle_unavailable" }

  // Recheck opt-ins and the global automation switch at the delivery boundary.
  // Classification and queueing may have happened before an admin or creator
  // disabled the feature; stale queue state must never authorize a reply.
  const [latestSettings, platformControl] = await Promise.all([
    AiTeamSettings.findOne({ userId: event.userId }).lean(),
    getAiTeamPlatformControl(),
  ])
  if (!isActiveMaxCreatorPlan(user)
    || platformControl?.automationsEnabled === false
    || latestSettings?.autoReplyPublicSocialEnabled !== true
    || latestSettings?.inboxReplyEnabled !== true
    || latestSettings?.inboxReplyWorkflowEnabled !== true) {
    return { attempted: false, sent: false, code: "auto_reply_permission_changed" }
  }

  const language = triage.responseLanguage === "pt" ? "pt" : "en"
  const greeting = language === "pt" ? "Oi! Você pode me encontrar por aqui:" : "Hi! You can find me here:"
  const closing = language === "pt" ? "Abraço," : "Best,"
  const firstName = String((user as any).firstName || "").trim().replace(/[<>]/g, "").slice(0, 60)
  const body = `${greeting}\n${handles.join("\n")}\n\n${closing}${firstName ? `\n${firstName}` : ""}`
  let responseStatus = 200
  let responseBody: any = null
  const fakeRequest: any = { params: { id: String(event.conversationId) }, user: { _id: userId }, body: { text: body, html: `<p>${body.split("\n").map((line) => line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")).join("<br>")}</p>` } }
  const fakeResponse: any = {
    status(code: number) { responseStatus = code; return this },
    json(payload: unknown) { responseBody = payload; return this },
  }
  try {
    await replyToConversationHandler(fakeRequest, fakeResponse)
    const sent = responseStatus < 400 && responseBody?.ok === true
    return { attempted: true, sent, code: sent ? "auto_reply_sent" : String(responseBody?.error || "auto_reply_delivery_failed") }
  } catch (error: any) {
    return { attempted: true, sent: false, code: String(error?.code || "auto_reply_delivery_failed").slice(0, 100) }
  }
}

/** Create an idempotent downstream event after shared classifier metadata exists. */
export async function enqueueClassifiedInboxWorkflowEvents(input: {
  userId: string
  messages: Array<{ messageId: any; conversationId: any; contentHash: string }>
  analysesByMessage: Map<string, any>
  settings: any
}) {
  const { userId, messages, analysesByMessage, settings } = input
  if (!mongoose.isValidObjectId(userId)) return { enqueued: 0, routes: [] as string[] }
  const ownerId = new mongoose.Types.ObjectId(userId)
  let enqueued = 0
  const routes: string[] = []

  for (const message of messages) {
    const analysis = analysesByMessage.get(String(message.messageId))
    const triage = analysis?.replyTriage
    // An out-of-office signal can coexist with a brand proposal. It gets its
    // own follow-up event/chat instead of being lost behind the primary route.
    const targets = resolveEnabledInboxWorkflowRoutes(triage, settings)
    if (!targets.length) continue
    // A low-confidence label never creates a chat automatically. It remains searchable in classifier metadata.
    if (Number(triage?.confidence || 0) < 0.75) continue

    for (const route of targets) {
      let inserted = false
      try {
        const eventResult = await AiInboxWorkflowEvent.updateOne({ userId: ownerId, messageId: message.messageId, route }, {
          $setOnInsert: {
            userId: ownerId,
            conversationId: message.conversationId,
            messageId: message.messageId,
            contentHash: message.contentHash,
            route,
            status: "queued",
            queuedAt: new Date(),
          },
        }, { upsert: true, setDefaultsOnInsert: true })
        inserted = Boolean(eventResult.upsertedCount)
      } catch (error: any) {
        if (error?.code !== 11000) throw error
      }
      if (inserted) enqueued += 1
      routes.push(route)
    }
  }
  if (enqueued) triggerInboxWorkflowWorker()
  return { enqueued, routes: [...new Set(routes)] }
}

function triggerInboxWorkflowWorker() {
  if (localWorkflowWorkerRunning || localWorkflowWorkerScheduled) return
  localWorkflowWorkerScheduled = true
  setTimeout(() => {
    localWorkflowWorkerScheduled = false
    void processQueuedInboxWorkflowEvents().catch((error: any) => {
      console.error("[ai-team] inbox workflow event queue failed:", String(error?.code || "workflow_queue_failed").slice(0, 100))
    })
  }, 0)
}

/** Independent downstream consumer. It reads only saved triage metadata and durable event records. */
export async function processQueuedInboxWorkflowEvents(limit = 20) {
  if (localWorkflowWorkerRunning) return { claimed: 0, completed: 0, failed: 0 }
  try {
    const platformControl: any = await getAiTeamPlatformControl()
    if (platformControl?.automationsEnabled === false) return { claimed: 0, completed: 0, failed: 0 }
  } catch { return { claimed: 0, completed: 0, failed: 0 } }
  localWorkflowWorkerRunning = true
  const now = new Date()
  let claimedCount = 0
  let completed = 0
  let failed = 0
  try {
    const pending: any[] = await AiInboxWorkflowEvent.find({
      status: { $in: ["queued", "failed"] },
      attemptCount: { $lt: 5 },
      $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }],
    }).sort({ queuedAt: 1, _id: 1 }).limit(Math.max(1, Math.min(100, limit))).lean()
    for (const event of pending) {
      const [settings, user, analysis] = await Promise.all([
        AiTeamSettings.findOne({ userId: event.userId }).lean(),
        User.findById(event.userId).select({ role: 1, plan: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1 }).lean(),
        AiEmailAnalysis.findOne({ userId: event.userId, messageId: event.messageId, contentHash: event.contentHash }).sort({ analyzedAt: -1 }).lean(),
      ])
      if (!settings || !user || !isCreatorWorkspaceAccount(user) || !isActiveMaxCreatorPlan(user) || !analysis) {
        await AiInboxWorkflowEvent.updateOne({ _id: event._id, status: { $in: ["queued", "failed"] } }, {
          $set: { status: "skipped", completedAt: now, lastErrorCode: "workflow_plan_or_analysis_unavailable" }, $unset: { nextAttemptAt: 1 },
        })
        continue
      }
      const route = String(event.route) as RoutedWorkflow
      if (!routeEnabled(route, settings) || settings.inboxReadEnabled !== true || settings.automationsEnabled === false) {
        await AiInboxWorkflowEvent.updateOne({ _id: event._id, status: { $in: ["queued", "failed"] } }, {
          $set: { status: "skipped", completedAt: now, lastErrorCode: "workflow_disabled" }, $unset: { nextAttemptAt: 1 },
        })
        continue
      }
      const work = await AiInboxWorkflowEvent.findOneAndUpdate({
        _id: event._id,
        status: { $in: ["queued", "failed"] },
        attemptCount: { $lt: 5 },
        $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }],
      }, { $set: { status: "processing", processingAt: now, lastErrorCode: null }, $inc: { attemptCount: 1 } }, { new: true }).lean()
      if (!work) continue
      claimedCount += 1
      const triage: any = analysis.replyTriage || {}
      const chat = WORKFLOW_CHAT[route]
      const execution: any = await AiTeamExecution.create({
        userId: event.userId,
        automationId: route,
        trigger: "event",
        status: "running",
        intent: `inbox_${triage.route || "other"}`,
        planSnapshot: String(user.plan || "max"),
        requestSummary: `Consume one ${triage.route || "unclassified"} event from the durable Inbox Workflow queue.`,
        startedAt: now,
        steps: [{
          agentId: "inbox-classifier", agentName: "Inbox Classifier", kind: "specialist", status: "succeeded",
          promptSummary: "Consumed saved classification metadata from the upstream stage; no second model call was made.",
          outputSummary: `Route ${triage.route || "other"}; confidence ${Math.round(Number(triage.confidence || 0) * 100)}%.`,
        }],
      })
      try {
        const eligibleSince = settings.maxInboxDataEligibleSince ? new Date(settings.maxInboxDataEligibleSince) : null
        const sourceMessage: any = eligibleSince && Number.isFinite(eligibleSince.getTime())
          ? await Message.findOne({ _id: event.messageId, userId: event.userId, conversationId: event.conversationId, direction: "inbound", createdAt: { $gte: eligibleSince } }).select({ _id: 1 }).lean()
          : null
        if (!sourceMessage) {
          await AiInboxWorkflowEvent.updateOne({ _id: work._id, status: "processing" }, { $set: { status: "skipped", executionId: execution._id, completedAt: new Date(), processingAt: null, lastErrorCode: "source_message_unavailable" } })
          execution.status = "skipped"
          execution.resultSummary = "Source message is unavailable; the downstream workflow did not create a case."
          execution.completedAt = new Date()
          await execution.save()
          continue
        }
        const opportunityThread: any = route === "brand-opportunity"
          ? await Conversation.findOne({ _id: event.conversationId, userId: event.userId }).select({ brandId: 1, brandEmail: 1, subject: 1 }).lean()
          : null
        const opportunityBrandNames = Array.isArray(analysis?.entities?.brands)
          ? analysis.entities.brands.map((value: unknown) => String(value || "").trim()).filter(Boolean).slice(0, 3)
          : []
        const opportunityBrand: any = route === "brand-opportunity" && opportunityThread?.brandId
          ? await Brand.findById(opportunityThread.brandId).select({ name: 1 }).lean()
          : null
        const opportunityBrandLabel = String(opportunityBrand?.name || opportunityBrandNames[0] || opportunityThread?.brandEmail || "Brand opportunity").trim().slice(0, 120)
        const brandOpportunityChatMode = settings?.brandOpportunityChatMode === "single_chat" ? "single_chat" : "per_brand"
        const brandOpportunityCaseKey = route !== "brand-opportunity"
          ? undefined
          : brandOpportunityChatMode === "single_chat"
            ? "all-opportunities"
            : opportunityThread?.brandId
              ? `brand:${String(opportunityThread.brandId)}`
              : `sender:${String(opportunityThread?.brandEmail || "unknown").trim().toLowerCase()}`
        const autoReply = route === "inbox-reply"
          ? await tryAutoReplyPublicSocial({ userId: String(event.userId), event, analysis, settings })
          : { attempted: false, sent: false, code: "not_a_reply_route" }
        if (autoReply.sent) {
          execution.steps.push({ agentId: route, agentName: chat.title, kind: "workflow", status: "succeeded", promptSummary: "Applied the creator's narrow public-social-handle auto-reply permission and existing inbox delivery checks.", outputSummary: "Sent only the requested connected public social handle; no private profile data or other email content was included." } as any)
          execution.status = "succeeded"
          execution.resultSummary = "Automatically answered the explicitly requested public social handle under the creator's enabled workflow permissions."
          execution.completedAt = new Date()
          execution.durationMs = execution.completedAt.getTime() - now.getTime()
          await execution.save()
          await AiInboxWorkflowEvent.updateOne({ _id: work._id, status: "processing" }, { $set: { status: "completed", executionId: execution._id, completedAt: execution.completedAt, processingAt: null } })
          completed += 1
          continue
        }
        const caseConversation = await ensureAiTeamCaseConversation({
          userId: String(event.userId), collabId: chat.collabId, workflowId: chat.workflowId,
          sourceType: "inbox_email", sourceId: String(event.messageId),
          caseKey: brandOpportunityCaseKey,
          title: route === "brand-opportunity"
            ? brandOpportunityChatMode === "single_chat" ? "Brand opportunities" : `${opportunityBrandLabel} opportunity`.slice(0, 80)
            : String(analysis.summary || chat.title).replace(/\s+/g, " ").slice(0, 80) || chat.title,
          openingMessage: route === "brand-opportunity"
            ? `${openingText(route, { ...analysis, entities: { ...(analysis?.entities || {}), brands: opportunityBrandNames.length ? opportunityBrandNames : [opportunityBrandLabel] } })}${opportunityThread?.subject ? `\n\nEmail subject: ${String(opportunityThread.subject).slice(0, 180)}` : ""}`
            : openingText(route, analysis),
        })
        const scheduledFor = route === "outreach-followup" && settings.outOfOfficeFollowupSchedulingEnabled === true
          && triage.followupDateNeedsYearConfirmation !== true
          ? localDateAtNineUtc(String(triage.proposedFollowupDate || ""), String(settings.timezone || "UTC"))
          : null
        const shouldSchedule = Boolean(scheduledFor && scheduledFor.getTime() > Date.now())
        execution.conversationId = caseConversation._id
        execution.steps.push({ agentId: route, agentName: chat.title, kind: "workflow", status: autoReply.attempted ? "failed" : "succeeded", promptSummary: autoReply.attempted ? "The narrowly authorized public-handle reply did not send, so the request was routed to its private case chat." : "Created or retrieved the isolated case chat for this source email.", outputSummary: autoReply.attempted ? `Auto reply delivery failed (${autoReply.code}); no successful send was reported. The creator can review the case.` : "Prepared a private handoff; the creator retains control of terms, rights, reply approval, and sending." } as any)
        execution.status = autoReply.attempted ? "partial" : "succeeded"
        execution.resultSummary = `Consumed the queued event and created or reused one ${chat.title} case.${autoReply.attempted ? ` The optional social-handle auto reply did not send (${autoReply.code}); creator review is required.` : ""}${shouldSchedule ? ` A reminder is scheduled for ${String(triage.proposedFollowupDate)} at 9:00 AM (${String(settings.timezone || "UTC")}).` : ""}`
        execution.completedAt = new Date()
        execution.durationMs = execution.completedAt.getTime() - now.getTime()
        await execution.save()
        await AiInboxWorkflowEvent.updateOne({ _id: work._id, status: "processing" }, { $set: {
          status: shouldSchedule ? "scheduled" : "completed", executionId: execution._id, caseConversationId: caseConversation._id,
          completedAt: shouldSchedule ? null : new Date(), nextAttemptAt: shouldSchedule ? scheduledFor : null, processingAt: null,
        } })
        completed += 1
      } catch (error: any) {
        const code = String(error?.code || error?.message || "inbox_workflow_consumer_failed").slice(0, 100)
        execution.status = "failed"
        execution.errorCode = code
        execution.resultSummary = "The downstream workflow failed while processing its queued classification event; no email was sent."
        execution.completedAt = new Date()
        execution.durationMs = execution.completedAt.getTime() - now.getTime()
        await execution.save()
        const canRetry = Number(work.attemptCount || 0) < 5
        await AiInboxWorkflowEvent.updateOne({ _id: work._id, status: "processing" }, {
          $set: { status: "failed", lastErrorCode: code, executionId: execution._id, processingAt: null, nextAttemptAt: canRetry ? new Date(Date.now() + Math.min(15, 2 ** Math.min(Number(work.attemptCount || 1), 4)) * 60_000) : null },
        })
        failed += 1
      }
    }
    if (pending.length >= Math.max(1, Math.min(100, limit))) setTimeout(triggerInboxWorkflowWorker, 250)
    return { claimed: claimedCount, completed, failed }
  } finally {
    localWorkflowWorkerRunning = false
  }
}

/** Deliver due reminders as private workflow chat messages. This never sends email. */
export async function processDueInboxFollowupReminders(limit = 50) {
  const now = new Date()
  const due: any[] = await AiInboxWorkflowEvent.find({ route: "outreach-followup", status: "scheduled", nextAttemptAt: { $lte: now }, caseConversationId: { $ne: null } })
    .sort({ nextAttemptAt: 1, _id: 1 }).limit(Math.max(1, Math.min(100, limit))).lean()
  let delivered = 0
  for (const event of due) {
    const [settings, user]: any[] = await Promise.all([
      AiTeamSettings.findOne({ userId: event.userId }).lean(),
      User.findById(event.userId).select({ role: 1, plan: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1 }).lean(),
    ])
    if (!settings || !user || !isCreatorWorkspaceAccount(user) || !isActiveMaxCreatorPlan(user)
      || settings.automationsEnabled === false || settings.inboxReadEnabled !== true
      || settings.outreachFollowupWorkflowEnabled !== true || settings.outOfOfficeFollowupSchedulingEnabled !== true) {
      await AiInboxWorkflowEvent.updateOne({ _id: event._id, status: "scheduled" }, { $set: { status: "skipped", completedAt: now, lastErrorCode: "followup_permission_or_entitlement_changed" }, $unset: { nextAttemptAt: 1 } })
      continue
    }
    const claimed = await AiInboxWorkflowEvent.findOneAndUpdate({ _id: event._id, status: "scheduled", nextAttemptAt: { $lte: now } }, {
      $set: { status: "processing", processingAt: now },
    }, { new: true }).lean()
    if (!claimed) continue
    const eventId = String(event._id)
    const execution: any = await AiTeamExecution.create({
      userId: event.userId, conversationId: event.caseConversationId, automationId: "outreach-followup", trigger: "schedule",
      status: "running", intent: "scheduled_followup_reminder", planSnapshot: "max",
      requestSummary: "Deliver the approved follow-up reminder in its private workflow case chat.", startedAt: now,
      steps: [{ agentId: "outreach-followup", agentName: "Outreach Follow-up", kind: "workflow", status: "succeeded", promptSummary: "Post a private reminder in the existing case chat; never send email." }],
    })
    try {
      const result = await AiTeamConversation.updateOne({
        _id: event.caseConversationId,
        userId: event.userId,
        "messages.metadata.workflowEventId": { $ne: eventId },
      }, {
        $push: { messages: {
          role: "assistant",
          content: "The return date has arrived. Would you like me to review this email and prepare a follow-up draft? I will wait for your approval before anything is sent.",
          metadata: { kind: "scheduled_followup_reminder", workflowEventId: eventId },
          createdAt: now,
        } },
        $inc: { unreadCount: 1 },
      })
      const caseExists = result.matchedCount > 0 || Boolean(await AiTeamConversation.exists({ _id: event.caseConversationId, userId: event.userId }))
      const deliveredAt = result.modifiedCount ? now : event.reminderDeliveredAt || now
      execution.steps[0].status = caseExists ? "succeeded" : "skipped"
      execution.steps[0].outputSummary = result.modifiedCount ? "Reminder posted in the creator's case chat; no email was sent." : caseExists ? "Reminder had already been posted; the duplicate event was closed safely." : "Case chat no longer exists; reminder was not delivered."
      execution.status = caseExists ? "succeeded" : "skipped"
      execution.resultSummary = execution.steps[0].outputSummary
      execution.completedAt = new Date()
      execution.durationMs = execution.completedAt.getTime() - now.getTime()
      await execution.save()
      await AiInboxWorkflowEvent.updateOne({ _id: event._id, status: "processing" }, {
        $set: { status: caseExists ? "completed" : "skipped", completedAt: execution.completedAt, processingAt: null, reminderDeliveredAt: deliveredAt, executionId: execution._id },
        $unset: { nextAttemptAt: 1 },
      })
      if (result.modifiedCount) delivered += 1
    } catch (error: any) {
      const code = String(error?.code || "followup_reminder_delivery_failed").slice(0, 100)
      execution.steps[0].status = "failed"
      execution.steps[0].outputSummary = "The reminder could not be posted to the case chat. The scheduler will retry; no email was sent."
      execution.status = "failed"
      execution.errorCode = code
      execution.resultSummary = execution.steps[0].outputSummary
      execution.completedAt = new Date()
      execution.durationMs = execution.completedAt.getTime() - now.getTime()
      await execution.save()
      await AiInboxWorkflowEvent.updateOne({ _id: event._id, status: "processing" }, {
        $set: { status: "scheduled", processingAt: null, nextAttemptAt: new Date(Date.now() + 5 * 60_000), lastErrorCode: code, executionId: execution._id },
      })
    }
  }
  return { due: due.length, delivered }
}

/** Recover interrupted queue claims; the worker retries from saved metadata. */
export async function recoverFailedInboxWorkflowEvents() {
  const now = new Date()
  await AiInboxWorkflowEvent.updateMany({
    route: "outreach-followup", status: "processing", caseConversationId: { $ne: null },
    processingAt: { $lte: new Date(now.getTime() - 10 * 60_000) },
  }, { $set: { status: "scheduled", processingAt: null, nextAttemptAt: now, lastErrorCode: "reminder_delivery_interrupted" } })
  await AiInboxWorkflowEvent.updateMany({ status: "processing", processingAt: { $lte: new Date(now.getTime() - 10 * 60_000) } }, {
    $set: { status: "failed", nextAttemptAt: now, lastErrorCode: "workflow_worker_interrupted", processingAt: null },
  })
  triggerInboxWorkflowWorker()
}
