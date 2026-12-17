export type InboxSelectionOperation = "read" | "reply" | "archive" | "unarchive" | "trash" | "categorize"

function normalizePrompt(prompt: string) {
  return String(prompt || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
}

export function inferInboxSelectionOperation(prompt: string): InboxSelectionOperation {
  const value = normalizePrompt(prompt)
  if (/\b(?:categorize|categorise|categorizar|classificar|aplicar categoria)\b/.test(value)) return "categorize"
  if (/\b(?:unarchive|move back to inbox|desarquivar|tirar do arquivo)\b/.test(value)) return "unarchive"
  if (/\b(?:archive|arquivar)\b/.test(value)) return "archive"
  if (/\b(?:trash|delete|deletar|apagar|excluir|lixeira)\b/.test(value)) return "trash"
  const asksToReply = /\b(?:reply|respond|answer|awnser|anwser|answear|responder|responda|responde|resposta)\b/.test(value)
  const refersToMessage = /\b(?:email|e mail|message|mensagem|conversation|conversa|thread|last|latest|most recent|ultimo|ultima|this|that|it|isso|essa|esse|esta|este|ela|ele)\b/.test(value)
  return asksToReply && refersToMessage ? "reply" : "read"
}

function isImmediateReplyFollowup(prompt: string) {
  const value = normalizePrompt(prompt).replace(/[?!.,;:]+/g, " ").replace(/\s+/g, " ").trim()
  return /\b(?:can|could|would) you (?:please )?(?:reply|respond|answer)\b/.test(value)
    || /\b(?:please|just) (?:reply|respond|answer)\b/.test(value)
    || /^(?:reply|respond|answer)(?: to (?:it|that|this|the email|the message))?$/.test(value)
    || /\b(?:pode|poderia|consegue) (?:me )?(?:responder|responder a ela|responder essa|responder isso)\b/.test(value)
    || /^(?:responde|responda|responder)(?: a ela| isso| essa mensagem| esse email)?$/.test(value)
}

/**
 * Continue an explicit reply request against the thread just opened by the
 * Manager. The target is intentionally short-lived and only comes from the
 * latest persisted assistant preview; callers must still re-check ownership.
 */
export function getRecentInboxReplyTarget(
  messages: Array<{ role?: string; metadata?: any; createdAt?: Date | string | number }>,
  prompt: string,
  nowMs = Date.now(),
  ttlMs = 20 * 60_000,
) {
  if (!isImmediateReplyFollowup(prompt)) return null
  const latest = messages[messages.length - 1]
  if (latest?.role !== "assistant" || latest?.metadata?.kind !== "inbox_thread_preview") return null
  const conversationId = String(latest.metadata?.conversationId || "").trim()
  const createdAt = new Date(latest.createdAt || 0).getTime()
  const ageMs = nowMs - createdAt
  if (!conversationId || !Number.isFinite(createdAt) || ageMs < 0 || ageMs > ttlMs) return null
  return { conversationId }
}
