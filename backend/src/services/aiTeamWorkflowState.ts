import { randomUUID } from "node:crypto"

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

const completedInteractionKinds = new Set([
  "brand_email_sent", "brand_email_batch_sent", "creator_template_change_decision", "manager_confirmation_decision",
])

/** Normalize task operation state from trusted pending-action data. */
export function mergeAiTeamTaskOperationalState(
  prior: Partial<AiTeamTaskOperationalState> | null | undefined,
  input: { action?: unknown; objective?: unknown; metadata?: any; pendingAction?: any; now?: Date } = {},
): AiTeamTaskOperationalState {
  const metadata = input.metadata && typeof input.metadata === "object" ? input.metadata : {}
  const pending = input.pendingAction && typeof input.pendingAction === "object" ? input.pendingAction : {}
  const ids = new Set<string>()
  const addId = (value: unknown) => {
    const id = String(value || "").trim()
    if (/^[a-f\d]{24}$/i.test(id)) ids.add(id)
  }
  for (const value of Array.isArray(prior?.brandIds) ? prior.brandIds : []) addId(value)
  // Normalize legacy singular `brandId` and current plural `brandIds` at the
  // persistence boundary so downstream workflow code has one canonical shape.
  addId(pending.brandId)
  for (const value of Array.isArray(pending.brandIds) ? pending.brandIds : []) addId(value)
  for (const item of Array.isArray(pending.brandSendBatchItems) ? pending.brandSendBatchItems : []) addId(item?.brandId)
  addId(metadata.brandId)
  for (const value of Array.isArray(metadata.brandIds) ? metadata.brandIds : []) addId(value)
  for (const item of Array.isArray(metadata.sentBrands) ? metadata.sentBrands : []) addId(item?.brandId)

  const recipientSource = Array.isArray(pending.brandSendContactEmails) && pending.brandSendContactEmails.length
    ? pending.brandSendContactEmails
    : (Array.isArray(pending.brandSendBatchItems) ? pending.brandSendBatchItems.flatMap((item: any) => item?.eligibleContactEmails || []) : [])
  const recipients: string[] = recipientSource.length
    ? Array.from(new Set<string>(recipientSource.map((value: unknown) => String(value || "").trim().toLowerCase()).filter((value: string) => Boolean(value)))).slice(0, 300)
    : (prior?.recipients || []).map((value: unknown) => String(value || "")).slice(0, 300)
  const kind = String(metadata.kind || "")
  const explicitStage = String(metadata.workflowStage || "").trim().slice(0, 60)
  let stage = explicitStage || String(prior?.stage || "understanding")
  if (kind === "brand_send_clarification") {
    const field = String(metadata.field || "details")
    stage = field === "brand" || field === "brands" ? "brand_selection"
      : field === "goal" ? "objective" : field === "template" ? "writing_mode" : "details"
  } else if (kind === "brand_send_contact_picker") stage = "recipient_selection"
  else if (completedInteractionKinds.has(kind)) stage = "completed"
  else if (kind === "creator_template_change") stage = "confirmation"

  const rawTemplateId = pending.brandSendTemplateId || pending.templateId || metadata.templateId || prior?.templateId || null
  const templateId = /^[a-f\d]{24}$/i.test(String(rawTemplateId || "")) ? String(rawTemplateId) : null
  const hasManualMessage = Boolean(String(pending.brandSendManualBody || "").trim())
  const explicitWritingMode = String(pending.brandSendWritingMode || metadata.writingMode || "")
  const writingMode = ["saved_template", "ai_personalized", "manual", "unspecified"].includes(explicitWritingMode)
    ? explicitWritingMode as AiTeamTaskOperationalState["writingMode"]
    : hasManualMessage ? "manual"
    : templateId || pending.brandSendTemplateName ? "saved_template"
      : prior?.writingMode || "unspecified"
  const objective = String(pending.brandSendGoal || metadata.objective || input.objective || prior?.objective || "").trim().slice(0, 800)
  return {
    stage,
    brandIds: [...ids].slice(0, 300),
    templateId,
    objective,
    writingMode,
    recipients,
    recipientCount: Math.max(recipients.length, Number(pending.brandSendRecipientCount || prior?.recipientCount || 0) || 0),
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
  const domain = inferredDomain === "other" && currentIsWaiting ? String(current?.domain || "other") : inferredDomain
  const sameTask = Boolean(currentIsWaiting && !input.isNewTaskPivot && (!current?.domain || current.domain === domain))
  const taskId = sameTask && current?.taskId ? String(current.taskId) : `task_${randomUUID().replace(/-/g, "").slice(0, 24)}`
  const interactionKind = typeof metadata.kind === "string" ? metadata.kind.slice(0, 60) : null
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
  ])
  let status: AiTeamWorkflowStatus
  const disposition = String(metadata.workflowDisposition || "")
  if (isAiTeamWorkflowCancellation(input.prompt) && !inputKinds.has(interactionKind || "")) status = "cancelled"
  else if (["active", "awaiting_input", "awaiting_confirmation", "completed", "paused"].includes(disposition)) status = disposition as AiTeamWorkflowStatus
  else if ((pendingActionId && metadata.pendingAction?.status === "pending") || confirmationKinds.has(interactionKind || "")) status = "awaiting_confirmation"
  else if (inputKinds.has(interactionKind || "")) status = "awaiting_input"
  else if (input.executionStatus === "failed") status = "failed"
  else if (input.executionStatus === "blocked") status = "blocked"
  else if (input.executionStatus === "partial") status = "active"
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
    interactionKind: status === "awaiting_input" || status === "awaiting_confirmation" ? interactionKind : null,
    pendingActionId: status === "awaiting_input" || status === "awaiting_confirmation" ? pendingActionId : null,
    checkpoint: sameTask && current?.checkpoint ? current.checkpoint : null,
    operationalState: sameTask && current?.operationalState ? current.operationalState : null,
    lastExecutionId: input.executionId || null,
    lastErrorCode: status === "failed" || status === "blocked" ? String(input.errorCode || "ai_execution_failed").slice(0, 100) : null,
    startedAt: sameTask && current?.startedAt ? new Date(current.startedAt) : now,
    updatedAt: now,
    completedAt: status === "completed" || status === "cancelled" || status === "failed" || status === "blocked" ? now : null,
    resumeRequested: false,
    checklist: workflowChecklist(action, status, metadata),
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
