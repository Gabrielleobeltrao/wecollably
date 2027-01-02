/**
 * Server-owned catalog for Hub workflows. This describes orchestration
 * contracts only: domain handlers and tools remain the source of business
 * rules, authorization, persistence, and side effects.
 */
export type AiTeamWorkflowStepDefinition = {
  id: string
  /** Human-facing task checklist text; execution identity remains `id`. */
  label?: string
  permission: string
  kind: "tool" | "specialist" | "handler"
  /** Explicit deterministic continuations. Empty means this step is terminal. */
  next: readonly string[]
}

export type AiTeamWorkflowCompletionEvidence = {
  /** Exact successful backend operation recorded in the execution receipt. */
  toolName: string
  /** Optional operation result discriminator, also stored in the structured result. */
  metadataKind?: string
  /** Optional field-level proof, used when a handler can update multiple fields. */
  metadataField?: string
  metadataKey?: string
  metadataValue?: string
  metadataFields?: Readonly<Record<string, string>>
}

export type AiTeamWorkflowResultInput = {
  kind: string
  /** Collections this contract may consume; an empty list permits only the whole result. */
  collections?: readonly string[]
  selection: "result" | "many"
}

export type AiTeamWorkflowDefinition = {
  id: string
  domain: string
  intent: string
  /** Planner action names that select this workflow; execution steps remain server-owned. */
  managerActions?: readonly string[]
  description: string
  inputs: readonly string[]
  /** Typed prior conversation results accepted by this operation. */
  resultInputs?: readonly AiTeamWorkflowResultInput[]
  steps: readonly AiTeamWorkflowStepDefinition[]
  completion: readonly ("tool_result" | "user_input" | "user_confirmation" | "explicit_terminal")[]
  /** Exact evidence required before a tool_result/explicit terminal may close the task. */
  completionEvidence?: readonly AiTeamWorkflowCompletionEvidence[]
  /** Optional stricter evidence for handlers that expose multiple operations. */
  operationCompletionEvidence?: Readonly<Record<string, readonly AiTeamWorkflowCompletionEvidence[]>>
  /** Runtime effect for multi-operation handlers, declared per structured operation. */
  operationEffects?: Readonly<Record<string, AiTeamCapabilityEffect>>
  interactionKinds?: Readonly<Partial<Record<"awaiting_input" | "awaiting_confirmation", readonly string[]>>>
}

export type AiTeamCapabilityStatus = "implemented" | "partial" | "pending" | "manual"
export type AiTeamCapabilityEffect = "read" | "generate" | "reversible_write" | "external_action" | "destructive" | "manual_flow"

/**
 * Capability coverage is deliberately separate from executable workflows.
 * A row marked pending/manual is documentation only and must never become a
 * Hub route. `workflowId` is set only when the Hub currently dispatches to
 * an existing, authorization-checked path (some shared handlers cover several
 * narrower capabilities, so `partial` is explicit).
 */
export type AiTeamCapabilityDefinition = {
  id: string
  domain: string
  intent: string
  inputs: readonly string[]
  status: AiTeamCapabilityStatus
  effect: AiTeamCapabilityEffect
  workflowId: string | null
  permission: string
  confirmation: "none" | "review" | "explicit" | "authenticated_ui" | "not_available"
  completion: "tool_result" | "user_input" | "user_confirmation" | "manual" | "not_available"
  note: string
}

const definition = (value: AiTeamWorkflowDefinition): AiTeamWorkflowDefinition => Object.freeze({
  ...value,
  inputs: Object.freeze([...value.inputs]),
  resultInputs: Object.freeze((value.resultInputs || []).map((item) => Object.freeze({ ...item, collections: Object.freeze([...(item.collections || [])]) }))),
  managerActions: Object.freeze([...(value.managerActions || [])]),
  steps: Object.freeze(value.steps.map((step) => Object.freeze({
    ...step,
    label: step.label || step.id.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
    next: Object.freeze([...step.next]),
  }))),
  completion: Object.freeze([...value.completion]),
  completionEvidence: Object.freeze([...(value.completionEvidence || [])].map((item) => Object.freeze({ ...item }))),
  operationCompletionEvidence: Object.freeze(Object.fromEntries(Object.entries(value.operationCompletionEvidence || {}).map(([operation, items]) => [
    operation, Object.freeze(items.map((item) => Object.freeze({ ...item }))),
  ]))),
  operationEffects: Object.freeze({ ...(value.operationEffects || {}) }),
  interactionKinds: Object.freeze(Object.fromEntries(Object.entries(value.interactionKinds || {}).map(([status, kinds]) => [status, Object.freeze([...(kinds || [])])]))),
})

const catalog: AiTeamWorkflowDefinition[] = [
  definition({ id: "creator.bio.draft", domain: "account", intent: "draft_bio", description: "Read allowlisted profile facts, ask Profile Bio Writer for a draft, then wait for creator approval.", inputs: ["objective", "writingMode"], steps: [
    { id: "read_creator_profile_for_bio", permission: "creator.profile.read", kind: "tool", next: ["write_profile_bio"] },
    { id: "write_profile_bio", permission: "creator.profile.bio.draft", kind: "specialist", next: [] },
  ], completion: ["user_confirmation"] }),
  definition({ id: "creator.bio.apply", domain: "account", intent: "apply_approved_bio", description: "Apply only the exact bio value explicitly approved by the creator, through the existing account handler validation.", inputs: ["approvedBio"], steps: [
    { id: "creator_account_workflow", permission: "creator.account_request", kind: "handler", next: [] },
  ], completion: ["user_input", "tool_result"], completionEvidence: [
    { toolName: "update_creator_profile", metadataKind: "profile_updated", metadataField: "bio" },
  ], interactionKinds: { awaiting_input: ["account_request_clarification", "text_choice"] } }),
  definition({ id: "creator.brand.directory_search", domain: "brand_directory", intent: "find_brands", managerActions: ["find_brands"], description: "Search visible brand records from explicit terms/tags and return query matches for user selection. This is not a personalized recommendation or send workflow.", inputs: ["searchTerms", "brandCategories", "excludePreviouslyContacted", "resultLimit"], steps: [
    { id: "search_brand_directory", permission: "creator.brand_search", kind: "tool", next: [] },
  ], completion: ["user_input", "tool_result"], completionEvidence: [{ toolName: "search_brand_directory" }, { toolName: "find_brands_by_category" }], interactionKinds: { awaiting_input: ["brand_search_results", "text_choice"] } }),
  definition({ id: "creator.brand.recommendations", domain: "brand_directory", intent: "recommend_brands", managerActions: ["recommend_brands"], description: "Rank visible eligible brands using the creator's saved profile and any natural-language criteria supplied in the conversation. Criteria may be used even when the profile is empty or does not map to saved tags; use a broad eligible directory search when no criteria are available and make the recommendation basis clear. Return suggestions for review; never prepare or send outreach.", inputs: ["profile", "searchTerms", "brandCategories", "excludePreviouslyContacted", "resultLimit"], steps: [
    { id: "recommend_profile_matched_brands", permission: "creator.brand_search", kind: "tool", next: [] },
  ], completion: ["user_input", "tool_result"], completionEvidence: [{ toolName: "recommend_profile_matched_brands" }], interactionKinds: { awaiting_input: ["brand_search_results", "text_choice"] } }),
  definition({ id: "creator.brand.pitch_draft", domain: "brand_outreach", intent: "draft_brand_pitch", managerActions: ["draft_brand_pitch"], description: "Create new unsent pitch drafts for one brand or the exact brands explicitly selected from a prior result. This workflow never edits an existing draft.", inputs: ["brandId", "brandIds", "brandNames", "objective", "writingMode"], resultInputs: [
    { kind: "brand_search_results", collections: ["brands", "availableBrandIds"], selection: "many" },
    { kind: "brand_recommendations", collections: ["brands"], selection: "many" },
    { kind: "creator_template_detail", selection: "result" }, { kind: "creator_templates", collections: ["templates"], selection: "many" },
    { kind: "conversation_output", selection: "result" },
  ], steps: [
    { id: "creator_brand_pitch_draft_workflow", permission: "brand_pitch_draft", kind: "handler", next: [] },
  ], completion: ["user_input", "tool_result"], completionEvidence: [{ toolName: "save_email_draft", metadataKind: "email_draft_created" }], interactionKinds: { awaiting_input: ["manager_action_clarification", "text_choice"] } }),
  definition({ id: "creator.brand.pitch_draft.update", domain: "brand_outreach", intent: "update_brand_pitch_draft", managerActions: ["update_brand_pitch_draft"], description: "Use Draft (Pitch Writer) to revise the exact creator-owned unsent email draft or drafts selected from a prior email_draft_created or email_draft_updated result. Update only the requested subject/body fields on the same records, preserve all other fields, and never create a duplicate or send email.", inputs: ["objective", "pitchSubject", "pitchBody", "requestedContentLanguage", "pitchRevisionFields"], resultInputs: [
    { kind: "email_draft_created", collections: ["drafts"], selection: "many" },
    { kind: "email_draft_updated", collections: ["drafts"], selection: "many" },
  ], steps: [
    { id: "creator_pitch_writer_draft_update_workflow", permission: "creator.pitch_writer", kind: "handler", next: [] },
  ], completion: ["user_input", "tool_result"], completionEvidence: [{ toolName: "update_email_draft", metadataKind: "email_draft_updated" }], interactionKinds: { awaiting_input: ["manager_action_clarification", "text_choice"] } }),
  definition({ id: "creator.pitch.compose", domain: "brand_outreach", intent: "pitch_writer_request", managerActions: ["pitch_writer_request"], description: "Use Draft (Pitch Writer) to write, translate, review, or revise professional creator-to-brand pitch copy. It may be generic when no specific brand is needed; it returns an unsent, reusable draft and never sends email.", inputs: ["objective", "pitchSubject", "pitchBody", "requestedContentLanguage", "writingMode"], resultInputs: [
    { kind: "creator_pitch_draft", selection: "result" }, { kind: "creator_template_detail", selection: "result" },
    { kind: "conversation_output", selection: "result" },
  ], steps: [
    { id: "creator_pitch_writer_workflow", permission: "creator.pitch_writer", kind: "handler", next: [] },
  ], completion: ["user_input", "tool_result"], completionEvidence: [{ toolName: "compose_creator_pitch", metadataKind: "creator_pitch_draft" }], interactionKinds: { awaiting_input: ["manager_action_clarification", "text_choice"] } }),
  definition({ id: "creator.brand.outreach", domain: "brand_outreach", intent: "send_brand_email", managerActions: ["send_brand_email"], description: "Use the existing reviewed outreach handler; it owns eligibility, recipient selection, confirmation, quota, and persistent idempotency.", inputs: ["brandIds", "templateId", "objective", "writingMode", "recipients"], resultInputs: [
    { kind: "brand_search_results", collections: ["brands", "availableBrandIds"], selection: "many" },
    { kind: "brand_recommendations", collections: ["brands"], selection: "many" },
    { kind: "email_draft_created", collections: ["drafts"], selection: "many" },
    { kind: "creator_template_detail", selection: "result" }, { kind: "creator_templates", collections: ["templates"], selection: "many" },
    { kind: "conversation_output", selection: "result" },
  ], steps: [
    { id: "creator_brand_outreach_workflow", permission: "brand_chat_send", kind: "handler", next: [] },
  ], completion: ["user_input", "user_confirmation", "tool_result"], completionEvidence: [
    { toolName: "send_brand_email", metadataKind: "brand_email_sent" },
    { toolName: "send_brand_email_batch", metadataKind: "brand_email_batch_sent" },
    { toolName: "confirm_pending_manager_action", metadataKind: "manager_confirmation_decision", metadataFields: { confirmedType: "brand_outreach", status: "confirmed" } },
  ], interactionKinds: { awaiting_input: ["brand_send_clarification", "brand_send_contact_picker", "text_choice", "manager_action_clarification"], awaiting_confirmation: ["brand_send_contact_picker"] } }),
  definition({ id: "creator.brand.outreach.resume", domain: "brand_outreach", intent: "resume_brand_email", description: "Validate the task and pending action before resuming the existing outreach handler.", inputs: ["taskId", "pendingActionId", "brandIds", "templateId", "objective", "writingMode", "recipients"], steps: [
    { id: "validate_outreach_context", permission: "brand_chat_send", kind: "tool", next: ["resume_brand_outreach"] },
    { id: "resume_brand_outreach", permission: "brand_chat_send", kind: "handler", next: [] },
  ], completion: ["user_input", "user_confirmation", "tool_result"] }),
  definition({ id: "creator.account", domain: "account", intent: "account_request", managerActions: ["account_request"], description: "Delegate account/profile operations to existing Creator Account Manager and server tools.", inputs: ["objective", "operation", "exactValues"], resultInputs: [
    { kind: "profile_bio_draft", selection: "result" }, { kind: "profile_updated", selection: "result" }, { kind: "conversation_output", selection: "result" },
  ], steps: [{ id: "creator_account_workflow", permission: "creator.account_request", kind: "handler", next: [] }], completion: ["user_input", "user_confirmation", "tool_result"], operationCompletionEvidence: {
    read_profile: [{ toolName: "read_creator_profile", metadataKind: "account_profile_answer" }],
    read_plan: [{ toolName: "read_creator_plan_summary", metadataKind: "account_plan_answer" }],
    update_profile: [{ toolName: "update_creator_profile", metadataKind: "profile_updated" }],
    update_social_account: [{ toolName: "update_manual_social_account", metadataKind: "profile_updated" }],
    add_featured_work: [{ toolName: "add_creator_featured_work_link", metadataKind: "profile_updated" }],
    remove_featured_work: [{ toolName: "remove_creator_featured_work_link", metadataKind: "profile_updated" }],
    set_featured_work_item_visibility: [{ toolName: "set_creator_featured_work_item_visibility", metadataKind: "profile_updated" }],
    reorder_social_accounts: [{ toolName: "reorder_social_accounts", metadataKind: "profile_updated" }],
    reorder_featured_work: [{ toolName: "reorder_featured_work", metadataKind: "profile_updated" }],
    set_profile_visibility: [{ toolName: "set_creator_profile_visibility", metadataKind: "profile_updated" }],
    set_profile_banner: [{ toolName: "set_creator_profile_banner", metadataKind: "profile_updated" }],
    add_address: [{ toolName: "add_creator_address", metadataKind: "profile_updated" }],
    update_notification_preferences: [{ toolName: "update_creator_notification_preferences", metadataKind: "profile_updated" }],
    request_username_change: [{ toolName: "confirm_pending_manager_action", metadataKind: "manager_confirmation_decision", metadataFields: { confirmedType: "username_change", status: "confirmed" } }],
  }, operationEffects: {
    read_profile: "read", read_plan: "read",
    update_profile: "reversible_write", update_social_account: "reversible_write",
    add_featured_work: "reversible_write", remove_featured_work: "reversible_write",
    set_featured_work_item_visibility: "reversible_write", reorder_social_accounts: "reversible_write",
    reorder_featured_work: "reversible_write", set_profile_visibility: "reversible_write",
    set_profile_banner: "reversible_write", manage_profile_photo: "reversible_write",
    add_address: "reversible_write", update_notification_preferences: "reversible_write",
    request_username_change: "reversible_write", draft_bio: "generate", request_support_code_change: "reversible_write",
  }, interactionKinds: { awaiting_input: ["account_request_clarification", "text_choice", "profile_banner_picker", "profile_photo_actions"], awaiting_confirmation: ["pending_username_change", "pending_affiliate_support_change"] } }),
  definition({ id: "creator.templates", domain: "templates", intent: "template_request", managerActions: ["template_request", "signature_request"], description: "Use existing template manager and template services.", inputs: ["objective", "templateType", "templateId"], resultInputs: [
    { kind: "creator_pitch_draft", selection: "result" },
    { kind: "creator_templates", collections: ["templates"], selection: "many" }, { kind: "creator_template_detail", selection: "result" },
    { kind: "email_draft_created", collections: ["drafts"], selection: "many" }, { kind: "conversation_output", selection: "result" },
  ], steps: [{ id: "creator_template_workflow", permission: "creator.template_request", kind: "handler", next: [] }], completion: ["user_input", "user_confirmation", "tool_result"], completionEvidence: [
    { toolName: "list_creator_templates", metadataKind: "creator_templates" }, { toolName: "list_creator_signatures", metadataKind: "creator_templates" },
    { toolName: "read_creator_template", metadataKind: "creator_template_detail" }, { toolName: "read_creator_signature", metadataKind: "creator_template_detail" },
    { toolName: "check_creator_template_quota", metadataKind: "creator_template_quota" }, { toolName: "check_creator_signature_capacity", metadataKind: "creator_template_quota" },
    { toolName: "create_creator_template", metadataKind: "creator_template_detail", metadataFields: { operation: "create" } },
    { toolName: "update_creator_template", metadataKind: "creator_template_detail", metadataFields: { operation: "update" } },
    { toolName: "create_creator_signature", metadataKind: "creator_template_detail", metadataFields: { operation: "create", templateType: "signature" } },
    { toolName: "update_creator_signature", metadataKind: "creator_template_detail", metadataFields: { operation: "update", templateType: "signature" } },
    { toolName: "confirm_pending_manager_action", metadataKind: "manager_confirmation_decision", metadataFields: { confirmedType: "template_change", status: "confirmed" } },
  ], interactionKinds: { awaiting_input: ["manager_action_clarification", "text_choice"], awaiting_confirmation: ["creator_template_change", "pending_template_change"] } }),
  definition({ id: "creator.workflow_settings", domain: "workflows", intent: "workflow_request", managerActions: ["workflow_request"], description: "Propose workflow settings through the existing validated workflow service.", inputs: ["objective", "workflowSettings"], steps: [{ id: "creator_workflow_settings", permission: "creator.workflow_settings", kind: "handler", next: [] }], completion: ["user_input", "user_confirmation", "tool_result"], completionEvidence: [
    { toolName: "update_creator_workflow_settings", metadataKind: "workflow_settings_updated" },
    { toolName: "confirm_pending_manager_action", metadataKind: "manager_confirmation_decision", metadataFields: { confirmedType: "workflow_settings", status: "confirmed" } },
  ], interactionKinds: { awaiting_input: ["manager_action_clarification", "text_choice"], awaiting_confirmation: ["workflow_settings_review", "workflow_settings_change"] } }),
  definition({ id: "creator.inbox", domain: "inbox", intent: "inbox_request", managerActions: ["inbox_request"], description: "Use existing inbox operations and their permission checks.", inputs: ["objective", "operation", "conversationId"], resultInputs: [
    { kind: "inbox_search", collections: ["results"], selection: "many" },
  ], steps: [{ id: "creator_inbox_workflow", permission: "creator.inbox_request", kind: "handler", next: [] }], completion: ["user_input", "user_confirmation", "tool_result"], completionEvidence: [
    { toolName: "filter_creator_inbox", metadataKind: "inbox_search" },
    { toolName: "create_or_assign_category", metadataKind: "inbox_category_created" },
    { toolName: "read_creator_conversation", metadataKind: "inbox_thread_preview" },
    { toolName: "archive_creator_conversation", metadataKind: "inbox_action_completed" }, { toolName: "trash_creator_conversation", metadataKind: "inbox_action_completed" },
    { toolName: "restore_creator_conversation", metadataKind: "inbox_action_completed" }, { toolName: "delete_creator_conversation", metadataKind: "inbox_action_completed" },
    { toolName: "categorize_creator_conversation", metadataKind: "inbox_action_completed" }, { toolName: "send_creator_inbox_reply", metadataKind: "inbox_action_completed" },
  ], interactionKinds: { awaiting_input: ["manager_action_clarification", "text_choice", "inbox_reply_clarification", "inbox_compose_clarification", "inbox_category_picker", "inbox_conversation_picker"], awaiting_confirmation: ["inbox_action"] } }),
  definition({ id: "creator.inbox.search", domain: "inbox", intent: "search_inbox", managerActions: ["search_inbox"], description: "Search the account-scoped inbox through the existing Max/consent guarded handler.", inputs: ["searchTerms", "coverage"], resultInputs: [{ kind: "inbox_search", collections: ["results"], selection: "many" }], steps: [{ id: "creator_inbox_search_workflow", permission: "creator.inbox.search", kind: "handler", next: [] }], completion: ["user_input", "tool_result"], completionEvidence: [{ toolName: "read_creator_inbox", metadataKind: "inbox_search" }] }),
  definition({ id: "creator.analytics.performance", domain: "analytics", intent: "read_performance", description: "Calculate account-scoped commercial metrics deterministically and pass the bounded result to Pulse for interpretation.", inputs: ["period", "comparison"], steps: [{ id: "pulse_read_performance", permission: "creator.analytics.read", kind: "tool", next: ["pulse_interpret_metrics"] }, { id: "pulse_interpret_metrics", permission: "creator.analytics.read", kind: "specialist", next: [] }], completion: ["tool_result"] }),
  definition({ id: "creator.brand_deal.review", domain: "brand_deals", intent: "review_proposal", description: "Analyze either creator-supplied proposal terms or one creator-owned inbox thread. Inbox consent and ownership apply only to inbox sources; Maven returns source-cited analysis and unsent counterproposal drafts.", inputs: ["conversationId", "proposalText", "objective", "requestedRate"], steps: [{ id: "read_selected_proposal_thread", permission: "creator.inbox.read", kind: "tool", next: ["maven_review_proposal"] }, { id: "maven_review_proposal", permission: "creator.inbox.read_or_creator_provided", kind: "specialist", next: [] }], completion: ["user_input", "tool_result"] }),
  definition({ id: "creator.campaign.search", domain: "campaigns", intent: "search_campaigns", description: "Search creator-visible open BusinessCampaign records in a single paginated query and optionally estimate compatibility.", inputs: ["compensationType", "minUsd", "maxUsd", "deliverables", "brandName", "categories", "deadlineBefore", "page", "limit"], steps: [{ id: "radar_search_campaigns", permission: "creator.campaign.read", kind: "tool", next: ["radar_rank_campaigns"] }, { id: "radar_rank_campaigns", permission: "creator.campaign.read", kind: "specialist", next: [] }], completion: ["user_input", "tool_result"] }),
  definition({ id: "creator.campaign.details", domain: "campaigns", intent: "read_campaign", description: "Read one visible campaign and return current deterministic open/slot status plus the stored form snapshot.", inputs: ["campaignId"], steps: [{ id: "radar_read_campaign", permission: "creator.campaign.read", kind: "tool", next: [] }], completion: ["user_input", "tool_result"] }),
  definition({ id: "creator.campaign.applications", domain: "campaigns", intent: "read_applications", description: "Read the authenticated creator's own campaign application history only.", inputs: ["campaignId", "includeClosed"], steps: [{ id: "radar_read_applications", permission: "creator.campaign.read", kind: "tool", next: [] }], completion: ["user_input", "tool_result"] }),
  definition({ id: "creator.campaign.application_draft", domain: "campaigns", intent: "prepare_application", description: "Prepare a reviewable application draft against a real stored form; submission remains in the authenticated campaign application flow.", inputs: ["campaignId", "creatorFacts", "message", "proposedRateUsd"], steps: [{ id: "radar_read_campaign", permission: "creator.campaign.read", kind: "tool", next: ["radar_prepare_application"] }, { id: "radar_prepare_application", permission: "creator.campaign.read", kind: "specialist", next: [] }], completion: ["user_input", "tool_result"] }),
]

const capability = (
  id: string,
  status: AiTeamCapabilityStatus,
  effect: AiTeamCapabilityEffect,
  workflowId: string | null,
  permission: string,
  confirmation: AiTeamCapabilityDefinition["confirmation"],
  completion: AiTeamCapabilityDefinition["completion"],
  note: string,
  inputs: readonly string[] = [],
): AiTeamCapabilityDefinition => Object.freeze({
  id,
  domain: id.split(".").slice(0, 2).join("."),
  intent: id.split(".").slice(2).join("."),
  inputs: Object.freeze([...inputs]),
  status,
  effect,
  workflowId,
  permission,
  confirmation,
  completion,
  note,
})

/**
 * Creator-facing feature inventory from platform routes/services, reconciled
 * with actual Hub dispatch. Only implemented rows are fully routed today;
 * partial/pending/manual rows are not extra Hub actions.
 */
const capabilityCatalog: AiTeamCapabilityDefinition[] = [
  // Brand Discovery — Scout
  capability("creator.brand.search", "implemented", "read", "creator.brand.directory_search", "creator.brand_search", "none", "user_input", "Searches visible directory records using current terms/tags; user chooses what to do next.", ["searchTerms", "categories", "resultLimit"]),
  capability("creator.brand.recommendations", "implemented", "read", "creator.brand.recommendations", "creator.brand_search", "none", "user_input", "Uses saved creator profile matching and Brand Intelligence; suggestions never send outreach.", ["profile", "categories", "resultLimit"]),
  capability("creator.brand.details", "partial", "read", "creator.brand.directory_search", "creator.brand_search", "none", "tool_result", "Search results include the available public brand summary; a dedicated details lookup is not a separate Hub operation.", ["brandId"]),
  capability("creator.brand.contacts", "partial", "read", "creator.brand.outreach", "brand_chat_send", "none", "user_input", "Eligible contacts are exposed within existing outreach selection; there is no standalone contact-list action.", ["brandId"]),
  capability("creator.brand.history", "implemented", "read", "creator.brand.directory_search", "creator.brand.history.read", "none", "tool_result", "Scout reads only successful outreach mapped to public brand records owned by the signed-in creator; private message bodies and recipient addresses are excluded.", ["limit"]),
  capability("creator.brand.suggestion", "manual", "manual_flow", null, "brand_suggestion.create", "authenticated_ui", "manual", "Suggestion submission remains in its authenticated UI flow; no Hub tool is registered.", ["brandName", "reason"]),
  capability("creator.brand.campaigns", "partial", "read", "creator.brand.directory_search", "creator.brand_search", "none", "user_input", "Existing directory/marketplace cards can surface campaign context, but a dedicated campaign query is not registered.", ["brandId", "status"]),
  capability("creator.brand.campaign_application", "partial", "external_action", null, "creator.campaign_application", "explicit", "user_confirmation", "Application UI and focused Brand Opportunity workflow exist; the general Hub does not yet own the full apply/withdraw endpoint lifecycle.", ["campaignId", "application"]),
  // Brand Outreach — Reach and Draft
  capability("creator.brand.pitch_draft", "implemented", "generate", "creator.brand.pitch_draft", "brand_pitch_draft", "review", "user_confirmation", "Pitch Writer prepares one or a specifically selected batch of scoped, unsent drafts for review.", ["brandId", "brandIds", "brandNames", "objective", "writingMode"]),
  capability("creator.brand.pitch_draft.update", "implemented", "reversible_write", "creator.brand.pitch_draft.update", "creator.pitch_writer", "review", "tool_result", "Draft (Pitch Writer) revises exact selected creator-owned drafts in place and preserves unrequested draft fields; it never sends email.", ["draftIds", "pitchRevisionFields", "requestedContentLanguage"]),
  capability("creator.pitch_writer.compose", "implemented", "generate", "creator.pitch.compose", "creator.pitch_writer", "review", "tool_result", "Draft (Pitch Writer) writes, translates, reviews, and revises generic or brand-specific professional pitch copy. The result stays unsent and may be reused in a template.", ["objective", "pitchSubject", "pitchBody", "requestedContentLanguage"]),
  capability("creator.brand.outreach", "implemented", "external_action", "creator.brand.outreach", "brand_chat_send", "explicit", "tool_result", "Existing individual/multi-contact and multi-brand sender owns eligibility, quota, confirmation, and idempotency.", ["brandIds", "recipients", "templateId", "objective"]),
  capability("creator.brand.outreach.resume", "implemented", "external_action", "creator.brand.outreach.resume", "brand_chat_send", "explicit", "tool_result", "Resumes only the current task and its valid pending action through the existing sender.", ["taskId", "pendingActionId"]),
  capability("creator.email.compose", "implemented", "generate", "creator.inbox", "creator.inbox_request", "review", "user_confirmation", "The inbox compose path creates an editable, unsent message and uses the existing recipient/send checks.", ["recipients", "subject", "body"]),
  capability("creator.email.drafts", "partial", "reversible_write", "creator.inbox", "creator.inbox_request", "explicit", "user_confirmation", "Hub can prepare drafts in compose/reply flows; complete list/edit/delete parity for saved email drafts is not exposed as a distinct operation.", ["draftId", "operation"]),
  capability("creator.email.eligibility", "partial", "read", "creator.brand.outreach", "brand_chat_send", "none", "tool_result", "Eligibility, limits, and blocking reasons are checked in the send path; a standalone preflight query is not registered.", ["recipients", "brandIds"]),
  capability("creator.email.attachments", "partial", "manual_flow", "creator.inbox", "creator.inbox_request", "authenticated_ui", "user_input", "Authenticated composer upload controls handle files; the LLM does not receive file bytes and cannot select arbitrary local files.", ["attachmentIds"]),
  // Follow-ups — Echo, Nudge and Cadence
  capability("creator.followup.search", "implemented", "read", "creator.inbox.search", "creator.inbox.search", "none", "tool_result", "Inbox search can filter follow-up/no-reply and opened-no-reply candidates under existing plan/consent rules.", ["coverage", "filters"]),
  capability("creator.followup.draft", "partial", "generate", "creator.inbox", "creator.inbox_request", "review", "user_confirmation", "Reply drafting can prepare a follow-up on a selected thread; the dedicated follow-up specialist workflow is not fully unified with Hub yet.", ["conversationId", "objective", "templateId"]),
  capability("creator.followup.send", "partial", "external_action", "creator.inbox", "creator.inbox_request", "explicit", "user_confirmation", "Sending a reviewed reply uses existing confirmation and send checks; autonomous follow-up dispatch is not a Hub action.", ["conversationId", "draftId"]),
  capability("creator.followup.schedule", "partial", "reversible_write", "creator.workflow_settings", "creator.workflow_settings", "explicit", "user_confirmation", "Workflow automation settings support cadence choices; per-thread sequence/date scheduling is not fully exposed.", ["conversationId", "schedule"]),
  capability("creator.followup.manage", "partial", "reversible_write", "creator.workflow_settings", "creator.workflow_settings", "explicit", "tool_result", "Existing automation settings support workflow status; individual sequence pause/resume parity remains incomplete.", ["workflowId", "status"]),
  capability("creator.followup.return_date", "partial", "read", "creator.workflow_settings", "creator.workflow_settings", "none", "user_input", "Out-of-office scheduling settings exist; extracting a specific return date from a reply is not yet a registered Hub operation.", ["conversationId"]),
  // Inbox — Lens, Compose, Prism and Raya
  capability("creator.inbox.list", "partial", "read", "creator.inbox.search", "creator.inbox.search", "none", "tool_result", "Account-scoped search/filter is available; full folder-list behavior is still primarily the inbox UI.", ["folder", "filters"]),
  capability("creator.inbox.search", "implemented", "read", "creator.inbox.search", "creator.inbox.search", "none", "tool_result", "Uses the existing account-scoped, plan/consent-guarded search handler.", ["terms", "filters"]),
  capability("creator.inbox.read", "implemented", "read", "creator.inbox", "creator.inbox_request", "none", "tool_result", "Reads a selected account-owned conversation through the existing inbox handler.", ["conversationId"]),
  capability("creator.inbox.summarize", "partial", "generate", "creator.inbox", "creator.inbox_request", "none", "tool_result", "Selected-thread response context can be summarized during reply drafting; a general standalone summary action is not registered.", ["conversationId"]),
  capability("creator.inbox.reply_draft", "implemented", "generate", "creator.inbox", "creator.inbox_request", "review", "user_confirmation", "Reply Draft Assistant returns editable content without changing recipients or sending.", ["conversationId", "objective"]),
  capability("creator.inbox.reply_send", "implemented", "external_action", "creator.inbox", "creator.inbox_request", "explicit", "tool_result", "Sending requires the existing explicit action and final server-side checks.", ["conversationId", "draftId"]),
  capability("creator.inbox.forward", "pending", "external_action", null, "creator.inbox.forward", "not_available", "not_available", "The authenticated forward endpoint exists, but the Hub has no registered forwarding handler; this capability is intentionally unavailable here.", ["conversationId", "recipients"]),
  capability("creator.inbox.read_status", "partial", "reversible_write", "creator.inbox", "creator.inbox_request", "none", "tool_result", "Read state is maintained by inbox UI/backend activity; explicit mark-read/unread Hub operation is not registered.", ["conversationIds", "read"]),
  capability("creator.inbox.archive", "implemented", "reversible_write", "creator.inbox", "creator.inbox_request", "explicit", "tool_result", "Archive/unarchive uses the account setting and existing inbox handler.", ["conversationIds", "archived"]),
  capability("creator.inbox.trash", "implemented", "reversible_write", "creator.inbox", "creator.inbox_request", "explicit", "tool_result", "Trash/restore uses the existing permission-checked inbox handler.", ["conversationIds"]),
  capability("creator.inbox.delete", "implemented", "destructive", "creator.inbox", "creator.inbox_request", "explicit", "tool_result", "Permanent delete requires the existing setting, exact selection, and confirmation.", ["conversationIds"]),
  capability("creator.inbox.bulk", "partial", "reversible_write", "creator.inbox", "creator.inbox_request", "explicit", "tool_result", "Bulk operations use current authorized selections; not every inbox operation has full bulk parity.", ["conversationIds", "operation"]),
  capability("creator.inbox.categories", "partial", "reversible_write", "creator.inbox", "creator.inbox_request", "explicit", "tool_result", "Create/assign is supported; edit/delete category administration is not fully exposed through Hub.", ["categoryId", "conversationIds"]),
  capability("creator.inbox.classify", "partial", "reversible_write", "creator.workflow_settings", "creator.workflow_settings", "explicit", "user_confirmation", "Inbox categorization automation exists; manual classification and automation share existing policy but are not one complete Hub workflow.", ["conversationIds", "categoryId"]),
  capability("creator.inbox.attachments", "partial", "manual_flow", "creator.inbox", "creator.inbox_request", "authenticated_ui", "tool_result", "Authorized attachment metadata/links are presented by the inbox UI; file access remains authenticated and server controlled.", ["conversationId"]),
  capability("creator.inbox.summary", "partial", "read", "creator.inbox.search", "creator.inbox.search", "none", "tool_result", "Some account-scoped inbox indicators are available; a dedicated summary/notificaton query is not registered.", ["range"]),
  // Brand Opportunities — Maven
  capability("creator.opportunity.analyze", "partial", "generate", null, "workflow:brand-opportunity", "review", "user_confirmation", "The Brand Opportunity Collab/automation exists; this is a focused handoff, not a general Hub tool workflow.", ["conversationId"]),
  capability("creator.opportunity.summarize", "partial", "generate", null, "workflow:brand-opportunity", "none", "tool_result", "Summary is available in the focused Brand Opportunity path; no direct Hub registry handler yet.", ["conversationId"]),
  capability("creator.opportunity.negotiate", "partial", "generate", null, "workflow:brand-opportunity", "review", "user_confirmation", "The focused workflow can prepare options; it cannot commit a negotiation on the creator's behalf.", ["conversationId", "constraints"]),
  capability("creator.opportunity.respond", "partial", "generate", null, "workflow:brand-opportunity", "explicit", "user_confirmation", "Responses remain review-gated in the focused workflow; general Hub dispatch is not yet integrated.", ["conversationId", "decision"]),
  // Templates — Quill
  capability("creator.templates.list", "implemented", "read", "creator.templates", "creator.template_request", "none", "tool_result", "Lists saved templates owned by the authenticated creator.", ["templateType"]),
  capability("creator.templates.read", "implemented", "read", "creator.templates", "creator.template_request", "none", "tool_result", "Reads a template selected by its unique database ID.", ["templateId"]),
  capability("creator.templates.quota", "implemented", "read", "creator.templates", "creator.template_request", "none", "tool_result", "Reads the existing plan-aware shared template/signature quota.", []),
  capability("creator.templates.create", "implemented", "reversible_write", "creator.templates", "creator.template_request", "explicit", "tool_result", "Creates only after preview and confirmation; initial/followup/opened_noreply types are validated by the existing service.", ["templateType", "name", "content"]),
  capability("creator.templates.update", "implemented", "reversible_write", "creator.templates", "creator.template_request", "explicit", "tool_result", "Selects exact template ID and requires confirmation before saving edits.", ["templateId", "changes"]),
  capability("creator.templates.delete", "implemented", "destructive", "creator.templates", "creator.template_request", "explicit", "tool_result", "Deletion is bound to an exact template ID and confirmation.", ["templateId"]),
  // Email Signatures — Signet
  capability("creator.signature.list", "implemented", "read", "creator.templates", "creator.template_request", "none", "tool_result", "Signature-only listing uses the existing template handler and signature type scope.", []),
  capability("creator.signature.read", "implemented", "read", "creator.templates", "creator.template_request", "none", "tool_result", "Reads an exact signature and its generated insertion key.", ["signatureId"]),
  capability("creator.signature.draft", "implemented", "generate", "creator.templates", "creator.template_request", "review", "user_confirmation", "Email Signature Designer prepares an email-safe visual draft; nothing is saved before approval.", ["objective", "imageUrl"]),
  capability("creator.signature.create", "implemented", "reversible_write", "creator.templates", "creator.template_request", "explicit", "tool_result", "Saves the reviewed signature through the existing confirmed template operation.", ["name", "content"]),
  capability("creator.signature.update", "implemented", "reversible_write", "creator.templates", "creator.template_request", "explicit", "tool_result", "Updates the exact selected signature after confirmation.", ["signatureId", "changes"]),
  capability("creator.signature.delete", "implemented", "destructive", "creator.templates", "creator.template_request", "explicit", "tool_result", "Deletes the exact selected signature after confirmation.", ["signatureId"]),
  capability("creator.signature.insert", "partial", "reversible_write", "creator.templates", "creator.template_request", "review", "user_input", "Saved signatures expose an insertion key; selecting/inserting one from the Hub into a specific message is not a complete operation.", ["signatureId", "draftId"]),
  // Creator Profile — Compass and Voice
  capability("creator.profile.read", "implemented", "read", "creator.account", "creator.account_request", "none", "tool_result", "Allowlisted public profile fields only; private account credentials and address are excluded.", ["fields"]),
  capability("creator.bio.draft", "implemented", "generate", "creator.bio.draft", "creator.profile.bio.draft", "review", "user_confirmation", "Profile Bio Writer returns a draft and never saves it.", ["objective", "writingMode"]),
  capability("creator.bio.apply", "implemented", "reversible_write", "creator.bio.apply", "creator.account_request", "explicit", "tool_result", "Applies only the exact bio value the creator selected and approved.", ["approvedBio"]),
  capability("creator.profile.update", "implemented", "reversible_write", "creator.account", "creator.account_request", "explicit", "tool_result", "Supported exact fields are validated server-side; generated values are not silently saved.", ["fields", "exactValues"]),
  capability("creator.profile.photo", "manual", "manual_flow", null, "creator.profile.photo", "authenticated_ui", "manual", "Upload/replace/remove uses the authenticated direct-file UI; image bytes are not sent to the LLM.", ["file", "operation"]),
  capability("creator.profile.banner", "implemented", "reversible_write", "creator.account", "creator.account_request", "explicit", "tool_result", "The handler presents/selects only a plan-allowed catalog banner.", ["bannerId"]),
  capability("creator.profile.visibility", "implemented", "reversible_write", "creator.account", "creator.account_request", "explicit", "tool_result", "Visibility flags are changed through existing validated account operation.", ["field", "visible"]),
  capability("creator.profile.preview", "manual", "manual_flow", null, "creator.profile.preview", "authenticated_ui", "manual", "Public preview is an authenticated/public-profile UI view; no Hub preview tool is registered.", ["profileId"]),
  // Social Accounts and Featured Work
  capability("creator.social.read", "implemented", "read", "creator.account", "creator.account_request", "none", "tool_result", "Reads allowlisted connected/entered social profile facts without revealing credentials.", ["platforms"]),
  capability("creator.social.update", "partial", "reversible_write", "creator.account", "creator.account_request", "explicit", "tool_result", "Manual profile/social fields and ordering are supported; OAuth facts and verified metrics cannot be changed by the model.", ["platform", "fields"]),
  capability("creator.social.connect", "manual", "manual_flow", null, "creator.social.oauth", "authenticated_ui", "manual", "Connection must use the provider OAuth redirect in the authenticated UI.", ["platform"]),
  capability("creator.social.disconnect", "manual", "manual_flow", null, "creator.social.oauth", "authenticated_ui", "manual", "Disconnect is handled by the authenticated social-account UI and provider flow.", ["platform"]),
  capability("creator.social.sync", "partial", "read", "creator.account", "creator.account_request", "none", "tool_result", "Existing sync integrations operate server-side; no general Hub sync action is registered.", ["platform"]),
  capability("creator.social.reorder", "implemented", "reversible_write", "creator.account", "creator.account_request", "explicit", "tool_result", "Updates the saved ordering via the existing account tool.", ["platformOrder"]),
  capability("creator.portfolio.manage", "implemented", "reversible_write", "creator.account", "creator.account_request", "explicit", "tool_result", "Adds/removes Featured Work through exact URL-bound account operations.", ["operation", "url"]),
  capability("creator.portfolio.caption", "partial", "reversible_write", "creator.account", "creator.account_request", "explicit", "tool_result", "Caption/content editing is not independently exposed in the current account-manager operation contract.", ["itemId", "caption"]),
  capability("creator.portfolio.visibility", "implemented", "reversible_write", "creator.account", "creator.account_request", "explicit", "tool_result", "Visibility requires an exact item and explicit show/hide intent.", ["itemId", "visible"]),
  capability("creator.portfolio.reorder", "implemented", "reversible_write", "creator.account", "creator.account_request", "explicit", "tool_result", "Reorders only the account's existing Featured Work platforms.", ["itemOrder"]),
  // Link uses direct LLM-first tools and the existing affiliate services; these are not Workflow Engine workflows.
  capability("creator.affiliate.overview", "partial", "read", null, "creator.affiliate.read", "none", "tool_result", "Link directly reads selected sections from the authenticated creator's existing affiliate snapshot service, behind admin-granted access; no Workflow Engine workflow is registered.", ["sections"]),
  capability("creator.affiliate.codes", "partial", "read", null, "creator.affiliate.read", "none", "tool_result", "Reads the creator's own referral/support codes and link through Link's direct capability; no Workflow Engine workflow is registered.", []),
  capability("creator.affiliate.referrals", "partial", "read", null, "creator.affiliate.read", "none", "tool_result", "Reads account-scoped referral statuses; private emails and Stripe identifiers are excluded. Direct specialist route only.", ["status"]),
  capability("creator.affiliate.earnings", "partial", "read", null, "creator.affiliate.read", "none", "tool_result", "Reads confirmed payment/commission summaries from the creator's account-scoped affiliate snapshot. Direct specialist route only.", ["range"]),
  capability("creator.affiliate.support", "partial", "reversible_write", null, "affiliate.support_code_change", "explicit", "user_confirmation", "Link validates an exact code from the current message and applies attribution only after confirmation. Direct specialist route only; no Workflow Engine workflow is registered.", ["code"]),
  capability("creator.affiliate.payout", "partial", "read", null, "creator.affiliate.read", "none", "tool_result", "Link reads payout thresholds, setup status, and own available balance. Withdrawal initiation remains a separate authenticated UI flow; direct specialist route only.", []),
  // Account, plans and settings
  capability("creator.account.identity", "manual", "manual_flow", null, "creator.account.private_identity", "authenticated_ui", "manual", "The Hub does not read login/recovery identity fields; manage them through authenticated account settings.", []),
  capability("creator.account.username", "implemented", "reversible_write", "creator.account", "creator.account_request", "explicit", "user_confirmation", "Checks availability/change limits and creates a separately confirmed username change.", ["username"]),
  capability("creator.account.address", "partial", "reversible_write", "creator.account", "creator.account_request", "explicit", "tool_result", "Adding a private address is supported; broader edit/delete operations are not exposed. Address values are not repeated to the model output.", ["address"]),
  capability("creator.account.notifications", "implemented", "reversible_write", "creator.account", "creator.account_request", "explicit", "tool_result", "Updates only supported app notification categories; device/browser consent remains outside the Hub.", ["category", "enabled"]),
  capability("creator.account.timezone", "manual", "manual_flow", null, "creator.account.timezone", "authenticated_ui", "manual", "Timezone is not an account-manager operation today; use authenticated settings.", ["timezone"]),
  capability("creator.plan.details", "implemented", "read", "creator.account", "creator.account_request", "none", "tool_result", "Reads a safe plan/limits summary without payment identifiers.", []),
  capability("creator.billing.details", "partial", "read", "creator.account", "creator.account_request", "none", "tool_result", "Plan summary includes safe renewal/grant context; full billing history is intentionally not exposed to the LLM.", []),
  capability("creator.billing.checkout", "manual", "manual_flow", null, "creator.billing.checkout", "authenticated_ui", "manual", "Plan/add-on changes go through the official authenticated checkout UI.", ["product"]),
  capability("creator.billing.portal", "manual", "manual_flow", null, "creator.billing.portal", "authenticated_ui", "manual", "Subscription self-management uses the authenticated Stripe portal link in account settings.", []),
  // AI Team / automatic workflows
  capability("creator.workflow.list", "partial", "read", "creator.workflow_settings", "creator.workflow_settings", "none", "tool_result", "Existing workflow manager can inspect/adjust supported settings; a complete normalized list/action inventory is not yet routed through Engine.", []),
  capability("creator.workflow.settings", "implemented", "reversible_write", "creator.workflow_settings", "creator.workflow_settings", "explicit", "tool_result", "Updates allowlisted creator automation settings through the existing service.", ["workflowId", "settings"]),
  capability("creator.workflow.activate", "implemented", "reversible_write", "creator.workflow_settings", "creator.workflow_settings", "explicit", "tool_result", "Activation is limited to supported workflow settings and existing plan/permission checks.", ["workflowId"]),
  capability("creator.workflow.pause", "implemented", "reversible_write", "creator.workflow_settings", "creator.workflow_settings", "explicit", "tool_result", "Pauses only supported automations through their current status setting.", ["workflowId"]),
  capability("creator.workflow.resume", "implemented", "reversible_write", "creator.workflow_settings", "creator.workflow_settings", "explicit", "tool_result", "Resumes supported automations through the current workflow settings handler.", ["workflowId"]),
  capability("creator.workflow.activity", "partial", "read", "creator.workflow_settings", "creator.workflow_settings", "none", "tool_result", "Assignment/run/activity APIs exist, but a consolidated per-workflow Hub activity lookup is not registered.", ["workflowId", "range"]),
  capability("creator.workflow.handoff", "partial", "reversible_write", "creator.workflow_settings", "creator.workflow_settings", "review", "tool_result", "Handoff opens only an allowlisted enabled Collab/workflow scope; it remains a dedicated router action rather than a separate Engine workflow.", ["workflowId"]),
  capability("creator.task.status", "partial", "read", null, "creator.task.read", "none", "tool_result", "Current task is available to lifecycle logic; a dedicated user-facing task status tool is not registered.", ["taskId"]),
  capability("creator.task.resume", "implemented", "reversible_write", "creator.brand.outreach.resume", "brand_chat_send", "explicit", "user_confirmation", "Only the registered outreach resume path currently has a dedicated continuation handler; other task types need explicit migration.", ["taskId"]),
  capability("creator.task.cancel", "partial", "reversible_write", null, "creator.task.cancel", "explicit", "tool_result", "Conversation cancellation revokes/pauses current pending work; a general taskId-scoped cancel tool is not registered.", ["taskId"]),
  capability("creator.analytics.performance", "implemented", "read", "creator.analytics.performance", "creator.analytics.read", "none", "tool_result", "Pulse interprets deterministic, account-scoped metrics with explicit denominators and coverage limits.", ["period", "comparison"]),
  capability("creator.brand_deal.review", "implemented", "generate", "creator.brand_deal.review", "creator.proposal.review", "review", "user_input", "Maven cites source message IDs for inbox reads or labels creator-provided terms separately. Inbox access is still consent/ownership scoped. Counterproposals are unsent; no accept/sign/send action is exposed.", ["conversationId", "proposalText", "objective", "requestedRate"]),
  capability("creator.campaign.search", "implemented", "read", "creator.campaign.search", "creator.campaign.read", "none", "tool_result", "Radar queries visible open campaigns once with pagination and reports deterministic status separately from estimated fit.", ["filters", "page", "limit"]),
  capability("creator.campaign.details", "implemented", "read", "creator.campaign.details", "creator.campaign.read", "none", "tool_result", "Reads visible campaign details, structured compensation, form and current open/slot status.", ["campaignId"]),
  capability("creator.campaign.applications", "implemented", "read", "creator.campaign.applications", "creator.campaign.read", "none", "tool_result", "Returns only application rows owned by the authenticated creator.", ["campaignId", "includeClosed"]),
  capability("creator.campaign.application_draft", "implemented", "generate", "creator.campaign.application_draft", "creator.campaign.read", "review", "user_input", "Drafts against the actual form and supplied creator facts. Final application submission remains in the existing authenticated route and is not executed by this capability.", ["campaignId", "creatorFacts", "message", "proposedRateUsd"]),
]

const capabilityById = new Map(capabilityCatalog.map((item) => [item.id, item]))

const byId = new Map(catalog.map((item) => [item.id, item]))

export function getAiTeamWorkflowDefinition(id: string): AiTeamWorkflowDefinition {
  const value = byId.get(String(id || ""))
  if (!value) throw new Error(`Unknown Hub workflow: ${id}`)
  return value
}

export function listAiTeamWorkflowDefinitions(): readonly AiTeamWorkflowDefinition[] {
  return catalog
}

export function getAiTeamCapabilityDefinition(id: string): AiTeamCapabilityDefinition {
  const value = capabilityById.get(String(id || ""))
  if (!value) throw new Error(`Unknown Hub capability: ${id}`)
  return value
}

export function listAiTeamCapabilityDefinitions(): readonly AiTeamCapabilityDefinition[] {
  return capabilityCatalog
}

/** Resolve a Hub action through the catalog rather than maintaining a parallel workflow map. */
export function getAiTeamWorkflowForManagerAction(action: string): AiTeamWorkflowDefinition | null {
  return catalog.find((workflow) => workflow.managerActions?.includes(String(action))) || null
}

export function validateAiTeamWorkflowRegistry(): string[] {
  const errors: string[] = []
  const ids = new Set<string>()
  const actions = new Set<string>()
  const capabilityIds = new Set<string>()
  for (const workflow of catalog) {
    if (ids.has(workflow.id)) errors.push(`duplicate_workflow:${workflow.id}`)
    ids.add(workflow.id)
    for (const action of workflow.managerActions || []) {
      if (actions.has(action)) errors.push(`duplicate_manager_action:${action}`)
      actions.add(action)
    }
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
  for (const item of capabilityCatalog) {
    if (capabilityIds.has(item.id)) errors.push(`duplicate_capability:${item.id}`)
    capabilityIds.add(item.id)
    if (!item.permission.trim()) errors.push(`missing_capability_permission:${item.id}`)
    if (item.workflowId && !byId.has(item.workflowId)) errors.push(`unknown_capability_workflow:${item.id}:${item.workflowId}`)
    if ((item.status === "pending" || item.status === "manual") && item.workflowId) {
      errors.push(`unavailable_capability_has_executable_workflow:${item.id}`)
    }
    if (item.status === "implemented" && !item.workflowId) errors.push(`implemented_capability_missing_workflow:${item.id}`)
    if (item.status === "implemented" && item.confirmation === "not_available") errors.push(`implemented_capability_missing_confirmation_contract:${item.id}`)
  }
  return errors
}
