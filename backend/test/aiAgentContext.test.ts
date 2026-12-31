import test from "node:test"
import assert from "node:assert/strict"
import { AI_AGENT_CONTEXT_VERSION, composeSharedAgentSystemPrompt } from "../src/services/aiAgentContext.js"
import { AI_AGENT_MODEL_CONFIG, AI_TEAM_AGENTS, AI_TEAM_COLLAB_IDENTITIES, getAiAgentInputContract } from "../src/services/aiTeamCatalog.js"
import { buildLlmFirstHubContext, campaignPublicRecord, createLlmFirstResponsesHubTools, emailAnalysisPayload, sanitizeCampaignDraftAnswers, scopeHandoffFallback, shouldUseCreatorAccountManager } from "../src/services/aiTeamManager.js"
import { listAiTeamCapabilityDefinitions, listAiTeamWorkflowDefinitions } from "../src/services/aiTeamWorkflowRegistry.js"
import { aiTeamChatScopeAllowsInboxIntent, aiTeamChatScopeAllowsInboxOperation, getAiTeamCreatorCollabs } from "../src/services/aiTeamChatScopes.js"

test("shared agent context is versioned, segmented, and does not copy private creator fields", () => {
  const prompt = composeSharedAgentSystemPrompt({
    agentId: "maven-specialist",
    systemPrompt: "Return structured proposal analysis.",
    user: { firstName: "Ava", niche: "beauty", email: "private@example.test", address: { street: "secret" }, password: "secret" },
  })
  assert.match(prompt, new RegExp(AI_AGENT_CONTEXT_VERSION))
  assert.match(prompt, /WeCollably Core Context/)
  assert.match(prompt, /Agent Context \(maven-specialist\)/)
  assert.match(prompt, /Creator Context/)
  assert.match(prompt, /Task Context/)
  assert.match(prompt, /Relevant Knowledge/)
  assert.match(prompt, /Ava/)
  assert.doesNotMatch(prompt, /private@example\.test|secret/)
  assert.match(prompt, /Conversation language and requested content language may differ/)
  assert.match(prompt, /settings are optional preferences, not prerequisites/)
  assert.match(prompt, /change only the requested aspects/)
})

test("Hub scope context includes a compact collaborator directory and professional coordinator context", () => {
  const context = JSON.parse(buildLlmFirstHubContext({
    prompt: "Can you help me find a brand?",
    conversation: { collabId: "creator-account-manager", messages: [] },
    creatorMemory: [], platformKnowledge: [], scopeGuardReason: "",
  }))
  const directory = context.conversationContext.collaboratorDirectory
  assert.match(directory.authority, /do not grant permission|does not grant permission/i)
  assert.ok(directory.collaborators.some((item: any) => item.name === "Hub"))
  assert.ok(directory.collaborators.some((item: any) => item.name === "Scout" && item.scope.includes("recommendations")))
  assert.match(context.executionContext.chatScope.professionalContext, /exact user-approved values/)
  assert.deepEqual(context.executionContext.chatScope.collaborators.map((item: any) => item.name), ["Orbit", "Voice"])
})

test("out-of-scope guidance recommends a collaborator without transferring or losing a pending task", () => {
  const message = scopeHandoffFallback("en", { kind: "collab_scope_guidance", targetType: "collab", targetCollabId: "brand-intelligence-manager", targetLabel: "Find & research brands" } as any, "Profile & Account", true)
  assert.match(message, /Find & research brands/)
  assert.match(message, /nothing was transferred automatically/i)
  assert.match(message, /pending task remains preserved/i)
  const hubSuggestion = scopeHandoffFallback("pt", null, "Follow-ups", false)
  assert.match(hubSuggestion, /Hub pode ajudar/)
  assert.match(hubSuggestion, /Nenhuma ação foi executada nem transferida/)
})

test("new specialist models and admin contracts use the central catalog", () => {
  assert.deepEqual(AI_AGENT_MODEL_CONFIG["pulse-specialist"], { model: "gpt-6-luna", reasoningEffort: "low" })
  assert.deepEqual(AI_AGENT_MODEL_CONFIG["maven-specialist"], { model: "gpt-6.1-sol", reasoningEffort: "medium" })
  assert.deepEqual(AI_AGENT_MODEL_CONFIG["radar-specialist"], { model: "gpt-6-luna", reasoningEffort: "low" })
  for (const id of ["pulse-specialist", "maven-specialist", "radar-specialist"]) {
    assert.ok(AI_TEAM_AGENTS.some((agent) => agent.id === id))
    assert.ok(AI_TEAM_COLLAB_IDENTITIES[id as keyof typeof AI_TEAM_COLLAB_IDENTITIES])
    assert.ok(getAiAgentInputContract(id))
  }
  assert.equal(getAiAgentInputContract("profile-bio-writer")?.fields.find((field) => field.name === "bioObjective")?.requirement, "optional")
  assert.equal(getAiAgentInputContract("profile-bio-writer")?.fields.find((field) => field.name === "outputLanguage")?.requirement, "optional")
  assert.equal(getAiAgentInputContract("pitch-writer")?.fields.find((field) => field.name === "writingPreferences")?.requirement, "optional")
  assert.equal(getAiAgentInputContract("template-content-writer")?.fields.find((field) => field.name === "writingPreferences")?.requirement, "optional")
  assert.equal(getAiAgentInputContract("email-signature-designer")?.fields.find((field) => field.name === "creatorInstruction")?.requirement, "optional")
  assert.equal(getAiAgentInputContract("pulse-specialist")?.fields.find((field) => field.name === "question")?.requirement, "optional")
})

test("specialist context adds professional methods without copying Hub history", () => {
  const pitchContext = composeSharedAgentSystemPrompt({ agentId: "pitch-writer", systemPrompt: "Return pitch JSON.", user: { niche: "beauty" } })
  assert.match(pitchContext, /ethical prospecting and persuasive business writing/)
  assert.match(pitchContext, /PR\/gifting, UGC/)
  assert.doesNotMatch(pitchContext, /previousStructuredResults|recentMessages|pendingActions/)
  const dealContext = composeSharedAgentSystemPrompt({ agentId: "maven-specialist", systemPrompt: "Return deal JSON." })
  assert.match(dealContext, /usage\/paid-media rights, exclusivity/)
  const followupContext = composeSharedAgentSystemPrompt({ agentId: "follow-up-writer", systemPrompt: "Return draft JSON." })
  assert.match(followupContext, /An open signal is not proof/)
})

test("Hub discovery exposes optional Pulse, Maven, and Radar tools without invoking them", () => {
  const tools = createLlmFirstResponsesHubTools({
    settings: { inboxReadEnabled: true },
    conversation: { collabId: null },
    userId: "507f1f77bcf86cd799439011",
    user: { _id: "507f1f77bcf86cd799439011", role: "Creator", plan: "max" },
  })
  const names = new Set(tools.map((tool) => tool.name))
  const specialistNames = ["pulse_read_performance", "maven_review_proposal", "radar_search_campaigns", "radar_read_campaign", "radar_read_applications", "radar_prepare_application"]
  for (const name of specialistNames) assert.ok(names.has(name), name)
  assert.ok(tools.filter((tool) => specialistNames.includes(tool.name)).every((tool) => tool.deferred))
  const accountScopedTools = createLlmFirstResponsesHubTools({
    settings: { inboxReadEnabled: true },
    conversation: { collabId: "creator-account-manager" },
    userId: "507f1f77bcf86cd799439011",
    user: { _id: "507f1f77bcf86cd799439011", role: "Creator", plan: "max" },
  })
  assert.equal(accountScopedTools.some((tool) => ["pulse_read_performance", "radar_search_campaigns"].includes(tool.name)), false)
  const scoutTools = createLlmFirstResponsesHubTools({
    settings: { brandSearchEnabled: true },
    conversation: { collabId: "brand-intelligence-manager" },
    userId: "507f1f77bcf86cd799439011",
    user: { _id: "507f1f77bcf86cd799439011", role: "Creator", plan: "max" },
  })
  assert.ok(scoutTools.some((tool) => tool.name === "hub_capability_recommend_brands"))
  const toolByName = new Map(tools.map((tool) => [tool.name, tool]))
  assert.deepEqual(toolByName.get("hub_capability_draft_brand_pitch")?.parameters.required, ["responseLanguage"])
  assert.deepEqual(toolByName.get("hub_capability_profile_bio_writer")?.parameters.required, ["responseLanguage"])
  assert.deepEqual(toolByName.get("pulse_read_performance")?.parameters.required, [])
  assert.deepEqual(toolByName.get("maven_review_proposal")?.parameters.required, [])
  assert.deepEqual(toolByName.get("radar_search_campaigns")?.parameters.required, [])
  assert.deepEqual(toolByName.get("radar_prepare_application")?.parameters.required, ["campaignId"])
})

test("Pulse, Maven, and Radar appear in the creator Collabs directory with only their scoped tools", async () => {
  const creatorSpecialists = getAiTeamCreatorCollabs().filter((collab) => collab.kind === "specialist")
  const visibleIds = new Set(creatorSpecialists.map((collab) => collab.id))
  for (const id of ["specialist:pulse-specialist", "specialist:maven-specialist", "specialist:radar-specialist"]) {
    assert.ok(visibleIds.has(id), `${id} must be returned by the creator Collabs directory`)
  }

  const user = { _id: "507f1f77bcf86cd799439011", role: "Creator", plan: "max" }
  const discover = (collabId: string, settings: Record<string, unknown> = {}) => new Set(createLlmFirstResponsesHubTools({
    userId: user._id, user, settings, conversation: { collabId },
  }).map((tool) => tool.name))
  const pulse = discover("specialist:pulse-specialist")
  assert.ok(pulse.has("pulse_read_performance"))
  assert.equal(pulse.has("maven_review_proposal"), false)
  assert.equal(pulse.has("radar_search_campaigns"), false)

  const maven = discover("specialist:maven-specialist", { inboxReadEnabled: true })
  assert.ok(maven.has("maven_review_proposal"))
  assert.ok(maven.has("maven_search_inbox"), "Maven can use the existing read-only inbox search before analyzing a proposal")
  assert.equal(maven.has("hub_route_search_inbox"), false, "Maven search returns results to the LLM loop instead of stopping at the interactive selector workflow")
  const mavenSearch = createLlmFirstResponsesHubTools({ userId: user._id, user, settings: { inboxReadEnabled: true }, conversation: { collabId: "specialist:maven-specialist" } }).find((tool) => tool.name === "maven_search_inbox")
  assert.deepEqual(mavenSearch?.parameters.required, ["query"])
  assert.equal(mavenSearch?.permission, "creator.inbox.read")
  assert.equal(mavenSearch?.workflowId, "creator.inbox.search")
  assert.equal(aiTeamChatScopeAllowsInboxIntent("specialist:maven-specialist", "search"), true)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("specialist:maven-specialist", "read"), true)
  assert.equal(maven.has("pulse_read_performance"), false)
  assert.equal(maven.has("radar_search_campaigns"), false)
  assert.equal(discover("specialist:maven-specialist").has("maven_review_proposal"), true, "Maven can analyze creator-supplied terms without inbox permission")
  assert.equal(discover("specialist:maven-specialist").has("maven_search_inbox"), false, "inbox search remains behind inbox read permission")
  const replyOnly = discover("specialist:maven-specialist", { inboxReplyEnabled: true })
  assert.equal(replyOnly.has("maven_search_inbox"), false, "reply permission alone does not grant inbox search")
  assert.equal(replyOnly.has("maven_review_proposal"), true, "creator-supplied proposal terms do not grant inbox access")

  const radar = discover("specialist:radar-specialist")
  for (const name of ["radar_search_campaigns", "radar_read_campaign", "radar_read_applications", "radar_prepare_application"]) assert.ok(radar.has(name), name)
  assert.equal(radar.has("pulse_read_performance"), false)
  assert.equal(radar.has("maven_review_proposal"), false)
  const radarWithoutRole = new Set(createLlmFirstResponsesHubTools({
    userId: user._id, user: { _id: user._id, plan: "max" }, settings: {}, conversation: { collabId: "specialist:radar-specialist" },
  }).map((tool) => tool.name))
  assert.equal(radarWithoutRole.has("radar_search_campaigns"), false, "Radar tools require the creator workspace role")

  const link = createLlmFirstResponsesHubTools({
    userId: user._id,
    user: { ...user, affiliateEnabled: true, affiliateAccessSetByAdmin: true },
    settings: {}, conversation: { collabId: "specialist:affiliate-specialist" },
  })
  assert.ok(link.some((tool) => tool.name === "link_read_affiliate_data"), "Link exposes the existing account-scoped affiliate service directly")
  let affiliateRead: { userId: string; sections: readonly string[]; options?: { ensureCodes?: boolean; backfillCommissions?: boolean } } | null = null
  const linkWithAdapter = createLlmFirstResponsesHubTools({
    userId: user._id,
    user: { ...user, affiliateEnabled: true, affiliateAccessSetByAdmin: true },
    settings: {}, conversation: { collabId: "specialist:affiliate-specialist" }, prompt: "Show my codes.",
    affiliateDependencies: {
      hasAccess: async (userId) => userId === user._id,
      readSnapshot: async (userId, sections, options) => {
        affiliateRead = { userId, sections, options }
        return { referralCode: "CREATOR-1", supportCodes: [{ code: "HELP-1", label: "Public" }] }
      },
    },
  }).find((tool) => tool.name === "link_read_affiliate_data")
  assert.ok(linkWithAdapter)
  const affiliateReceipt: any = await linkWithAdapter.execute({ operation: "read", sections: ["codes"], responseLanguage: "en" })
  assert.equal(affiliateReceipt.ok, true)
  assert.equal(affiliateReceipt.snapshot.referralCode, "CREATOR-1")
  assert.deepEqual(affiliateRead, { userId: user._id, sections: ["codes"], options: { ensureCodes: false, backfillCommissions: false } })
  const unsafeSupportChange: any = await linkWithAdapter.execute({ operation: "prepare_support_change", supportCode: "HELP-1", responseLanguage: "en" })
  assert.equal(unsafeSupportChange.ok, false, "support code must be in the current turn before preparing confirmation")
  assert.equal(unsafeSupportChange.error, "support_code_must_be_supplied_in_current_message")
  const linkWithoutEntitlement = createLlmFirstResponsesHubTools({
    userId: user._id, user, settings: {}, conversation: { collabId: "specialist:affiliate-specialist" },
  })
  assert.equal(linkWithoutEntitlement.some((tool) => tool.name === "link_read_affiliate_data"), false, "Link data remains behind affiliate entitlement")

  const mavenReview = createLlmFirstResponsesHubTools({ userId: user._id, user, settings: {}, conversation: { collabId: "specialist:maven-specialist" } }).find((tool) => tool.name === "maven_review_proposal")
  assert.ok(mavenReview)
  assert.equal((mavenReview?.parameters.properties as any)?.proposalText?.maxLength, 6000)
  assert.equal(createLlmFirstResponsesHubTools({ userId: user._id, user, settings: {}, conversation: { collabId: "specialist:maven-specialist" } }).some((tool) => tool.name === "maven_search_inbox"), false, "Maven's inbox search remains behind explicit read permission")
})

test("Compass avoids a second model interpretation when the Hub supplied an account operation", () => {
  assert.equal(shouldUseCreatorAccountManager({ plan: { accountOperation: "update_profile" } as any }), false)
  assert.equal(shouldUseCreatorAccountManager({ plan: { accountOperation: "draft_bio" } as any }), false)
  assert.equal(shouldUseCreatorAccountManager({ plan: { accountOperation: "" } as any }), true)
  assert.equal(shouldUseCreatorAccountManager({ plan: { accountOperation: "" } as any, directBioSpecialist: true }), false)
})

test("specialized Collab scopes expose only their existing domain capabilities", () => {
  const user = { _id: "507f1f77bcf86cd799439011", role: "Creator", plan: "max" }
  const discover = (collabId: string, settings: Record<string, unknown>) => new Set(createLlmFirstResponsesHubTools({
    userId: user._id, user, settings, conversation: { collabId },
  }).map((tool) => tool.name))
  const compass = discover("creator-account-manager", {})
  assert.ok(compass.has("hub_capability_account_request"))
  assert.equal(compass.has("hub_capability_find_brands"), false)
  const compassAccount = createLlmFirstResponsesHubTools({ userId: user._id, user, settings: {}, conversation: { collabId: "creator-account-manager" } }).find((tool) => tool.name === "hub_capability_account_request")
  assert.ok((compassAccount?.parameters.properties as any)?.accountFields?.items?.enum.includes("username"))
  const voiceAccount = createLlmFirstResponsesHubTools({ userId: user._id, user, settings: {}, conversation: { collabId: "specialist:profile-bio-writer" } }).find((tool) => tool.name === "hub_capability_account_request")
  const voiceFields = (voiceAccount?.parameters.properties as any)?.accountFields?.items?.enum as string[]
  assert.deepEqual(voiceFields, ["name", "bio", "niche", "contentStyle", "languages"])
  const voiceOperations = (voiceAccount?.parameters.properties as any)?.accountOperation?.enum as string[]
  assert.equal(voiceOperations.includes("update_profile"), true)
  assert.equal(voiceOperations.includes("update_social_account"), false)
  const signetAccount = createLlmFirstResponsesHubTools({ userId: user._id, user, settings: {}, conversation: { collabId: "specialist:email-signature-designer" } }).find((tool) => tool.name === "hub_capability_account_request")
  assert.deepEqual((signetAccount?.parameters.properties as any)?.accountFields?.items?.enum, ["name", "socialAccounts"], "Signet receives only public signature-relevant profile fields")
  const reach = discover("creator-writing-manager", { brandSearchEnabled: true, brandPitchDraftEnabled: true, brandChatSendEnabled: true })
  assert.ok(reach.has("hub_capability_find_brands"))
  assert.ok(reach.has("hub_capability_draft_brand_pitch"))
  assert.ok(reach.has("hub_capability_send_brand_email"))
  assert.ok(reach.has("hub_capability_template_request"), "Reach can use initial-contact template operations")
  const scout = discover("brand-intelligence-manager", { brandSearchEnabled: true })
  assert.ok(scout.has("hub_capability_find_brands"))
  assert.ok(scout.has("hub_capability_recommend_brands"))
  assert.equal(scout.has("hub_capability_draft_brand_pitch"), false)
  const scoutTools = createLlmFirstResponsesHubTools({ userId: user._id, user, settings: { brandSearchEnabled: true }, conversation: { collabId: "brand-intelligence-manager" } })
  assert.ok(scoutTools.some((tool) => tool.name === "scout_read_brand_contact_history"), "Scout can read the existing account-scoped successful-outreach history")
  assert.equal(scoutTools.some((tool) => tool.name === "scout_read_brand_contact_history" && tool.permission !== "creator.brand.search"), false)
  const echo = discover("follow-up-operations-manager", { inboxReadEnabled: true, inboxReplyEnabled: true })
  assert.ok(echo.has("hub_capability_inbox_request"))
  assert.equal(echo.has("hub_capability_send_brand_email"), false)
  const echoInbox = createLlmFirstResponsesHubTools({ userId: user._id, user, settings: { inboxReadEnabled: true, inboxReplyEnabled: true }, conversation: { collabId: "follow-up-operations-manager" } }).find((tool) => tool.name === "hub_capability_inbox_request")
  const echoInboxOperation = (echoInbox?.parameters.properties as any)?.inboxOperation
  assert.equal(echoInboxOperation.enum.includes("search"), false, "Echo's follow-up operation searches only eligible no-reply threads")
  assert.ok(echoInboxOperation.enum.includes("followup_draft"))
  assert.equal(echoInboxOperation.enum.includes("archive"), false)
  assert.deepEqual((echoInbox?.parameters.properties as any)?.inboxSendNow?.enum, undefined, "Echo send choices remain controlled by existing explicit-send permission")
  const nudgeInbox = createLlmFirstResponsesHubTools({ userId: user._id, user, settings: { inboxReadEnabled: true, inboxReplyEnabled: true }, conversation: { collabId: "specialist:follow-up-writer" } }).find((tool) => tool.name === "hub_capability_inbox_request")
  assert.deepEqual((nudgeInbox?.parameters.properties as any)?.inboxSendNow?.enum, [false], "Nudge cannot send directly")
  assert.equal(aiTeamChatScopeAllowsInboxOperation("specialist:follow-up-writer", "read"), true)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("specialist:follow-up-writer", "reply", "followup"), true)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("specialist:follow-up-writer", "reply", "initial"), false)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("specialist:follow-up-writer", "archive"), false)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("specialist:reply-draft-assistant", "search"), true)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("specialist:reply-draft-assistant", "archive"), false)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("follow-up-operations-manager", "read"), true)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("follow-up-operations-manager", "search"), false)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("follow-up-operations-manager", "followup_draft"), true)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("specialist:follow-up-writer", "search"), false)
})

test("Radar draft answers enforce the existing form contract and never invent required values", () => {
  const validated = sanitizeCampaignDraftAnswers([
    { id: "bio", type: "textarea", required: true },
    { id: "rate", type: "number", required: true },
    { id: "channel", type: "select", required: true, options: ["Instagram", "TikTok"] },
    { id: "email", type: "email" },
    { id: "consent", type: "checkbox", required: true },
  ], {
    bio: "Creator facts supplied by the user.", rate: "not a number", channel: "YouTube", email: "bad-email", consent: false, extra: "ignored",
  })
  assert.deepEqual(validated.answers, { bio: "Creator facts supplied by the user.", rate: "", channel: "", email: "", consent: false })
  assert.deepEqual(validated.invalidFieldIds, ["rate", "channel", "email", "consent"])
  assert.deepEqual(validated.missingRequiredFieldIds, ["rate", "channel", "consent"])
})

test("campaign serialization preserves structured compensation and deterministic availability", () => {
  const campaign = campaignPublicRecord({
    _id: "507f1f77bcf86cd799439012", brandId: "507f1f77bcf86cd799439013", status: "open",
    compensation: { type: "paid", minUsd: 500, maxUsd: 900, details: "Two assets" },
    deliverables: ["reels", "stories"], creatorSlots: 4, acceptedCount: 1,
    applicationDeadline: new Date(Date.now() + 86_400_000),
  }, { name: "Studio Brand", tags: ["beauty"] })
  assert.equal(campaign.compensation.type, "paid")
  assert.equal(campaign.compensation.minUsd, 500)
  assert.deepEqual(campaign.deliverables, ["reels", "stories"])
  assert.equal(campaign.backendOpenNow, true)
  assert.equal(campaign.remainingSlots, 3)
})

test("Lens persists the added commercial triage fields without reclassification logic", () => {
  const payload = emailAnalysisPayload({ key: "k", conversationId: {} as any, messageId: {} as any, contentHash: "hash", subject: "Proposal", text: "", createdAt: new Date() }, {
    key: "k", categoryName: "Work", confidence: 0.9, reason: "proposal", intent: "brand_deal", summary: "", requestedAction: "reply", urgency: "high", sentiment: "neutral", brands: [], products: [], dates: [],
    replyTriage: { commercialNature: "paid", importance: "high", needsReply: true, requestsRate: true, requestsCounterproposal: false, hasContentApprovalOrRevision: false, deadlineConfidence: 0.8, responseType: "human", route: "brand_opportunity", confidence: 0.9, responseLanguage: "en", reason: "terms", isBulkMarketing: false, isOutOfOffice: false, proposedFollowupDate: "", followupDateNeedsYearConfirmation: false, asksForPublicSocialHandle: false, requestedSocialPlatforms: [], giftedProductOffer: false, noObligationDetected: false, hasCollaborationProposal: true, requestsShippingAddress: false, hasPaymentOrCompensation: true, hasRequiredContentDeliverable: false, hasContractOrLegalTerms: false, hasUsageRightsOrExclusivity: false, hasDeadlineOrCommitment: false, requiresCreatorAction: true },
  } as any)
  assert.equal(payload.replyTriage.commercialNature, "paid")
  assert.equal(payload.replyTriage.importance, "high")
  assert.equal(payload.replyTriage.needsReply, true)
  assert.equal(payload.replyTriage.requestsRate, true)
  assert.equal(payload.replyTriage.deadlineConfidence, 0.8)
})

test("new specialist capabilities point to registered workflows", () => {
  const workflows = new Set(listAiTeamWorkflowDefinitions().map((workflow) => workflow.id))
  for (const capability of listAiTeamCapabilityDefinitions().filter((item) => item.id.startsWith("creator.analytics.") || item.id.startsWith("creator.brand_deal.") || item.id.startsWith("creator.campaign."))) {
    assert.equal(capability.status, "implemented")
    assert.ok(capability.workflowId && workflows.has(capability.workflowId), capability.id)
  }
})
