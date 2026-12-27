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
  if (isAiTeamWorkflowCancellation(input.prompt) && !inputKinds.has(interactionKind || "")) status = "cancelled"
  else if ((pendingActionId && metadata.pendingAction?.status === "pending") || confirmationKinds.has(interactionKind || "")) status = "awaiting_confirmation"
  else if (inputKinds.has(interactionKind || "")) status = "awaiting_input"
  else if (input.executionStatus === "failed") status = "failed"
  else if (input.executionStatus === "blocked") status = "blocked"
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
    if (key && value) decisions.set(key, { key, value })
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
    objective: cleanSummary(sameTaskProposal?.objective || sameTaskPrior?.objective || workflow.objective),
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
    status: workflow.status === "completed" || workflow.status === "cancelled" || workflow.status === "failed" || workflow.status === "blocked" || workflow.status === "superseded"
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
    nextStep: String(sameTaskMemory?.nextStep || (awaiting ? "Resolve the current question or confirmation, then continue this task." : workflow.status === "active" ? "Continue the current task." : "")).slice(0, 240),
  }
}
