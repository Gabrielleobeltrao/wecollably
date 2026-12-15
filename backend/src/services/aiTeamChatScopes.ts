export const AI_TEAM_CHAT_SCOPES = {
  "creator-writing-manager": {
    name: "Lia",
    title: "Brand outreach",
    description: "Find brands, prepare pitches, and send only through the existing permission and confirmation checks.",
    actions: ["answer", "clarify", "find_brands", "draft_brand_pitch", "send_brand_email", "unsupported"],
  },
  "brand-intelligence-manager": {
    name: "Clara",
    title: "Brand research",
    description: "Search the brand directory and research brands. This chat does not send outreach.",
    actions: ["answer", "clarify", "find_brands", "unsupported"],
  },
  "follow-up-operations-manager": {
    name: "Renan",
    title: "Follow-ups",
    description: "Find eligible follow-up threads and prepare replies. Sending stays behind the existing checks.",
    actions: ["answer", "clarify", "inbox_request", "unsupported"],
  },
  "inbox-classifier": {
    name: "Bia",
    title: "Inbox organization",
    description: "Search, read, and categorize inbox conversations. This chat cannot send or delete email.",
    actions: ["answer", "clarify", "index_inbox", "search_inbox", "inbox_request", "unsupported"],
  },
} as const

export type AiTeamChatScopeId = keyof typeof AI_TEAM_CHAT_SCOPES
export type AiTeamChatAction = string

export function isAiTeamChatScopeId(value: unknown): value is AiTeamChatScopeId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(AI_TEAM_CHAT_SCOPES, value)
}

export function aiTeamChatScopeAllowsAction(scopeId: string | null | undefined, action: AiTeamChatAction) {
  if (!scopeId) return true
  if (!isAiTeamChatScopeId(scopeId)) return false
  return (AI_TEAM_CHAT_SCOPES[scopeId].actions as readonly string[]).includes(action)
}

export function aiTeamChatScopeAllowsInboxOperation(scopeId: string | null | undefined, operation: string, draftPurpose?: string | null) {
  if (!scopeId) return true
  if (scopeId === "follow-up-operations-manager") return operation === "reply" && (!draftPurpose || ["followup", "opened_noreply"].includes(String(draftPurpose)))
  if (scopeId === "inbox-classifier") return operation === "read" || operation === "categorize"
  return false
}

export function aiTeamChatScopeAllowsPendingAction(scopeId: string | null | undefined, action: { type?: string; inboxOperation?: string; inboxDraftPurpose?: string } | null | undefined) {
  if (!scopeId) return true
  if (!action) return false
  if (scopeId === "creator-writing-manager") return ["brand_email_send", "brand_email_batch_send"].includes(String(action.type || ""))
  if (scopeId === "follow-up-operations-manager") return action.type === "inbox_action" && action.inboxOperation === "reply" && ["followup", "opened_noreply"].includes(String(action.inboxDraftPurpose || ""))
  if (scopeId === "inbox-classifier") return action.type === "inbox_action" && action.inboxOperation === "categorize"
  return false
}
