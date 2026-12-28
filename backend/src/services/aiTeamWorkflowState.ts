import { randomUUID } from "node:crypto"
import { getAiTeamWorkflowDefinition, getAiTeamWorkflowForManagerAction } from "./aiTeamWorkflowRegistry.js"

export type AiTeamWorkflowStatus =
  | "active"
  | "awaiting_input"
  | "awaiting_confirmation"
  | "paused"
  | "completed"
  | "cancelled"
  | "failed"
  | "blocked"
  | "superseded"

export type AiTeamActiveWorkflow = {
  taskId: string
  version: number
  status: AiTeamWorkflowStatus
  domain: string
  action: string
  objective: string
  interactionKind: string | null
  pendingActionId: string | null
  checkpoint?: AiTeamTaskCheckpoint | null
  operationalState?: AiTeamTaskOperationalState | null
  lastExecutionId: unknown
  lastErrorCode: string | null
  startedAt: Date
  updatedAt: Date
  completedAt: Date | null
  resumeRequested?: boolean
  checklist?: Array<{ key: string; label: string; state: "pending" | "current" | "complete" }>
}

export type AiTeamTaskCheckpoint = {
  taskId: string
  objective: string
  decisions: Array<{ key: string; value: string }>
  openQuestions: Array<{ key: string; question: string }>
  nextStep: string
  updatedAt: Date
}

export type AiTeamTaskOperationalState = {
  /** Hard tenant for operational selections; state is never reused across tasks. */
  taskId?: string | null
  stage: string
  brandIds: string[]
  templateId: string | null
  objective: string
  writingMode: "unspecified" | "saved_template" | "ai_personalized" | "manual"
  /** Server-only values; never copy this into model context or API DTOs. */
  recipients: string[]
  recipientCount: number
  updatedAt: Date
}

export type AiTeamSelectionChange<T> = { mode: "replace" | "add" | "remove"; values: T[] }

function cleanObjectIds(values: unknown): string[] {
  const source = Array.isArray(values) ? values : values == null ? [] : [values]
  return [...new Set(source.map((value) => String(value || "").trim()).filter((id) => /^[a-f\d]{24}$/i.test(id)))].slice(0, 300)
}

function applySelectionChange<T>(prior: T[], change: AiTeamSelectionChange<T> | undefined, normalize: (value: unknown) => T[]) {
  if (!change) return prior
  const values = normalize(change.values)
  if (change.mode === "replace") return values
  const priorSet = new Set(prior.map(String))
  if (change.mode === "add") return [...prior, ...values.filter((value) => !priorSet.has(String(value)))].slice(0, 300)
  const removed = new Set(values.map(String))
  return prior.filter((value) => !removed.has(String(value)))
}

const completedInteractionKinds = new Set([
  "brand_email_sent", "brand_email_batch_sent", "creator_template_change_decision", "manager_confirmation_decision",
])

/** Normalize task operation state from trusted pending-action data. */
export function mergeAiTeamTaskOperationalState(
  prior: Partial<AiTeamTaskOperationalState> | null | undefined,
  input: {
    taskId?: unknown
    action?: unknown; objective?: unknown; metadata?: any; pendingAction?: any; now?: Date
    brandIdsChange?: AiTeamSelectionChange<string>; templateIdChange?: { mode: "replace" | "remove"; value?: string | null }
    recipientsChange?: AiTeamSelectionChange<string>
  } = {},
): AiTeamTaskOperationalState {
  const metadata = input.metadata && typeof input.metadata === "object" ? input.metadata : {}
  const pending = input.pendingAction && typeof input.pendingAction === "object" ? input.pendingAction : {}
  const taskId = String(input.taskId || "").trim().slice(0, 48) || null
  // Legacy state may not have a taskId yet. Once tagged, a mismatch is a hard
  // boundary: do not carry even one selection or recipient into the new task.
  // When the caller identifies a task, only an exactly matching tagged state
  // is reusable. Untagged legacy state has no trustworthy ownership boundary
  // and must be dropped on the first tagged transition.
  const sameTaskPrior = taskId
    ? prior?.taskId && String(prior.taskId) === taskId ? prior : null
    : prior
  // A newly resolved task replaces the previous task's selection. Within the
  // same task, an explicit change can add/remove; otherwise the newest trusted
  // pending action or result is canonical. This prevents stale brandIds from
  // surviving a replacement while keeping legacy singular `brandId` support.
  const pendingHasBrandSelection = Object.prototype.hasOwnProperty.call(pending, "brandId")
    || Object.prototype.hasOwnProperty.call(pending, "brandIds")
    || Object.prototype.hasOwnProperty.call(pending, "brandSendBrandIds")
    || Object.prototype.hasOwnProperty.call(pending, "brandSendBatchItems")
  const metadataHasBrandSelection = Object.prototype.hasOwnProperty.call(metadata, "brandId")
    || Object.prototype.hasOwnProperty.call(metadata, "brandIds")
    || Object.prototype.hasOwnProperty.call(metadata, "sentBrands")
  const pendingBrandIds = cleanObjectIds([
    pending.brandId,
    ...(Array.isArray(pending.brandIds) ? pending.brandIds : []),
    ...(Array.isArray(pending.brandSendBrandIds) ? pending.brandSendBrandIds : []),
    ...(Array.isArray(pending.brandSendBatchItems) ? pending.brandSendBatchItems.map((item: any) => item?.brandId) : []),
  ])
  const metadataBrandIds = cleanObjectIds([
    metadata.brandId,
    ...(Array.isArray(metadata.brandIds) ? metadata.brandIds : []),
    ...(Array.isArray(metadata.sentBrands) ? metadata.sentBrands.map((item: any) => item?.brandId) : []),
  ])
  // Prefer the durable pending action over response metadata. Combining both
  // can resurrect an old selection after a user replaces or removes a brand.
  const incomingBrandIds = pendingHasBrandSelection ? pendingBrandIds : metadataBrandIds
  let brandIds = Array.isArray(sameTaskPrior?.brandIds) ? cleanObjectIds(sameTaskPrior.brandIds) : []
  if (input.brandIdsChange) brandIds = applySelectionChange(brandIds, input.brandIdsChange, cleanObjectIds)
  else if (pendingHasBrandSelection || metadataHasBrandSelection) brandIds = incomingBrandIds

  const recipientSource = Object.prototype.hasOwnProperty.call(pending, "brandSendContactEmails")
    ? pending.brandSendContactEmails
    : (Array.isArray(pending.brandSendBatchItems) ? pending.brandSendBatchItems.flatMap((item: any) => item?.eligibleContactEmails || []) : undefined)
  const normalizeRecipients = (values: unknown): string[] => {
    const source = Array.isArray(values) ? values : values == null ? [] : [values]
    return [...new Set(source.map((value) => String(value || "").trim().toLowerCase()).filter(Boolean))].slice(0, 300)
  }
  const recipients: string[] = input.recipientsChange
    ? applySelectionChange(normalizeRecipients(sameTaskPrior?.recipients), input.recipientsChange, normalizeRecipients)
    : recipientSource !== undefined ? normalizeRecipients(recipientSource)
    : normalizeRecipients(sameTaskPrior?.recipients)
  const kind = String(metadata.kind || "")
  const explicitStage = String(metadata.workflowStage || "").trim().slice(0, 60)
  let stage = explicitStage || String(sameTaskPrior?.stage || "understanding")
  if (kind === "brand_send_clarification") {
    const field = String(metadata.field || "details") === "brands" ? "brand" : String(metadata.field || "details")
    stage = field === "brand" ? "brand_selection"
      : field === "goal" ? "objective" : field === "template" ? "writing_mode" : "details"
  } else if (kind === "brand_send_contact_picker") stage = "recipient_selection"
  else if (completedInteractionKinds.has(kind)) stage = "completed"
  else if (kind === "creator_template_change") stage = "confirmation"

  const pendingHasTemplate = Object.prototype.hasOwnProperty.call(pending, "brandSendTemplateId") || Object.prototype.hasOwnProperty.call(pending, "templateId")
  const metadataHasTemplate = Object.prototype.hasOwnProperty.call(metadata, "templateId")
  const rawTemplateId = input.templateIdChange
    ? input.templateIdChange.mode === "remove" ? null : input.templateIdChange.value
    : pendingHasTemplate ? (Object.prototype.hasOwnProperty.call(pending, "brandSendTemplateId") ? pending.brandSendTemplateId : pending.templateId)
      : metadataHasTemplate ? metadata.templateId
        : sameTaskPrior?.templateId || null
  const templateId = /^[a-f\d]{24}$/i.test(String(rawTemplateId || "")) ? String(rawTemplateId) : null
  const hasManualMessage = Boolean(String(pending.brandSendManualBody || "").trim())
  const explicitWritingMode = String(pending.brandSendWritingMode ?? metadata.writingMode ?? "")
  const writingMode = ["saved_template", "ai_personalized", "manual", "unspecified"].includes(explicitWritingMode)
    ? explicitWritingMode as AiTeamTaskOperationalState["writingMode"]
    : input.templateIdChange?.mode === "remove" ? "unspecified"
    : hasManualMessage ? "manual"
    : pendingHasTemplate || metadataHasTemplate ? templateId ? "saved_template" : "unspecified"
    : templateId || pending.brandSendTemplateName ? "saved_template"
      : sameTaskPrior?.writingMode || "unspecified"
  const objective = String(pending.brandSendGoal || metadata.objective || input.objective || sameTaskPrior?.objective || "").trim().slice(0, 800)
  return {
    taskId: taskId || sameTaskPrior?.taskId || null,
    stage,
    brandIds,
    templateId,
    objective,
    writingMode,
    recipients,
    recipientCount: Math.max(recipients.length, Number(pending.brandSendRecipientCount || (recipientSource !== undefined || input.recipientsChange ? 0 : sameTaskPrior?.recipientCount) || 0) || 0),
    updatedAt: input.now || new Date(),
  }
}

/** Resume task context while dropping expired execution authority. */
export function restorePausedAiTeamWorkflow(
  savedTask: Partial<AiTeamActiveWorkflow>,
  pendingActionValid: boolean,
  now = new Date(),
): Partial<AiTeamActiveWorkflow> {
  const expiredConfirmation = Boolean(savedTask.pendingActionId && !pendingActionValid)
  return {
    ...savedTask,
    status: savedTask.pendingActionId && pendingActionValid
      ? "awaiting_confirmation"
      : savedTask.interactionKind && !expiredConfirmation ? "awaiting_input" : "active",
    pendingActionId: expiredConfirmation ? null : savedTask.pendingActionId || null,
    interactionKind: expiredConfirmation ? null : savedTask.interactionKind || null,
    operationalState: expiredConfirmation
      ? { ...(savedTask.operationalState || {}), stage: "confirmation_recreate", updatedAt: now } as AiTeamTaskOperationalState
      : savedTask.operationalState || null,
    resumeRequested: true,
    updatedAt: now,
  }
}

export function workflowChecklist(action: unknown, status: AiTeamWorkflowStatus, metadata: any = {}) {
  const normalizedAction = String(action || "").toLowerCase()
  const interactionKind = String(metadata?.kind || "")
  let stages: Array<{ key: string; label: string }>
  if (/send_brand_email|draft_brand_pitch|find_brands|brand/.test(normalizedAction)) {
    stages = [
      { key: "scope", label: "Choose brands and goal" },
      { key: "message", label: "Choose or write the message" },
      { key: "recipients", label: "Choose recipients" },
      { key: "confirmation", label: "Review and confirm sending" },
    ]
  } else if (/template|signature/.test(normalizedAction)) {
    stages = [
      { key: "operation", label: "Choose template action and type" },
      { key: "content", label: "Prepare the content" },
      { key: "review", label: "Review the proposed changes" },
      { key: "confirmation", label: "Confirm saving" },
    ]
  } else {
    stages = [
      { key: "goal", label: "Understand the goal" },
      { key: "details", label: "Gather required details" },
      { key: "review", label: "Review any proposed action" },
      { key: "finish", label: "Complete the request" },
    ]
  }

  if (status === "completed") return stages.map((stage) => ({ ...stage, state: "complete" as const }))
  if (["cancelled", "failed", "blocked", "superseded"].includes(status)) {
    return stages.map((stage) => ({ ...stage, state: "pending" as const }))
  }

  let currentKey = "details"
  if (interactionKind === "brand_send_clarification") {
    const field = String(metadata?.field || "")
    currentKey = field === "template" ? "message" : field === "brand" || field === "goal" ? "scope" : "recipients"
  } else if (interactionKind === "text_choice") currentKey = /brand|send/.test(normalizedAction) ? "message" : /template|signature/.test(normalizedAction) ? "operation" : "details"
  else if (interactionKind === "brand_send_contact_picker") currentKey = "recipients"
  else if (interactionKind === "creator_template_change" || interactionKind === "pending_template_change") currentKey = "confirmation"
  else if (interactionKind) currentKey = "details"
  else if (status === "awaiting_confirmation") currentKey = "confirmation"
  else currentKey = "finish"

  const currentIndex = Math.max(0, stages.findIndex((stage) => stage.key === currentKey))
  return stages.map((stage, index) => ({ ...stage, state: index < currentIndex ? "complete" as const : index === currentIndex ? "current" as const : "pending" as const }))
}

function cleanSummary(value: unknown, limit = 400) {
  return String(value || "")
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email]")
    .replace(/\b(?:\+?\d[\d ().-]{7,}\d)\b/g, "[phone]")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, limit)
}

export function aiTeamWorkflowDomain(action: unknown) {
  const value = String(action || "").toLowerCase()
  if (/brand|pitch|outreach/.test(value)) return "brand_outreach"
  if (/inbox|reply|compose|categor/.test(value)) return "inbox"
  if (/template|signature/.test(value)) return "templates"
  if (/account|profile|username|affiliate/.test(value)) return "account"
  if (/workflow|automation/.test(value)) return "workflows"
  if (/campaign|offer|pr/.test(value)) return "campaigns"
  return value ? "other" : "other"
}

export function isAiTeamWorkflowCancellation(value: unknown) {
  const normalized = String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()
  return /^(?:cancel|cancelar|cancela|pare|parar|stop|never mind|nevermind|deixa pra la|esquece)(?:\s+(?:isso|esse envio|essa tarefa|o envio|a tarefa))?[.! ]*$/.test(normalized)
}

export function transitionAiTeamWorkflow(input: {
  current?: Partial<AiTeamActiveWorkflow> | null
  prompt: string
  action?: string | null
  executionStatus: string
  executionId?: unknown
  errorCode?: string | null
  metadata?: any
  isNewTaskPivot?: boolean
  resumeTask?: Partial<AiTeamActiveWorkflow> | null
  now?: Date
}): { workflow: AiTeamActiveWorkflow; transition: string } {
  const now = input.now || new Date()
  const metadata = input.metadata && typeof input.metadata === "object" ? input.metadata : {}
  const action = String(input.action || "").slice(0, 80)
  const inferredDomain = aiTeamWorkflowDomain(action)
  const current = input.resumeTask || input.current || null
  const declaredWorkflow = (() => {
    try {
      return metadata.workflowId
        ? getAiTeamWorkflowDefinition(String(metadata.workflowId))
        : typeof metadata.workflowDomain === "string"
          ? null
          : getAiTeamWorkflowForManagerAction(action)
    } catch { return null }
  })()
  const currentIsWaiting = current?.status === "awaiting_input"
    || current?.status === "awaiting_confirmation"
    || current?.status === "active"
    // A failed or blocked attempt is not proof that the user's task is done.
    // Keep its checkpoint available for a retry or a follow-up explanation.
    || (current?.status === "failed" || current?.status === "blocked")
      && current?.operationalState?.stage !== "completed"
    // A paused workflow only becomes the current task when the router chose
    // resume_paused. In that explicit path, retain its task ID and checkpoint.
    || Boolean(input.resumeTask && current?.status === "paused")
  // Domain handlers may ask a generic follow-up (for example, “which one?”).
  // Keep that clarification attached to the workflow that asked it instead
  // of reclassifying the wording as a new account task.
  const declaredDomain = (typeof metadata.workflowDomain === "string"
    ? metadata.workflowDomain.trim().slice(0, 60)
    : "") || declaredWorkflow?.domain || ""
  const domain = declaredDomain || (inferredDomain === "other" && currentIsWaiting
    ? String(current?.domain || "other")
    : inferredDomain)
  const sameTask = Boolean(currentIsWaiting && !input.isNewTaskPivot && (!current?.domain || current.domain === domain))
  const taskId = sameTask && current?.taskId ? String(current.taskId) : `task_${randomUUID().replace(/-/g, "").slice(0, 24)}`
  const declaredInteractionKind = typeof metadata.kind === "string" ? metadata.kind.slice(0, 60) : null
  const interactionKind = declaredInteractionKind
    || (sameTask && currentIsWaiting ? String(current?.interactionKind || "").slice(0, 60) || null : null)
  const pendingActionId = String(metadata.pendingAction?.actionId || metadata.pendingActionId
    || (sameTask ? current?.pendingActionId : "") || "").slice(0, 48) || null
  const confirmationKinds = new Set([
    "pending_username_change",
    "pending_affiliate_support_change",
    "pending_template_change",
    "creator_template_change",
    "workflow_settings_review",
    "workflow_settings_change",
    "inbox_action",
  ])
  const inputKinds = new Set([
    "text_choice",
    "brand_send_contact_picker",
    "brand_send_clarification",
    "brand_search_results",
    "inbox_reply_clarification",
    "inbox_compose_clarification",
    "inbox_category_picker",
    "inbox_search_results",
    "inbox_conversation_picker",
    "inbox_thread_preview",
    "account_request_clarification",
    "manager_action_clarification",
  ])
  let status: AiTeamWorkflowStatus
  const disposition = String(metadata.workflowDisposition || "")
  if (isAiTeamWorkflowCancellation(input.prompt) && !inputKinds.has(declaredInteractionKind || "")) status = "cancelled"
  else if (input.executionStatus === "failed") status = "failed"
  else if (input.executionStatus === "blocked") status = "blocked"
  else if (["active", "awaiting_input", "awaiting_confirmation", "paused"].includes(disposition)) status = disposition as AiTeamWorkflowStatus
  // A parallel answer can have no workflow metadata of its own. Keep the
  // active task's waiting state in that case; a completed side turn must not
  // silently downgrade an outstanding confirmation to a generic input wait.
  else if (sameTask && !declaredInteractionKind
    && ["answer", "clarify"].includes(action)
    && (current?.status === "awaiting_input" || current?.status === "awaiting_confirmation")) status = current.status
  else if ((pendingActionId && metadata.pendingAction?.status === "pending") || confirmationKinds.has(interactionKind || "")) status = "awaiting_confirmation"
  else if (inputKinds.has(interactionKind || "")) status = "awaiting_input"
  // A partial execution can keep an explicit outstanding interaction, but it
  // can never be considered terminal merely because one substep succeeded.
  else if (input.executionStatus === "partial") status = "active"
  else if (disposition === "completed") status = "completed"
  else if (completedInteractionKinds.has(interactionKind || "")) status = "completed"
  // A successful turn does not prove that the multi-step user task finished.
  // Preserve an open operational stage across side questions and non-terminal
  // answers; only explicit terminal results close it.
  else if (sameTask && current?.operationalState?.stage && current.operationalState.stage !== "completed"
    && (action === "answer" || action === "clarify" || action === String(current.action || ""))) status = current.status || "active"
  else status = "completed"

  const objective = sameTask && current?.objective
    ? cleanSummary(current.objective)
    : cleanSummary(input.prompt)
  const workflow: AiTeamActiveWorkflow = {
    taskId,
    version: Math.max(0, Number(current?.version) || 0) + 1,
    status,
    domain,
    action,
    objective,
    interactionKind: status === "awaiting_input" || status === "awaiting_confirmation"
      ? interactionKind
      : status === "active" && sameTask && currentIsWaiting ? interactionKind : null,
    pendingActionId: status === "awaiting_input" || status === "awaiting_confirmation"
      ? pendingActionId
      : status === "active" && sameTask && currentIsWaiting ? pendingActionId : null,
    checkpoint: sameTask && current?.checkpoint ? current.checkpoint : null,
    operationalState: sameTask && current?.operationalState ? current.operationalState : null,
    lastExecutionId: input.executionId || null,
    lastErrorCode: status === "failed" || status === "blocked" ? String(input.errorCode || "ai_execution_failed").slice(0, 100) : null,
    startedAt: sameTask && current?.startedAt ? new Date(current.startedAt) : now,
    updatedAt: now,
    completedAt: status === "completed" || status === "cancelled" || status === "failed" || status === "blocked" ? now : null,
    resumeRequested: false,
    checklist: declaredWorkflow && Array.isArray(metadata.workflowChecklist)
      ? metadata.workflowChecklist.slice(0, 12).flatMap((item: any) => {
        const key = String(item?.key || "").trim().slice(0, 80)
        const label = cleanSummary(item?.label, 100)
        const state = item?.state
        return declaredWorkflow.steps.some((step) => step.id === key) && key && label && ["pending", "current", "complete"].includes(state)
          ? [{ key, label, state }]
          : []
      })
      : workflowChecklist(action, status, metadata),
  }
  const transition = sameTask
    ? `${String(current?.status || "active")}->${status}`
    : input.isNewTaskPivot && currentIsWaiting
      ? `superseded->${status}`
      : `started->${status}`
  return { workflow, transition }
}

/**
 * Builds the durable conversational checkpoint for the selected task. The
 * model may suggest a summary, but this checkpoint never grants permission;
 * pendingActions remain the only source of write/send authorization.
 */
export function buildAiTeamTaskCheckpoint(
  workflow: Partial<AiTeamActiveWorkflow> | null | undefined,
  proposedMemory?: Record<string, any> | null,
  priorCheckpoint?: Partial<AiTeamTaskCheckpoint> | null,
  now = new Date(),
  explicitDecisionUpdates: string[] = [],
): AiTeamTaskCheckpoint | null {
  if (!workflow?.taskId || !workflow.objective) return null
  const sameTaskProposal = proposedMemory
    && (!proposedMemory.taskId || String(proposedMemory.taskId) === String(workflow.taskId))
    ? proposedMemory
    : null
  const sameTaskPrior = priorCheckpoint && String(priorCheckpoint.taskId || "") === String(workflow.taskId)
    ? priorCheckpoint
    : null
  const decisions = new Map<string, { key: string; value: string }>()
  for (const item of Array.isArray(sameTaskPrior?.decisions) ? sameTaskPrior.decisions : []) {
    const key = String(item?.key || "").trim().slice(0, 60)
    const value = String(item?.value || "").trim().slice(0, 180)
    if (key && value) decisions.set(key, { key, value })
  }
  for (const item of Array.isArray(sameTaskProposal?.decisions) ? sameTaskProposal.decisions : []) {
    const key = String(item?.key || "").trim().slice(0, 60)
    const value = String(item?.value || "").trim().slice(0, 180)
    if (key && value && (!decisions.has(key) || explicitDecisionUpdates.includes(key))) decisions.set(key, { key, value })
  }
  const proposedQuestions = Array.isArray(sameTaskProposal?.openQuestions) ? sameTaskProposal.openQuestions : []
  const priorQuestions = Array.isArray(sameTaskPrior?.openQuestions) ? sameTaskPrior.openQuestions : []
  // An explicit [] means the model considers every prior question resolved.
  // Preserve old questions only when this turn omitted the field entirely.
  const questionSource = Array.isArray(sameTaskProposal?.openQuestions) ? proposedQuestions : priorQuestions
  const openQuestions = questionSource.slice(-5).flatMap((item: any) => {
    const key = String(item?.key || "").trim().slice(0, 60)
    const question = cleanSummary(item?.question, 240)
    return key && question ? [{ key, question }] : []
  })
  return {
    taskId: String(workflow.taskId).slice(0, 48),
    objective: cleanSummary(
      sameTaskPrior?.objective && !explicitDecisionUpdates.includes("objective")
        ? sameTaskPrior.objective
        : sameTaskProposal?.objective || sameTaskPrior?.objective || workflow.objective,
    ),
    decisions: [...decisions.values()].slice(-8),
    openQuestions,
    nextStep: String(sameTaskProposal?.nextStep || sameTaskPrior?.nextStep || "").replace(/[\r\n\t]+/g, " ").trim().slice(0, 240),
    updatedAt: now,
  }
}

export function aiTeamWorkflowMemory(
  workflow: Partial<AiTeamActiveWorkflow> | null | undefined,
  savedMemory?: Record<string, any> | null,
) {
  if (!workflow || !workflow.objective) return null
  const awaiting = workflow.status === "awaiting_input" || workflow.status === "awaiting_confirmation"
  const canonical = workflow.checkpoint && String(workflow.checkpoint.taskId || "") === String(workflow.taskId)
    ? workflow.checkpoint
    : null
  const sameTaskMemory = canonical || (savedMemory && (!savedMemory.taskId || String(savedMemory.taskId) === String(workflow.taskId)) ? savedMemory : null)
  return {
    taskId: String(workflow.taskId || "").slice(0, 48) || null,
    // Failed/blocked describes the last execution attempt, not the task's
    // conversational lifecycle. Keep that distinction so the Hub can recover
    // the same task instead of rendering its memory as completed.
    status: workflow.status === "completed" || workflow.status === "cancelled" || workflow.status === "superseded"
      ? "completed" as const
      : awaiting ? "awaiting_user" as const : "active" as const,
    domain: String(workflow.domain || "other").slice(0, 40),
    objective: cleanSummary(sameTaskMemory?.objective || workflow.objective),
    decisions: Array.isArray(sameTaskMemory?.decisions) ? sameTaskMemory.decisions.slice(-8) : [],
    openQuestions: Array.isArray(sameTaskMemory?.openQuestions) && sameTaskMemory.openQuestions.length
      ? sameTaskMemory.openQuestions.slice(-5)
      : awaiting && workflow.interactionKind
        ? [{ key: String(workflow.interactionKind).replace(/[^a-z0-9_]/gi, "_").slice(0, 60), question: "Continue the pending workflow using the latest user response." }]
      : [],
    nextStep: String(sameTaskMemory?.nextStep || (awaiting
      ? "Resolve the current question or confirmation, then continue this task."
      : ["active", "failed", "blocked"].includes(String(workflow.status))
        ? "Continue or retry the current task after addressing the last execution result."
        : "")).slice(0, 240),
  }
}
