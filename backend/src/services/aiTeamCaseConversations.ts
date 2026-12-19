import mongoose from "mongoose"
import { createHash } from "node:crypto"
import { AiTeamConversation } from "../models/aiTeamConversation.js"
import { isAiTeamChatScopeId } from "./aiTeamChatScopes.js"
import { getAiTeamCollabIdentity } from "./aiTeamCatalog.js"
import { sendPushOnce } from "./webPush.js"

type CaseSourceType = "inbox_email" | "brand_opportunity" | "campaign"

/**
 * Create or retrieve the private chat for one workflow case. The stable key
 * makes retries idempotent for the same source item, while distinct emails or
 * campaigns always receive separate conversations and separate context.
 */
export async function ensureAiTeamCaseConversation(input: {
  userId: string
  collabId: string
  workflowId: string
  sourceType: CaseSourceType
  sourceId: string
  /** Optional stable grouping key. Same user/workflow/key reuses one chat. */
  caseKey?: string
  title: string
  openingMessage?: string | null
}) {
  if (!mongoose.isValidObjectId(input.userId)) throw new Error("ai_team_case_user_invalid")
  if (!isAiTeamChatScopeId(input.collabId)) throw new Error("ai_team_case_scope_invalid")
  const workflowId = String(input.workflowId || "").trim().slice(0, 100)
  const sourceId = String(input.sourceId || "").trim().slice(0, 180)
  const title = String(input.title || "Workflow case").trim().replace(/\s+/g, " ").slice(0, 80) || "Workflow case"
  if (!workflowId || !sourceId) throw new Error("ai_team_case_source_invalid")
  if (!["inbox_email", "brand_opportunity", "campaign"].includes(input.sourceType)) throw new Error("ai_team_case_source_invalid")

  const userId = new mongoose.Types.ObjectId(input.userId)
  const stableCaseId = createHash("sha256").update(`${workflowId}\0${input.sourceType}\0${String(input.caseKey || sourceId).slice(0, 300)}`).digest("hex")
  const systemKey = `case:${stableCaseId}`
  const openingMessage = String(input.openingMessage || "").trim().slice(0, 6000)
  let result: any
  let createdWithMessage = false
  try {
    result = await AiTeamConversation.findOneAndUpdate(
      { userId, systemKey },
      {
        $setOnInsert: {
          collabId: input.collabId,
          origin: { workflowId, sourceType: input.sourceType, sourceId },
          title,
          messages: openingMessage ? [{ role: "assistant", content: openingMessage, metadata: { kind: "workflow_case_update", workflowSourceId: sourceId, sourceType: input.sourceType } }] : [],
          unreadCount: openingMessage ? 1 : 0,
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    )
    createdWithMessage = Boolean(openingMessage && result?.messages?.length === 1)
  } catch (error: any) {
    // Concurrent inbox events can race while creating the same grouped chat.
    // The unique per-user system key is the lock; reuse the winner's document.
    if (Number(error?.code) !== 11000) throw error
    result = await AiTeamConversation.findOne({ userId, systemKey })
  }
  if (!result) throw new Error("ai_team_case_conversation_unavailable")
  // A grouped case chat gets one new, idempotent message per incoming source.
  // This keeps retries safe while making each newly found opportunity visible.
  if (openingMessage) {
    const appended = await AiTeamConversation.updateOne({
      _id: result._id,
      userId,
      "origin.sourceId": { $ne: sourceId },
      "messages.metadata.workflowSourceId": { $ne: sourceId },
    }, {
      $push: { messages: { role: "assistant", content: openingMessage, metadata: { kind: "workflow_case_update", workflowSourceId: sourceId, sourceType: input.sourceType } } },
      $inc: { unreadCount: 1 },
    })
    if (appended.modifiedCount > 0) createdWithMessage = true
  }
  if (createdWithMessage) {
    const identity = getAiTeamCollabIdentity(input.collabId)
    const stableSourceId = createHash("sha256").update(sourceId).digest("hex")
    const eventKey = `collabs:case:${String(result._id)}:${stableSourceId}`
    void sendPushOnce(input.userId, eventKey, "collabs", {
      title: `${identity?.name || "Collabs"} sent an update`,
      body: "A new update is waiting in your Collabs chat.",
      url: `/collabs?chatConversationId=${encodeURIComponent(String(result._id))}`,
    }).catch((error) => console.warn("[aiTeam/case-chat] push notification failed:", error?.message || error))
  }
  return result
}
