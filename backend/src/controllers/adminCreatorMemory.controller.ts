import { Request, Response } from "express"
import mongoose from "mongoose"
import { User } from "../models/user.js"
import { AiCreatorMemory, AiCreatorMemoryEvent } from "../models/aiCreatorMemory.js"
import { AiTeamConversation } from "../models/aiTeamConversation.js"
import { AiTeamExecution } from "../models/aiTeamExecution.js"

function objectId(value: unknown) {
  return mongoose.isValidObjectId(value) ? new mongoose.Types.ObjectId(String(value)) : null
}

/** Admin-only diagnostics for an account's platform context, creator memory, and AI chat history. */
export async function getAdminUserAiContext(req: Request, res: Response) {
  const userId = objectId(req.params.id)
  if (!userId) return res.status(400).json({ error: "invalid_id" })
  const user: any = await User.findById(userId).select({
    name: 1, firstName: 1, lastName: 1, email: 1, username: 1, plan: 1, creatorProfile: 1, birthday: 1, country: 1, city: 1,
    addresses: 1, address: 1, socialAccounts: 1, publicProfile: 1,
  }).lean()
  if (!user) return res.status(404).json({ error: "user_not_found" })
  try {
    const [memories, memoryEvents, conversations, executions] = await Promise.all([
      AiCreatorMemory.find({ userId }).sort({ status: 1, updatedAt: -1 }).limit(60).lean(),
      AiCreatorMemoryEvent.find({ userId }).sort({ createdAt: -1 }).limit(30).lean(),
      AiTeamConversation.find({ userId }).sort({ updatedAt: -1 }).limit(20)
        .select({ title: 1, collabId: 1, messages: 1, updatedAt: 1, createdAt: 1, origin: 1, hubTaskMemory: 1 }).lean(),
      AiTeamExecution.find({ userId }).sort({ createdAt: -1 }).limit(30)
        .select({ conversationId: 1, automationId: 1, trigger: 1, status: 1, intent: 1, errorCode: 1, resultSummary: 1, requestSummary: 1, model: 1, creditsCharged: 1, estimatedCostUsd: 1, createdAt: 1, completedAt: 1 }).lean(),
    ])
    const platform = {
      account: { name: user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email, email: user.email, username: user.username || "", plan: user.plan || "free" },
      creatorProfile: { niche: user.creatorProfile?.niche || "", bio: user.creatorProfile?.bio || "", contentStyle: user.creatorProfile?.contentStyle || "", languages: user.creatorProfile?.languages || [], birthday: user.birthday || "", country: user.country || "", city: user.city || "" },
      socialAccounts: Object.fromEntries(["instagram", "tiktok", "youtube"].map((platformName) => {
        const account = user.socialAccounts?.[platformName]
        return [platformName, account ? { connected: !!account.connected, handle: account.handle || "", followers: Number(account.followers || 0), source: account.source || "manual" } : null]
      })),
      addressCount: Array.isArray(user.addresses) ? user.addresses.length : (user.address?.city || user.address?.street ? 1 : 0),
      profileVisibility: user.publicProfile || {},
    }
    return res.json({
      platform,
      memory: memories.map((item: any) => ({ id: String(item._id), key: item.key, category: item.category, value: item.value, status: item.status, confidence: item.confidence, sourceConversationId: item.sourceConversationId ? String(item.sourceConversationId) : null, sourceMessageId: item.sourceMessageId ? String(item.sourceMessageId) : null, lastMentionedAt: item.lastMentionedAt, forgottenAt: item.forgottenAt, revisions: (item.revisions || []).map((revision: any) => ({ value: revision.value, changedAt: revision.changedAt })), createdAt: item.createdAt, updatedAt: item.updatedAt })),
      memoryEvents: memoryEvents.map((event: any) => ({ id: String(event._id), action: event.action, key: event.key, status: event.status, detail: event.detail, conversationId: event.conversationId ? String(event.conversationId) : null, createdAt: event.createdAt })),
      conversations: conversations.map((conversation: any) => ({
        id: String(conversation._id), title: conversation.title, collabId: conversation.collabId || null, origin: conversation.origin || null, hubTaskMemory: conversation.hubTaskMemory || null, createdAt: conversation.createdAt, updatedAt: conversation.updatedAt,
        messages: (conversation.messages || []).slice(-30).map((message: any) => ({ id: String(message._id || ""), role: message.role, content: String(message.content || "").slice(0, 3000), createdAt: message.createdAt, executionId: message.executionId ? String(message.executionId) : null, model: message.model || null, creditsCharged: Number(message.creditsCharged || 0) })),
      })),
      executions: executions.map((execution: any) => ({ id: String(execution._id), conversationId: execution.conversationId ? String(execution.conversationId) : null, automationId: execution.automationId || null, trigger: execution.trigger, status: execution.status, intent: execution.intent || "", errorCode: execution.errorCode || null, requestSummary: execution.requestSummary || "", resultSummary: execution.resultSummary || "", model: execution.model || null, creditsCharged: Number(execution.creditsCharged || 0), estimatedCostUsd: execution.estimatedCostUsd ?? null, createdAt: execution.createdAt, completedAt: execution.completedAt || null })),
    })
  } catch (error) {
    console.error("[admin/users:ai-context] error:", error)
    return res.status(500).json({ error: "failed_to_load_ai_context" })
  }
}

/** Admin can correct a stored item or mark it forgotten; every change gets an audit event. */
export async function adminUpdateUserCreatorMemory(req: Request, res: Response) {
  const userId = objectId(req.params.id)
  const memoryId = objectId(req.params.memoryId)
  if (!userId || !memoryId) return res.status(400).json({ error: "invalid_id" })
  const action = String(req.body?.action || "")
  if (!["forget", "restore", "update", "disable", "enable"].includes(action)) return res.status(400).json({ error: "invalid_action" })
  const memory: any = await AiCreatorMemory.findOne({ _id: memoryId, userId })
  if (!memory) return res.status(404).json({ error: "memory_not_found" })
  if (action === "forget") {
    memory.status = "forgotten"
    memory.forgottenAt = new Date()
    memory.enabled = false
    memory.disabledAt = new Date()
  } else if (action === "disable") {
    memory.enabled = false
    memory.disabledAt = new Date()
  } else if (action === "restore") {
    memory.status = "active"
    memory.forgottenAt = null
    memory.enabled = true
    memory.disabledAt = null
  } else if (action === "enable") {
    memory.enabled = true
    memory.disabledAt = null
  } else {
    const value = String(req.body?.value || "").trim().replace(/\s+/g, " ")
    if (!value || value.length > 500) return res.status(400).json({ error: "invalid_memory_value" })
    if (memory.value !== value) memory.revisions = [...(memory.revisions || []).slice(-7), { value: memory.value, changedAt: new Date(), sourceConversationId: null }]
    memory.value = value
    memory.status = "active"
    memory.forgottenAt = null
    memory.enabled = true
    memory.disabledAt = null
    memory.sourceType = "explicit"
    memory.evidenceCount = Number(memory.evidenceCount || 0) + 1
    memory.evidence = [...(memory.evidence || []).slice(-9), { kind: "admin_correction", sourceId: String((req.user as any)?._id || (req.user as any)?.id || ""), note: "Administrator explicitly corrected this preference.", observedAt: new Date() }]
  }
  await memory.save()
  await AiCreatorMemoryEvent.create({ userId, memoryId, action, key: memory.key, status: "succeeded", detail: `Admin ${action} applied.`, conversationId: null })
  return res.json({ ok: true })
}
