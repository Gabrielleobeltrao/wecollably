import mongoose from "mongoose"
import { createHash } from "node:crypto"
import { AiTeamConversation } from "../models/aiTeamConversation.js"
import { isAiTeamChatScopeId } from "./aiTeamChatScopes.js"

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
  const stableCaseId = createHash("sha256").update(`${workflowId}\0${input.sourceType}\0${sourceId}`).digest("hex")
  const systemKey = `case:${stableCaseId}`
  const openingMessage = String(input.openingMessage || "").trim().slice(0, 6000)
  const result = await AiTeamConversation.findOneAndUpdate(
    { userId, systemKey },
    {
      $setOnInsert: {
        collabId: input.collabId,
        origin: { workflowId, sourceType: input.sourceType, sourceId },
        title,
        messages: openingMessage ? [{ role: "assistant", content: openingMessage, metadata: null }] : [],
        unreadCount: openingMessage ? 1 : 0,
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  )
  return result
}
