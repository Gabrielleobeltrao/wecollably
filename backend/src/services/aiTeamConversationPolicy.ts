/**
 * Turn-level conversational policy for Hub.
 *
 * Operational workflow state is useful context, but it is never evidence that
 * the current message is an instruction to continue that workflow. The router
 * labels the current turn, then this policy limits which registered action may
 * run for that intent. Authorization and workflow completion remain owned by
 * the existing Engine and domain handlers.
 */

export type HubTurnIntent = "conversation" | "query" | "execute" | "pending_reply"
export type HubConversationAction =
  | "answer" | "clarify" | "find_brands" | "recommend_brands" | "search_inbox"
  | "inbox_request" | "draft_brand_pitch" | "send_brand_email" | "account_request"
  | "template_request" | "signature_request" | "workflow_request" | "workflow_handoff" | "unsupported"

export type HubConversationalPlan = {
  turnIntent: HubTurnIntent
  action: HubConversationAction
  workflowTaskDecision: "continue_current" | "start_new" | "resume_paused" | "none"
  workflowResumeTaskId: string
  response: string
  responseLanguage: "pt" | "en"
  accountOperation?: string
  templateOperation?: string
  inboxOperation?: string
  [key: string]: unknown
}

export type HubConversationalContext = {
  hasActiveTask: boolean
  hasPendingInteraction: boolean
}

const conversationalActions = new Set<HubConversationAction>(["answer", "clarify", "unsupported"])
const queryActions = new Set<HubConversationAction>([
  "answer", "clarify", "find_brands", "recommend_brands", "search_inbox",
])

function isReadOnlyAction(plan: HubConversationalPlan): boolean {
  if (queryActions.has(plan.action)) return true
  if (plan.action === "account_request") return ["read_profile", "read_plan"].includes(String(plan.accountOperation || ""))
  if (plan.action === "template_request" || plan.action === "signature_request") {
    return ["list", "read", "quota"].includes(String(plan.templateOperation || ""))
  }
  if (plan.action === "inbox_request") {
    return ["search", "read", "list", "summarize", "get"].includes(String(plan.inboxOperation || ""))
  }
  return false
}

function taskDecisionForStandaloneTurn(
  context: HubConversationalContext,
): HubConversationalPlan["workflowTaskDecision"] {
  // Preserve an unfinished task as paused context while making sure the
  // current turn is not scoped to it. With no active task, this remains a
  // standalone conversational turn.
  return context.hasActiveTask ? "start_new" : "none"
}

/** Enforces the router's semantic turn label before any workflow dispatch. */
export function applyHubConversationalPolicy<T extends HubConversationalPlan>(
  input: T,
  context: HubConversationalContext,
): T {
  const plan = { ...input }

  if (plan.turnIntent === "conversation") {
    plan.action = plan.action === "unsupported" ? "unsupported" : "answer"
    plan.workflowTaskDecision = taskDecisionForStandaloneTurn(context)
    plan.workflowResumeTaskId = ""
    return plan
  }

  if (plan.turnIntent === "query") {
    if (!isReadOnlyAction(plan)) {
      plan.action = "answer"
      plan.response = plan.responseLanguage === "pt"
        ? "Posso explicar ou buscar essa informação. Para eu fazer uma alteração ou enviar algo, peça essa ação diretamente."
        : "I can explain or look that up. To make a change or send something, ask me to take that action directly."
    }
    plan.workflowTaskDecision = taskDecisionForStandaloneTurn(context)
    plan.workflowResumeTaskId = ""
    return plan
  }

  if (plan.turnIntent === "pending_reply") {
    if (context.hasPendingInteraction && plan.workflowTaskDecision === "continue_current") return plan
    // A pending reply is meaningful only while a live, server-owned question
    // is open and the router matched this turn to that exact task.
    plan.action = "answer"
    plan.workflowTaskDecision = taskDecisionForStandaloneTurn(context)
    plan.workflowResumeTaskId = ""
    plan.response = plan.responseLanguage === "pt"
      ? "Não há uma pergunta pendente que corresponda a essa resposta. Me diga o que você quer fazer agora."
      : "There isn’t an open question that matches that reply. Tell me what you’d like to do now."
    return plan
  }

  // Explicit execution is routed through the registered action as returned by
  // the planner. The Engine still owns permissions, confirmation and evidence.
  if (plan.action === "answer") {
    plan.action = "clarify"
    if (!plan.response.trim()) {
      plan.response = plan.responseLanguage === "pt"
        ? "O que você quer que eu faça exatamente?"
        : "What would you like me to do exactly?"
    }
  }
  return plan
}

/** User-facing fallback text. Internal error codes and Engine terminology stay server-side. */
export function presentHubOperationalFallback(input: {
  responseLanguage: "pt" | "en"
  disposition: "awaiting_input" | "active" | "failed" | "blocked" | "completed"
  errorCode?: string | null
}): string {
  const pt = input.responseLanguage === "pt"
  if (input.disposition === "awaiting_input") {
    return pt
      ? "Para eu continuar, falta uma informação. Me diga o detalhe que você quer usar e eu sigo daqui."
      : "I need one more detail to continue. Tell me what you’d like me to use, and I’ll pick it up from there."
  }
  if (input.disposition === "active") {
    return pt ? "Ainda estou trabalhando nisso. Vou continuar e aviso quando tiver um resultado." : "I’m still working on this. I’ll continue and share the result when it’s ready."
  }
  if (input.disposition === "blocked") {
    return pt ? "Não consegui seguir com isso por causa de uma restrição da conta. Nenhuma alteração foi feita." : "I couldn’t continue because of an account restriction. No changes were made."
  }
  if (input.disposition === "failed") {
    return pt ? "Não consegui concluir essa solicitação agora. Nenhuma alteração foi confirmada; tente novamente em instantes." : "I couldn’t complete that request right now. No change was confirmed; please try again shortly."
  }
  return pt ? "Não consegui confirmar o resultado dessa solicitação." : "I couldn’t confirm the result of that request."
}
