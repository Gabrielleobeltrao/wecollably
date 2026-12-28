/**
 * Server-owned catalog for Hub workflows. This describes orchestration
 * contracts only: domain handlers and tools remain the source of business
 * rules, authorization, persistence, and side effects.
 */
export type AiTeamWorkflowStepDefinition = {
  id: string
  permission: string
  kind: "tool" | "specialist" | "handler"
  /** Explicit deterministic continuations. Empty means this step is terminal. */
  next: readonly string[]
}

export type AiTeamWorkflowDefinition = {
  id: string
  domain: string
  intent: string
  description: string
  inputs: readonly string[]
  steps: readonly AiTeamWorkflowStepDefinition[]
  completion: readonly ("tool_result" | "user_input" | "user_confirmation" | "explicit_terminal")[]
}

const definition = (value: AiTeamWorkflowDefinition): AiTeamWorkflowDefinition => Object.freeze({
  ...value,
  inputs: Object.freeze([...value.inputs]),
  steps: Object.freeze(value.steps.map((step) => Object.freeze({ ...step, next: Object.freeze([...step.next]) }))),
  completion: Object.freeze([...value.completion]),
})

const catalog: AiTeamWorkflowDefinition[] = [
  definition({ id: "creator.bio.draft", domain: "creator_profile", intent: "draft_bio", description: "Read allowlisted profile facts, ask Profile Bio Writer for a draft, then wait for creator approval.", inputs: ["objective", "writingMode"], steps: [
    { id: "read_creator_profile_for_bio", permission: "creator.profile.read", kind: "tool", next: ["write_profile_bio"] },
    { id: "write_profile_bio", permission: "creator.profile.bio.draft", kind: "specialist", next: [] },
  ], completion: ["user_confirmation"] }),
  definition({ id: "creator.bio.apply", domain: "creator_profile", intent: "apply_approved_bio", description: "Apply only the exact bio value explicitly approved by the creator, through the existing account handler validation.", inputs: ["approvedBio"], steps: [
    { id: "creator_account_workflow", permission: "creator.account_request", kind: "handler", next: [] },
  ], completion: ["tool_result"] }),
  definition({ id: "creator.brand.recommendations", domain: "brand_directory", intent: "find_brands", description: "Search visible brand records from explicit terms/tags and return results for user selection.", inputs: ["searchTerms", "brandCategories", "excludePreviouslyContacted", "resultLimit"], steps: [
    { id: "search_brand_directory", permission: "creator.brand_search", kind: "tool", next: [] },
  ], completion: ["user_input", "explicit_terminal"] }),
  definition({ id: "creator.brand.pitch_draft", domain: "brand_outreach", intent: "draft_brand_pitch", description: "Run the existing brand-scoped draft handler, which checks brand/contact eligibility, loads scoped facts, invokes Pitch Writer, and persists an unsent draft.", inputs: ["brandId", "objective", "writingMode"], steps: [
    { id: "creator_brand_pitch_draft_workflow", permission: "brand_pitch_draft", kind: "handler", next: [] },
  ], completion: ["user_input", "tool_result"] }),
  definition({ id: "creator.brand.outreach", domain: "brand_outreach", intent: "send_brand_email", description: "Use the existing reviewed outreach handler; it owns eligibility, recipient selection, confirmation, quota, and persistent idempotency.", inputs: ["brandIds", "templateId", "objective", "writingMode", "recipients"], steps: [
    { id: "creator_brand_outreach_workflow", permission: "brand_chat_send", kind: "handler", next: [] },
  ], completion: ["user_input", "user_confirmation", "tool_result"] }),
  definition({ id: "creator.brand.outreach.resume", domain: "brand_outreach", intent: "resume_brand_email", description: "Validate the task and pending action before resuming the existing outreach handler.", inputs: ["taskId", "pendingActionId", "brandIds", "templateId", "objective", "writingMode", "recipients"], steps: [
    { id: "validate_outreach_context", permission: "brand_chat_send", kind: "tool", next: ["resume_brand_outreach"] },
    { id: "resume_brand_outreach", permission: "brand_chat_send", kind: "handler", next: [] },
  ], completion: ["user_input", "user_confirmation", "tool_result"] }),
  definition({ id: "creator.account", domain: "creator_account", intent: "account_request", description: "Delegate account/profile operations to existing Creator Account Manager and server tools.", inputs: ["objective", "operation", "exactValues"], steps: [{ id: "creator_account_workflow", permission: "creator.account_request", kind: "handler", next: [] }], completion: ["user_input", "user_confirmation", "tool_result"] }),
  definition({ id: "creator.templates", domain: "creator_templates", intent: "template_request", description: "Use existing template manager and template services.", inputs: ["objective", "templateType", "templateId"], steps: [{ id: "creator_template_workflow", permission: "creator.template_request", kind: "handler", next: [] }], completion: ["user_input", "user_confirmation", "tool_result"] }),
  definition({ id: "creator.workflow_settings", domain: "creator_workflow_settings", intent: "workflow_request", description: "Propose workflow settings through the existing validated workflow service.", inputs: ["objective", "workflowSettings"], steps: [{ id: "creator_workflow_settings", permission: "creator.workflow_settings", kind: "handler", next: [] }], completion: ["user_input", "user_confirmation", "tool_result"] }),
  definition({ id: "creator.inbox", domain: "creator_inbox", intent: "inbox_request", description: "Use existing inbox operations and their permission checks.", inputs: ["objective", "operation", "conversationId"], steps: [{ id: "creator_inbox_workflow", permission: "creator.inbox_request", kind: "handler", next: [] }], completion: ["user_input", "user_confirmation", "tool_result"] }),
  definition({ id: "creator.inbox.search", domain: "creator_inbox", intent: "search_inbox", description: "Search the account-scoped inbox through the existing Max/consent guarded handler.", inputs: ["searchTerms", "coverage"], steps: [{ id: "creator_inbox_search_workflow", permission: "creator.inbox.search", kind: "handler", next: [] }], completion: ["user_input", "tool_result"] }),
]

const byId = new Map(catalog.map((item) => [item.id, item]))

export function getAiTeamWorkflowDefinition(id: string): AiTeamWorkflowDefinition {
  const value = byId.get(String(id || ""))
  if (!value) throw new Error(`Unknown Hub workflow: ${id}`)
  return value
}

export function listAiTeamWorkflowDefinitions(): readonly AiTeamWorkflowDefinition[] {
  return catalog
}

export function validateAiTeamWorkflowRegistry(): string[] {
  const errors: string[] = []
  const ids = new Set<string>()
  for (const workflow of catalog) {
    if (ids.has(workflow.id)) errors.push(`duplicate_workflow:${workflow.id}`)
    ids.add(workflow.id)
    const steps = new Map<string, AiTeamWorkflowStepDefinition>()
    for (const step of workflow.steps) {
      if (steps.has(step.id)) errors.push(`duplicate_step:${workflow.id}:${step.id}`)
      if (!step.permission.trim()) errors.push(`missing_permission:${workflow.id}:${step.id}`)
      steps.set(step.id, step)
    }
    for (const step of workflow.steps) for (const next of step.next) {
      if (!steps.has(next)) errors.push(`unknown_next_step:${workflow.id}:${step.id}:${next}`)
    }
  }
  return errors
}
