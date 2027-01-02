import { getAiTeamCollabIdentity } from "./aiTeamCatalog.js"

export type AiTeamWorkflowIdentity = {
  name: string
  role: "WORKFLOW"
  specialty: string
  avatar: { initials: string; palette: "violet" | "teal" | "rose" | "amber" }
}

export type AiTeamCreatorCollabKind = "manager" | "specialist" | "workflow"

type AiTeamChatScopeDefinition = {
  name: string
  title: string
  description: string
  answerBoundary: string
  professionalContext?: string
  actions: readonly string[]
  creatorVisible?: boolean
  adminOnly?: boolean
  creatorKind?: AiTeamCreatorCollabKind
  agentId?: string
  requiredEntitlement?: "affiliate"
  accountOperations?: readonly string[]
  profileFields?: readonly string[]
  profileWriteFields?: readonly string[]
  inboxSendEnabled?: boolean
  workflowIdentity?: AiTeamWorkflowIdentity
  collaboratorAgentIds?: readonly string[]
  inboxOperations?: readonly string[]
  inboxIntents?: readonly ("search" | "categorize" | "create_category")[]
  pendingActionTypes?: readonly string[]
  templateOperations?: readonly string[]
  templateTypes?: readonly string[]
}

/**
 * A scoped chat belongs to the Collab/workflow named by its scope ID. The
 * specialist IDs below are that workflow's team; they are collaborators, not
 * the identity shown as the conversation owner.
 */
export const AI_TEAM_CHAT_SCOPES: Record<string, AiTeamChatScopeDefinition> = {
  "creator-account-manager": {
    name: "Compass",
    title: "Profile & Account",
    description: "The Hub handles the conversation; account reads and changes use scoped backend tools, with Bio Writer available for drafts.",
    answerBoundary: "Answer only requests about the creator's own profile and account settings. Route concrete requests through account_request and supported account operations. You coordinate the account tools and Bio Writer; do not make changes outside this account.",
    professionalContext: "Treat creator profile work as professional identity management. Use exact user-approved values for writes, distinguish saved facts from drafts, disclose unknowns, protect private account data, and use Bio Writer only for public bio composition.",
    actions: ["answer", "clarify", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "manager",
    agentId: "creator-account-manager",
    accountOperations: ["read_profile", "read_plan", "update_profile", "update_social_account", "add_featured_work", "remove_featured_work", "set_featured_work_item_visibility", "reorder_social_accounts", "reorder_featured_work", "set_profile_visibility", "set_profile_banner", "manage_profile_photo", "add_address", "update_notification_preferences", "request_username_change", "draft_bio"],
    profileFields: ["name", "bio", "niche", "contentStyle", "languages", "birthday", "socialAccounts", "socialOrder", "featuredWork", "profileVisibility", "notificationPreferences", "username"],
    collaboratorAgentIds: ["creator-account-service", "profile-bio-writer"],
  },
  "creator-writing-manager": {
    name: "Reach",
    title: "Brand outreach",
    description: "The Hub handles the conversation; Reach runs the existing outreach workflow for brand search, pitches, eligible contacts, templates, quotas, cooldowns, and confirmed sends.",
    answerBoundary: "Answer only questions directly related to finding brands, creator-brand outreach, pitches, eligible contacts, and the sending/approval rules for those actions.",
    professionalContext: "Use respectful, personalized creator-to-brand prospecting. Ground fit and pitch claims in supplied creator and brand facts, distinguish PR/gifting from paid work when evidence supports it, and keep drafts, recipient selection, quota checks, cooldowns, and send confirmation in their existing server workflows.",
    actions: ["answer", "clarify", "find_brands", "draft_brand_pitch", "update_brand_pitch_draft", "send_brand_email", "template_request", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "manager",
    agentId: "creator-writing-manager",
    accountOperations: ["read_profile"],
    profileFields: ["name", "niche", "contentStyle", "languages", "socialAccounts", "featuredWork"],
    templateOperations: ["list", "quota", "read", "create", "update"],
    templateTypes: ["initial"],
    collaboratorAgentIds: ["pitch-writer", "brand-enrichment-specialist"],
  },
  "brand-intelligence-manager": {
    name: "Scout",
    title: "Find & research brands",
    description: "The Hub handles the conversation; Scout uses deterministic visible-brand search and profile-based recommendations, with source-backed research when needed. Scout does not write or send outreach.",
    answerBoundary: "Answer only questions directly related to brand-directory search, personalized brand recommendations, brand attributes, categories, and brand research. Do not answer outreach-writing, inbox, template, or account questions.",
    professionalContext: "Separate directory retrieval from personalized recommendation. Use visible stored brand facts, exact tags and available semantic search; compare candidates to supplied creator criteria without presenting a search match as a recommendation or inventing brand facts.",
    actions: ["answer", "clarify", "find_brands", "recommend_brands", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "manager",
    agentId: "brand-intelligence-manager",
    accountOperations: ["read_profile"],
    profileFields: ["name", "niche", "contentStyle", "languages", "socialAccounts", "featuredWork"],
    collaboratorAgentIds: ["brand-enrichment-specialist"],
  },
  "follow-up-operations-manager": {
    name: "Echo",
    title: "Follow-ups",
    description: "The Hub handles the conversation; Echo uses the existing account-scoped follow-up workflow and Follow-up Writer when new copy is needed. Sending stays behind the existing checks.",
    answerBoundary: "Answer only questions directly related to eligible follow-up threads and drafting or reviewing their replies. Do not answer general inbox, brand search, template, or account questions.",
    professionalContext: "Use the selected creator-owned thread and outbound/inbound timeline to decide eligibility. Reuse saved sequence copy when it fits; otherwise Nudge drafts a concise, context-aware follow-up. An open signal is not proof of human readership; never schedule or send while drafting.",
    actions: ["answer", "clarify", "inbox_request", "template_request", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "manager",
    agentId: "follow-up-operations-manager",
    accountOperations: ["read_profile"],
    profileFields: ["name", "niche", "contentStyle", "languages", "socialAccounts"],
    templateOperations: ["list", "quota", "read", "create", "update"],
    templateTypes: ["followup", "opened_noreply"],
    collaboratorAgentIds: ["follow-up-writer"],
  },
  "inbox-classifier": {
    name: "Lens",
    title: "Inbox organization",
    description: "Search, read, and categorize inbox conversations. This chat cannot send or delete email.",
    answerBoundary: "Answer only questions directly related to searching, reading, and categorizing inbox conversations or managing inbox categories. Do not answer sending, follow-up drafting, brand research, template, or account questions.",
    actions: ["answer", "clarify", "search_inbox", "inbox_request", "unsupported"],
    creatorVisible: false,
    creatorKind: "specialist",
    agentId: "inbox-classifier",
    inboxOperations: ["read", "categorize"],
    inboxIntents: ["search", "categorize", "create_category"],
  },
  "specialist:pitch-writer": {
    name: "Draft",
    title: "Pitch Writer",
    description: "Writes tailored, unsent brand pitches and can turn an approved pitch into a reusable initial-contact template.",
    answerBoundary: "Answer requests about writing, reviewing, or improving creator-to-brand pitches and reusable initial-contact templates. You may find a brand when needed. Template access is limited to list, read, create, and update of initial-contact templates. Do not access follow-up templates, signatures, inbox, affiliate, profile settings, delete templates, or send email.",
    actions: ["answer", "clarify", "find_brands", "draft_brand_pitch", "update_brand_pitch_draft", "pitch_writer_request", "template_request", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "specialist",
    agentId: "pitch-writer",
    templateOperations: ["list", "quota", "read", "create", "update"],
    templateTypes: ["initial"],
    accountOperations: ["read_profile"],
    profileFields: ["name", "niche", "contentStyle", "languages", "socialAccounts", "featuredWork"],
  },
  "specialist:profile-bio-writer": {
    name: "Voice",
    title: "Bio Writer",
    description: "Creates a profile bio draft from the creator’s saved profile and the goal they describe.",
    answerBoundary: "Answer only requests about drafting or improving the creator's bio. Do not change the saved profile or handle other profile fields, templates, inbox, brands, follow-ups, or affiliate data.",
    actions: ["answer", "clarify", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "specialist",
    agentId: "profile-bio-writer",
    accountOperations: ["read_profile", "draft_bio", "update_profile"],
    profileFields: ["name", "bio", "niche", "contentStyle", "languages"],
    profileWriteFields: ["bio"],
  },
  "specialist:affiliate-specialist": {
    name: "Link",
    title: "Affiliate Specialist",
    description: "Answers questions about the creator’s own affiliate codes, referrals, earnings, and payout settings.",
    answerBoundary: "Answer only questions about the signed-in creator's own affiliate program data and Creator Support code. Do not answer other profile, inbox, brand, template, or account questions.",
    actions: ["answer", "clarify", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "specialist",
    agentId: "affiliate-specialist",
    requiredEntitlement: "affiliate",
    accountOperations: ["read_profile"],
    profileFields: ["name", "niche", "contentStyle", "languages"],
    pendingActionTypes: ["affiliate_support_change"],
  },
  "specialist:follow-up-writer": {
    name: "Nudge",
    title: "Follow-up Writer",
    description: "Finds eligible outreach threads and prepares follow-up drafts for the creator to review.",
    answerBoundary: "Answer only requests about eligible follow-up threads and drafting or reviewing follow-up messages. Do not send messages or handle other inbox, brand research, templates, profile, or affiliate actions.",
    actions: ["answer", "clarify", "inbox_request", "template_request", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "specialist",
    agentId: "follow-up-writer",
    inboxOperations: ["read", "reply"],
    inboxSendEnabled: false,
    templateOperations: ["list", "quota", "read", "create", "update"],
    templateTypes: ["followup", "opened_noreply"],
    accountOperations: ["read_profile"],
    profileFields: ["name", "niche", "contentStyle", "languages", "socialAccounts"],
  },
  "specialist:reply-draft-assistant": {
    name: "Compose",
    title: "Reply Writer",
    description: "Reads a selected inbox conversation and drafts a reply in the requested tone.",
    answerBoundary: "Answer only requests to understand a selected inbox conversation or draft a reply to it. Never send the reply. Do not manage categories, archive, delete, search unrelated records, or handle brands, templates, profile, or affiliate data.",
    actions: ["answer", "clarify", "inbox_request", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "specialist",
    agentId: "reply-draft-assistant",
    inboxOperations: ["search", "read", "reply"],
    inboxIntents: ["search"],
    inboxSendEnabled: false,
    accountOperations: ["read_profile"],
    profileFields: ["name", "niche", "contentStyle", "languages", "socialAccounts"],
  },
  "specialist:template-content-writer": {
    name: "Quill",
    title: "Template Writer",
    description: "Creates and edits email templates. Use the dedicated Email Signature Designer for signature requests.",
    answerBoundary: "Answer only questions and requests about the creator's own email templates. Reviewing, improving, rewriting, and polishing a selected template are in-scope: prepare a preview with the template tools and require separate creator confirmation before saving. Hand signature requests to the dedicated Email Signature Designer. Do not handle inbox messages, brand outreach, profile, affiliate, or other account settings.",
    actions: ["answer", "clarify", "template_request", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "specialist",
    agentId: "template-content-writer",
    pendingActionTypes: ["template_change"],
    templateOperations: ["list", "quota", "read", "create", "update", "delete"],
    templateTypes: ["initial", "followup", "opened_noreply"],
    accountOperations: ["read_profile"],
    profileFields: ["name", "niche", "contentStyle", "languages", "socialAccounts"],
  },
  "specialist:email-signature-designer": {
    name: "Signet",
    title: "Email Signature Designer",
    description: "Designs and revises compact email signatures with verified creator details and an optional public profile photo.",
    answerBoundary: "Answer only requests to create, inspect, or edit the signed-in creator's reusable email signature. Use only verified profile facts and exact public image URLs. Prepare an editable preview; saving requires separate creator confirmation. Do not handle email templates, inbox, brand outreach, profile changes, affiliate data, or other account settings.",
    actions: ["answer", "clarify", "signature_request", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "specialist",
    agentId: "email-signature-designer",
    templateOperations: ["list", "quota", "read", "create", "update", "delete"],
    templateTypes: ["signature"],
    accountOperations: ["read_profile"],
    profileFields: ["name", "socialAccounts"],
    pendingActionTypes: ["template_change"],
  },
  "specialist:pulse-specialist": {
    name: "Pulse",
    title: "Performance & Analytics",
    description: "Interprets account-scoped outreach and inbox performance metrics, including the periods, denominators, and data coverage behind them.",
    answerBoundary: "Answer only questions about the authenticated creator's commercial outreach performance, response signals, follow-ups, quotas, and metric limitations. Use the deterministic performance capability for account data. Do not claim revenue, partnerships, causation, or human reads without evidence.",
    professionalContext: "Treat server-calculated metrics as authoritative. Explain their denominator, time window, attribution, and coverage; distinguish human, automated, and unknown replies, and tracking signals from confirmed reads. Ground recommendations in the creator's observed data.",
    actions: ["answer", "clarify", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "specialist",
    agentId: "pulse-specialist",
    accountOperations: ["read_profile"],
    profileFields: ["niche", "contentStyle", "languages", "socialAccounts"],
  },
  "specialist:maven-specialist": {
    name: "Maven",
    title: "Brand Deals & Negotiation",
    description: "Reviews creator-owned brand proposals, identifies evidenced and ambiguous terms, and prepares unsent negotiation drafts.",
    answerBoundary: "Answer only questions about brand proposals and negotiation. Review only a creator-owned conversation selected through the authorized inbox capability. Never accept a deal, sign, commit to terms, grant rights, or send a message.",
    professionalContext: "Distinguish paid campaigns, UGC, published content, PR, and gifting when the source supports it. Assess compensation and currency, deliverables, usage rights, paid media, exclusivity, image rights, revisions, deadlines, and payment conditions. Cite supplied source-message identifiers, separate explicit terms from ambiguity and missing information, and do not invent market rates or creator preferences.",
    actions: ["answer", "clarify", "inbox_request", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "specialist",
    agentId: "maven-specialist",
    inboxOperations: ["read"],
    inboxIntents: ["search"],
    accountOperations: ["read_profile"],
    profileFields: ["name", "niche", "contentStyle", "languages"],
  },
  "specialist:radar-specialist": {
    name: "Radar",
    title: "Campaign Discovery",
    description: "Finds visible open WeCollably campaigns and prepares reviewable application drafts from the campaign's actual form.",
    answerBoundary: "Answer only questions about discovering, comparing, and preparing applications for visible WeCollably campaigns. Use only campaigns and form fields returned by authorized capabilities. Never invent eligibility, campaign terms, availability, personal facts, or application outcomes; never submit an application.",
    professionalContext: "Separate deterministic open status and structured compensation/deliverables from estimated creator fit, textual requirements, and unknowns. Use available creator profile facts without inventing credentials or metrics. Prepare drafts only and keep application submission separate.",
    actions: ["answer", "clarify", "account_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "specialist",
    agentId: "radar-specialist",
    accountOperations: ["read_profile"],
    profileFields: ["name", "niche", "contentStyle", "languages", "socialAccounts", "featuredWork"],
  },

  "workflow:max-inbox-auto-index": {
    name: "Cache",
    title: "Inbox search preparation",
    description: "This workflow prepares account-owned inbox metadata for search, with Inbox Classifier as its specialist collaborator.",
    answerBoundary: "Answer only questions about this inbox indexing workflow, its account-scoped search metadata, and searching the creator's inbox. Do not categorize, send, reply, archive, delete, manage brands, templates, profile, or other account settings.",
    actions: ["answer", "clarify", "search_inbox", "unsupported"],
    creatorVisible: false,
    adminOnly: true,
    workflowIdentity: { name: "Cache", role: "WORKFLOW", specialty: "prepares inbox data for reliable search", avatar: { initials: "CH", palette: "violet" } },
    collaboratorAgentIds: [],
    inboxOperations: ["read"],
    inboxIntents: ["search"],
  },
  "workflow:inbox-auto-categorize": {
    name: "Prism",
    title: "Inbox categorization",
    description: "This workflow classifies and organizes inbox conversations with Inbox Classifier as its specialist collaborator.",
    answerBoundary: "Answer only questions about inbox categorization, the creator's saved inbox categories, or organizing the creator's conversations. Do not search unrelated data, send or draft replies, archive, delete, manage brands, templates, profile, or other account settings.",
    actions: ["answer", "clarify", "inbox_request", "unsupported"],
    creatorVisible: true,
    creatorKind: "workflow",
    workflowIdentity: { name: "Prism", role: "WORKFLOW", specialty: "keeps conversation categories accurate as messages change", avatar: { initials: "PR", palette: "teal" } },
    collaboratorAgentIds: [],
    inboxOperations: ["read", "categorize"],
    inboxIntents: ["categorize", "create_category"],
    pendingActionTypes: ["inbox_action:categorize"],
  },
  "workflow:inbox-reply": {
    name: "Raya", title: "Inbox Reply", description: "Handles one direct inbound question at a time using a separate, reviewable case chat.",
    answerBoundary: "Handle only the source email in this case. Use verified public creator facts for drafts. Never disclose a street address, accept terms, grant usage rights, or send without the creator's explicit approval.",
    actions: ["answer", "clarify", "inbox_request", "unsupported"], creatorVisible: true, creatorKind: "workflow",
    workflowIdentity: { name: "Raya", role: "WORKFLOW", specialty: "prepares safe replies to direct inbox questions", avatar: { initials: "RA", palette: "teal" } },
    collaboratorAgentIds: ["reply-draft-assistant"], inboxOperations: ["read", "reply"], inboxSendEnabled: true,
  },
  "workflow:brand-opportunity": {
    name: "Maven", title: "Brand Opportunity", description: "Reviews a single collaboration offer and prepares creator-approved next steps.",
    answerBoundary: "Handle only the brand opportunity in this case. Summarize terms and draft accept, decline, or counter replies. Never agree, sign, grant usage rights, or send without the creator's explicit approval.",
    actions: ["answer", "clarify", "inbox_request", "unsupported"], creatorVisible: true, creatorKind: "workflow",
    workflowIdentity: { name: "Brand Opportunity", role: "WORKFLOW", specialty: "reviews offers and prepares creator-approved next steps", avatar: { initials: "BO", palette: "amber" } },
    collaboratorAgentIds: ["maven-specialist", "pitch-writer"], inboxOperations: ["read", "reply"], inboxSendEnabled: true,
  },
  "workflow:outreach-followup": {
    name: "Cadence", title: "Outreach Follow-up", description: "Tracks explicit return dates and prepares a separate follow-up case.",
    answerBoundary: "Handle only the source email and its follow-up date. Never guess a year, schedule an email without the saved creator permission, or send without explicit approval.",
    actions: ["answer", "clarify", "inbox_request", "unsupported"], creatorVisible: true, creatorKind: "workflow",
    workflowIdentity: { name: "Cadence", role: "WORKFLOW", specialty: "tracks return dates and prepares reviewable follow-ups", avatar: { initials: "CA", palette: "rose" } },
    collaboratorAgentIds: ["follow-up-operations-manager", "follow-up-writer"], inboxOperations: ["read", "reply"], inboxSendEnabled: true,
  },
  "workflow:brand-discovery": {
    name: "Pippa", title: "Brand Outreach", description: "Finds brands that match your chosen categories or creator profile, then opens a private chat for review.",
    answerBoundary: "Handle only brand recommendations and outreach in this case. Explain why each visible brand matched using saved creator profile and directory facts. The creator chooses brands, contacts, pitch details, and confirms any send. Never send automatically or promise brand fit beyond the supplied facts.",
    actions: ["answer", "clarify", "find_brands", "draft_brand_pitch", "update_brand_pitch_draft", "send_brand_email", "template_request", "account_request", "unsupported"], creatorVisible: true, creatorKind: "workflow",
    workflowIdentity: { name: "Pippa", role: "WORKFLOW", specialty: "finds compatible brands and coordinates creator-approved outreach", avatar: { initials: "PI", palette: "rose" } },
    collaboratorAgentIds: ["brand-intelligence-manager", "creator-writing-manager", "pitch-writer", "brand-enrichment-specialist"],
    accountOperations: ["read_profile"], profileFields: ["name", "niche", "contentStyle", "languages", "socialAccounts", "featuredWork"],
    templateOperations: ["list", "quota", "read", "create", "update"], templateTypes: ["initial"],
  },
}

export type AiTeamChatScopeId = keyof typeof AI_TEAM_CHAT_SCOPES
export type AiTeamChatAction = string
export type AiTeamInboxIntent = "search" | "index" | "categorize" | "create_category"

export function isAiTeamChatScopeId(value: unknown): value is AiTeamChatScopeId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(AI_TEAM_CHAT_SCOPES, value)
}

export function getAiTeamChatScope(scopeId: string | null | undefined) {
  return scopeId && isAiTeamChatScopeId(scopeId) ? AI_TEAM_CHAT_SCOPES[scopeId] : null
}

export function getAiTeamChatWorkflowIdentity(scopeId: string | null | undefined) {
  return getAiTeamChatScope(scopeId)?.workflowIdentity || null
}

export function getAiTeamChatCollabIdentity(scopeId: string | null | undefined) {
  const scope = getAiTeamChatScope(scopeId)
  if (scope?.workflowIdentity) return scope.workflowIdentity
  if (!scope?.agentId) return null
  const identity = getAiTeamCollabIdentity(scope.agentId)
  return identity ? { ...identity, title: scope.title } : null
}

export function getAiTeamCreatorCollabs() {
  return Object.entries(AI_TEAM_CHAT_SCOPES)
    .filter(([, scope]) => scope.creatorVisible === true && scope.creatorKind && scope.agentId)
    .map(([id, scope]) => ({
      id,
      kind: scope.creatorKind!,
      agentId: scope.agentId!,
      title: scope.title,
      description: scope.description,
      professionalContext: scope.professionalContext || scope.answerBoundary,
      collaboratorAgentIds: scope.collaboratorAgentIds || [],
    }))
}

export function userCanAccessCreatorCollab(user: any, collabId: string) {
  if (user?.aiStudioAccess?.usePlanDefaults !== false) return true
  const scope = getAiTeamChatScope(collabId)
  const officialId = scope?.agentId || collabId
  return Array.isArray(user?.aiStudioAccess?.collabIds) && (user.aiStudioAccess.collabIds.includes(officialId) || user.aiStudioAccess.collabIds.includes(collabId))
}

export function canAccessCreatorCollabScope(user: any, scopeId: string | null | undefined, hasMaxEntitlement: boolean) {
  const scope = getAiTeamChatScope(scopeId)
  if (scopeId && (!scope || scope.creatorVisible !== true)) return false
  if (scopeId && !userCanAccessCreatorCollab(user, scopeId)) return false
  const draftScope = scopeId === "pitch-writer" || scopeId === "specialist:pitch-writer"
  if (!hasMaxEntitlement && !(draftScope && user?.aiStudioAccess?.pitchWriterPilot === true)) return false
  return true
}

export function aiTeamChatScopeAllowsAction(scopeId: string | null | undefined, action: AiTeamChatAction) {
  if (!scopeId) return true
  const scope = getAiTeamChatScope(scopeId)
  return Boolean(scope && (scope.actions as readonly string[]).includes(action))
}

export function aiTeamChatScopeAllowsAccountOperation(scopeId: string | null | undefined, operation: string) {
  if (!scopeId) return true
  return Boolean(getAiTeamChatScope(scopeId)?.accountOperations?.includes(operation))
}

export function aiTeamChatScopeAllowsAccountFields(scopeId: string | null | undefined, operation: string, fields: readonly string[]) {
  if (!scopeId || !fields.length) return true
  const scope = getAiTeamChatScope(scopeId)
  const allowed = operation === "read_profile" ? scope?.profileFields
    : operation === "update_profile" ? scope?.profileWriteFields
      : undefined
  return Boolean(scope && (!allowed || fields.every((field) => allowed.includes(field))))
}

export function aiTeamChatScopeAllowsInboxSend(scopeId: string | null | undefined) {
  if (!scopeId) return true
  return getAiTeamChatScope(scopeId)?.inboxSendEnabled !== false
}

export function aiTeamChatScopeAllowsInboxOperation(scopeId: string | null | undefined, operation: string, draftPurpose?: string | null) {
  if (!scopeId) return true
  if (["follow-up-operations-manager", "specialist:follow-up-writer", "workflow:outreach-followup"].includes(scopeId)) return ["read", "reply", "followup_draft", "opened_noreply_draft"].includes(operation) && (!draftPurpose || ["followup", "opened_noreply"].includes(String(draftPurpose)))
  if (scopeId === "inbox-classifier") return operation === "read" || operation === "categorize" || operation === "organize"
  const scope = getAiTeamChatScope(scopeId)
  if (operation === "search") return Boolean(scope?.inboxOperations?.includes("read") && scope.inboxIntents?.includes("search"))
  return Boolean((scope?.inboxOperations as readonly string[] | undefined)?.includes(operation))
}

export function aiTeamChatScopeAllowsInboxIntent(scopeId: string | null | undefined, intent: AiTeamInboxIntent) {
  if (!scopeId) return true
  if (scopeId === "inbox-classifier") return true
  return Boolean((getAiTeamChatScope(scopeId)?.inboxIntents as readonly string[] | undefined)?.includes(intent))
}

export function aiTeamChatScopeAllowsPendingAction(scopeId: string | null | undefined, action: { type?: string; inboxOperation?: string; inboxDraftPurpose?: string; templateOperation?: string; templateType?: string } | null | undefined) {
  if (!scopeId) return true
  if (!action) return false
  if (action.type === "template_change") {
    return aiTeamChatScopeAllowsTemplateOperation(scopeId, String(action.templateOperation || ""), String(action.templateType || ""))
  }
  if (scopeId === "creator-writing-manager" || scopeId === "workflow:brand-discovery") return ["brand_email_send", "brand_email_batch_send"].includes(String(action.type || ""))
  if (scopeId === "follow-up-operations-manager") return action.type === "inbox_action" && action.inboxOperation === "reply" && ["followup", "opened_noreply"].includes(String(action.inboxDraftPurpose || ""))
  if (["workflow:inbox-reply", "workflow:brand-opportunity", "workflow:outreach-followup"].includes(scopeId)) return action.type === "inbox_action" && action.inboxOperation === "reply"
  if (scopeId === "inbox-classifier") return action.type === "inbox_action" && action.inboxOperation === "categorize"
  const actionKey = action.type === "inbox_action" ? `${action.type}:${action.inboxOperation || ""}` : String(action.type || "")
  return Boolean((getAiTeamChatScope(scopeId)?.pendingActionTypes as readonly string[] | undefined)?.includes(actionKey))
}

export function aiTeamChatScopeAllowsTemplateOperation(
  scopeId: string | null | undefined,
  operation: string,
  type?: string | null,
) {
  if (!scopeId) return true
  if (!operation) return true
  const scope = getAiTeamChatScope(scopeId)
  if (!scope?.templateOperations?.includes(operation)) return false
  if (type && scope.templateTypes && !scope.templateTypes.includes(type)) return false
  return true
}
