import { getAiTeamWorkflowForManagerAction } from "./aiTeamWorkflowRegistry.js"

export type AiTeamResultSelection = {
  mode: "result" | "all" | "indexes" | "ids"
  collection?: string
  indexes?: number[]
  ids?: string[]
}

export type ResolvedAiTeamConversationResult = {
  ok: true
  reference: string
  kind: string
  workflowTaskId: string | null
  selection: AiTeamResultSelection
  text?: string
  metadata?: Record<string, unknown> | null
  items?: unknown[]
}

export type AiTeamResultResolutionFailure = {
  ok: false
  error: "result_not_found" | "result_type_not_allowed" | "result_collection_not_found" | "result_selection_invalid" | "result_scope_mismatch"
}

const MAX_RESULT_ITEMS = 30

export function acceptedAiTeamResultKinds(action: string): readonly string[] {
  if (["answer", "clarify"].includes(action)) return ["*"]
  return getAiTeamWorkflowForManagerAction(action)?.resultInputs?.map((item) => item.kind) || []
}

function entityId(value: unknown): string {
  if (typeof value === "string") return value
  if (!value || typeof value !== "object" || Array.isArray(value)) return ""
  const row = value as Record<string, unknown>
  for (const key of ["id", "_id", "brandId", "conversationId", "messageId", "templateId", "draftId"]) {
    const candidate = row[key]
    if (typeof candidate === "string" && candidate) return candidate
    if (candidate && typeof candidate === "object" && typeof (candidate as any).toString === "function") {
      const rendered = String(candidate)
      if (rendered && rendered !== "[object Object]") return rendered
    }
  }
  return ""
}

/** Database `$in` queries do not preserve the creator/model-selected order.
 * Reapply the validated resolver ID order before a downstream handler builds
 * a visible list or an ordered batch. */
export function preserveAiTeamResultReferenceOrder<T>(orderedIds: readonly string[], rows: readonly T[], getId: (row: T) => string) {
  const byId = new Map(rows.map((row) => [String(getId(row)), row]))
  return [...new Set(orderedIds.map(String))].flatMap((id) => byId.has(id) ? [byId.get(id)!] : [])
}

function validSelection(selection: AiTeamResultSelection): boolean {
  if (!selection || !["result", "all", "indexes", "ids"].includes(selection.mode)) return false
  if (selection.mode === "result") return !selection.collection && !(selection.indexes?.length) && !(selection.ids?.length)
  if (!selection.collection || selection.collection.length > 80) return false
  if (selection.mode === "all") return !(selection.indexes?.length) && !(selection.ids?.length)
  if (selection.mode === "indexes") return Array.isArray(selection.indexes) && selection.indexes.length > 0 && selection.indexes.length <= MAX_RESULT_ITEMS
    && selection.indexes.every((index) => Number.isInteger(index) && index >= 0) && !(selection.ids?.length)
  return Array.isArray(selection.ids) && selection.ids.length > 0 && selection.ids.length <= MAX_RESULT_ITEMS
    && selection.ids.every((id) => typeof id === "string" && id.length > 0 && id.length <= 120) && !(selection.indexes?.length)
}

export function resolveAiTeamConversationResult(input: {
  conversation: any
  reference: string
  action: string
  selection: AiTeamResultSelection
  expectedUserId?: string
}): ResolvedAiTeamConversationResult | AiTeamResultResolutionFailure {
  const conversation = input.conversation
  const ownerId = String(conversation?.userId || "")
  if (input.expectedUserId && (!conversation?._id || ownerId !== input.expectedUserId)) return { ok: false, error: "result_scope_mismatch" }
  if (!conversation || !Array.isArray(conversation?.messages) || !input.reference || input.reference.length > 80 || !validSelection(input.selection)) {
    return { ok: false, error: "result_selection_invalid" }
  }
  const message: any = conversation.messages.find((item: any, offset: number) =>
    item?.role === "assistant" && String(item?._id || `assistant_message_${offset}`) === input.reference)
  if (!message) return { ok: false, error: "result_not_found" }
  const metadata = message.metadata?.toObject?.() || message.metadata || null
  const kind = typeof metadata?.kind === "string" && metadata.kind ? metadata.kind : "conversation_output"
  const accepted = acceptedAiTeamResultKinds(input.action)
  if (!accepted.includes("*") && !accepted.includes(kind)) return { ok: false, error: "result_type_not_allowed" }
  const selection = input.selection
  const base = {
    ok: true as const,
    reference: input.reference,
    kind,
    workflowTaskId: typeof metadata?.workflowTaskId === "string" ? metadata.workflowTaskId : null,
    selection,
  }
  if (selection.mode === "result") return {
    ...base,
    text: String(message.content || "").slice(0, 6000),
    metadata: metadata && typeof metadata === "object" ? metadata : null,
  }
  const contract = getAiTeamWorkflowForManagerAction(input.action)?.resultInputs?.find((item) => item.kind === kind)
  const rows = metadata && typeof metadata === "object" && Array.isArray(metadata[selection.collection!])
    ? metadata[selection.collection!] as unknown[]
    // Older single-draft messages stored the draft row at metadata root rather
    // than under `drafts`. Keep exact draft IDs selectable across that schema
    // transition without broadening any other result collection.
    : kind === "email_draft_created" && selection.collection === "drafts" && typeof metadata?.draftId === "string"
      ? [metadata] : null
  const collectionAllowed = ["answer", "clarify"].includes(input.action)
    ? Boolean(rows)
    : Boolean(contract?.collections?.includes(selection.collection!))
  if (!collectionAllowed) return { ok: false, error: "result_collection_not_found" }
  if (!rows) return { ok: false, error: "result_collection_not_found" }
  if (rows.length > MAX_RESULT_ITEMS && selection.mode === "all") return { ok: false, error: "result_selection_invalid" }
  let items: unknown[]
  if (selection.mode === "all") items = [...rows]
  else if (selection.mode === "indexes") {
    if (selection.indexes!.some((index) => index >= rows.length)) return { ok: false, error: "result_selection_invalid" }
    items = selection.indexes!.map((index) => rows[index])
  } else {
    const byId = new Map<string, unknown>()
    for (const item of rows) {
      const id = entityId(item)
      if (id) byId.set(id, item)
    }
    if (selection.ids!.some((id) => !byId.has(id))) return { ok: false, error: "result_selection_invalid" }
    items = selection.ids!.map((id) => byId.get(id))
  }
  return { ...base, items }
}

export function summarizeAiTeamResultCollections(metadata: any): Array<{ key: string; itemCount: number; selectableIndexes: number[]; itemIds: string[]; itemIdsTruncated: boolean }> {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return []
  const entries = Object.entries(metadata)
    .filter(([, value]) => Array.isArray(value))
    .slice(0, 8)
  if (["email_draft_created", "email_draft_updated"].includes(String(metadata.kind || ""))
    && !entries.some(([key]) => key === "drafts") && typeof metadata.draftId === "string") entries.push(["drafts", [metadata]])
  return entries.map(([key, value]) => {
      const rows = value as unknown[]
      return {
        key: key.slice(0, 80),
        itemCount: rows.length,
        selectableIndexes: rows.slice(0, MAX_RESULT_ITEMS).map((_, index) => index),
        itemIds: rows.slice(0, 8).map(entityId).filter(Boolean),
        itemIdsTruncated: rows.length > 8,
      }
    })
}


