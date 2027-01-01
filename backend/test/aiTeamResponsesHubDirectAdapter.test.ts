import test from "node:test"
import assert from "node:assert/strict"
import { buildLlmFirstHubContext, buildSemanticBrandSearchTerms, canUseDraftPilotScope, confirmedPreparedBrandRecipients, createLlmFirstResponsesHubTools, createPersistedConversationResultTool, HUB_SYSTEM_PROMPT, HUB_SYSTEM_PROMPT_VERSION, isExplicitChatSendRequest, matchesDirectoryEntityName, normalizeSourceResultSelection, previousBrandResultIds, tokenize, toolPayloadForMetrics } from "../src/services/aiTeamManager.js"

test("one confirmation reuses the exact recipient set saved on a prepared pending action", () => {
  const eligibleContactEmails = ["One@Example.test", "two@example.test", "one@example.test"]
  assert.deepEqual(confirmedPreparedBrandRecipients({
    preparedActionReady: true, confirmed: true, eligibleContactEmails,
  }), ["one@example.test", "two@example.test"])
  assert.equal(confirmedPreparedBrandRecipients({
    preparedActionReady: false, confirmed: true, eligibleContactEmails,
  }), null)
  assert.equal(confirmedPreparedBrandRecipients({
    preparedActionReady: true, confirmed: false, eligibleContactEmails,
  }), null)
})

test("experimental direct capability schema omits model-authored route and intent sidecars", async () => {
  let dispatched: any = null
  const tools = createLlmFirstResponsesHubTools({
    settings: { brandSearchEnabled: true }, conversation: { messages: [], pendingActions: [], workflowTasks: [] },
    executeRoute: async (action, args, workflowId) => { dispatched = { action, args, workflowId }; return { ok: true } },
  })
  const tool = tools.find((item) => item.name === "hub_capability_find_brands")
  assert.ok(tool)
  const properties = tool.parameters.properties as Record<string, unknown>
  assert.equal(Object.hasOwn(properties, "turnIntent"), false)
  assert.equal(Object.hasOwn(properties, "workflowTaskDecision"), false)
  await tool.execute({ searchTerms: ["home cooking"] })
  assert.equal(dispatched.action, "find_brands")
  assert.equal(dispatched.args.turnIntent, "query")
  assert.equal(dispatched.args.workflowTaskDecision, "none")
  assert.equal(dispatched.workflowId, "creator.brand.directory_search")
})

test("direct capability discovery preserves account feature gates", () => {
  const tools = createLlmFirstResponsesHubTools({
    settings: { brandSearchEnabled: false, brandPitchDraftEnabled: false, brandChatSendEnabled: false },
    conversation: { messages: [], pendingActions: [], workflowTasks: [] },
  })
  assert.equal(tools.some((item) => item.name === "hub_capability_find_brands"), false)
  assert.equal(tools.some((item) => item.name === "hub_capability_recommend_brands"), false)
  assert.equal(tools.some((item) => item.name === "hub_capability_send_brand_email"), false)
})

test("template capability remains available to the LLM-first Hub when permissions allow it", () => {
  const tools = createLlmFirstResponsesHubTools({
    settings: {}, conversation: { messages: [], pendingActions: [], workflowTasks: [] },
  })
  const template = tools.find((item) => item.name === "hub_capability_template_request" && item.workflowId === "creator.templates")
  assert.ok(template)
  assert.deepEqual((template.parameters.properties as any).sourceResultCollection.enum, ["templates", "drafts", null])
})

test("professional pitch requests discover Draft through the registered Hub capability", async () => {
  let dispatched: any = null
  const tools = createLlmFirstResponsesHubTools({
    settings: { brandPitchDraftEnabled: true }, conversation: { messages: [], pendingActions: [], workflowTasks: [] },
    executeRoute: async (action, args, workflowId) => { dispatched = { action, args, workflowId }; return { ok: true } },
  })
  const pitch = tools.find((item) => item.name === "hub_capability_pitch_writer_request")
  assert.ok(pitch)
  assert.equal(pitch.workflowId, "creator.pitch.compose")
  await pitch.execute({ objective: "translate and shorten", requestedContentLanguage: "French", responseLanguage: "en" })
  assert.equal(dispatched.action, "pitch_writer_request")
  assert.equal(dispatched.workflowId, "creator.pitch.compose")
  assert.equal(dispatched.args.objective, "translate and shorten")
  assert.equal(tools.some((item) => item.routeAction === "pitch_writer_request"), true)
  assert.match(HUB_SYSTEM_PROMPT, /Use the registered Pitch Writer/i)
})

test("Draft pilot authorization is restricted to the individually permitted Draft chat", () => {
  const freePilot = { plan: "free", aiStudioAccess: { usePlanDefaults: false, collabIds: ["pitch-writer"], pitchWriterPilot: true } }
  assert.equal(canUseDraftPilotScope(freePilot, "specialist:pitch-writer"), true)
  assert.equal(canUseDraftPilotScope(freePilot, "specialist:profile-bio-writer"), false)
  assert.equal(canUseDraftPilotScope(freePilot, null), false)
  assert.equal(canUseDraftPilotScope({ ...freePilot, aiStudioAccess: { ...freePilot.aiStudioAccess, collabIds: [] } }, "specialist:pitch-writer"), false)
  assert.equal(canUseDraftPilotScope({ ...freePilot, aiStudioAccess: { ...freePilot.aiStudioAccess, pitchWriterPilot: false } }, "specialist:pitch-writer"), false)
})

test("source result selectors share discovery validation and reject coercion or conflicting selectors", () => {
  assert.deepEqual(normalizeSourceResultSelection({ sourceResultReference: "pitch-1", sourceResultSelection: "result" }, "template_request"), {
    ok: true, selection: { reference: "pitch-1", mode: "result", indexes: [], ids: [] },
  })
  assert.equal(normalizeSourceResultSelection({ sourceResultReference: "pitch-1", sourceResultSelection: "indexes", sourceResultCollection: "templates", sourceResultIndexes: [0] }, "template_request").ok, true)
  assert.deepEqual(normalizeSourceResultSelection({ sourceResultReference: 7 }, "template_request"), { ok: false, error: "result_selection_invalid" })
  assert.deepEqual(normalizeSourceResultSelection({ sourceResultReference: "pitch-1", sourceResultSelection: "indexes", sourceResultCollection: "templates", sourceResultIndexes: [0], sourceResultItemIds: ["id"] }, "template_request"), { ok: false, error: "result_selection_invalid" })
  assert.deepEqual(normalizeSourceResultSelection({ sourceResultReference: "pitch-1", sourceResultCollection: "unregistered" }, "template_request"), { ok: false, error: "result_selection_invalid" })
  assert.equal(normalizeSourceResultSelection({ sourceResultReference: "answer-1", sourceResultSelection: "all", sourceResultCollection: "brands" }, "answer").ok, true,
    "generic answer accepts a selector shape, then the persisted-result resolver checks the actual collection")
})

test("inbox organization and follow-up operations are discovered by the Hub under existing permissions", () => {
  const tools = createLlmFirstResponsesHubTools({
    settings: { inboxReadEnabled: true, inboxReplyEnabled: true },
    conversation: { messages: [], pendingActions: [], workflowTasks: [] },
  })
  const inbox = tools.find((item) => item.name === "hub_capability_inbox_request")
  assert.ok(inbox)
  const operations = ((inbox.parameters.properties as any).inboxOperation.enum as string[])
  assert.ok(operations.includes("organize"))
  assert.ok(operations.includes("followup_draft"))
  assert.ok(operations.includes("opened_noreply_draft"))
})

test("direct capability adapter binds a matching pending action to its saved task", async () => {
  let dispatched: any = null
  const conversation = {
    messages: [
      { role: "assistant", content: "Confirm the reviewed action?", createdAt: new Date(), metadata: { kind: "brand_send_contact_picker", pendingActionId: "pending-1", workflowTaskId: "task-1" } },
      { role: "user", content: "Yes, confirm." },
    ],
    pendingActions: [{ actionId: "pending-1", type: "brand_email_batch_send", status: "pending", workflowTaskId: "task-1" }],
    activeWorkflow: { taskId: "task-1", pendingActionId: "pending-1", status: "awaiting_confirmation", action: "send_brand_email", interactionKind: "brand_send_contact_picker" },
  }
  const tools = createLlmFirstResponsesHubTools({
    settings: { brandChatSendEnabled: true }, conversation,
    executeRoute: async (action, args) => { dispatched = { action, args }; return { ok: true } },
  })
  const tool = tools.find((item) => item.name === "hub_capability_send_brand_email")
  assert.ok(tool)
  await tool.execute({ brandNames: ["Sample Brand Cedar"] })
  assert.equal(dispatched.action, "send_brand_email")
  assert.equal(dispatched.args.turnIntent, "pending_reply")
  assert.equal(dispatched.args.workflowTaskDecision, "continue_current")
  assert.equal(dispatched.args.workflowResumeTaskId, "task-1")
})

test("direct capability adapter ignores model-authored execution controls and memory updates", async () => {
  let dispatched: any = null
  const tools = createLlmFirstResponsesHubTools({
    settings: { brandSearchEnabled: true }, conversation: { messages: [], pendingActions: [], workflowTasks: [] },
    executeRoute: async (action, args) => { dispatched = { action, args }; return { ok: true } },
  })
  const tool = tools.find((item) => item.name === "hub_capability_find_brands")
  assert.ok(tool)
  await tool.execute({
    searchTerms: ["ceramics"], turnIntent: "execute", workflowTaskDecision: "resume_paused",
    workflowResumeTaskId: "foreign-task", creatorMemoryUpdatesJson: "spoofed-memory", hubTaskMemoryJson: "{}",
  })
  assert.equal(dispatched.args.turnIntent, "query")
  assert.equal(dispatched.args.workflowTaskDecision, "none")
  assert.equal(dispatched.args.workflowResumeTaskId, "")
  assert.equal(dispatched.args.creatorMemoryUpdatesJson, "[]")
  assert.equal(dispatched.args.hubTaskMemoryJson, "{}")
})

test("Bio Writer is exposed as its own Registry capability and dispatches the real specialist workflow", async () => {
  let dispatched: any = null
  const tools = createLlmFirstResponsesHubTools({
    settings: {}, conversation: { messages: [], pendingActions: [], workflowTasks: [] },
    executeRoute: async (action, args, workflowId) => { dispatched = { action, args, workflowId }; return { ok: true } },
  })
  const bio = tools.find((item) => item.name === "hub_capability_profile_bio_writer")
  assert.ok(bio)
  assert.equal(bio.workflowId, "creator.bio.draft")
  assert.deepEqual(bio.parameters.required, ["responseLanguage"])
  await bio.execute({ objective: "A concise ceramics bio", requestedContentLanguage: "English", responseLanguage: "en", workflowResumeTaskId: "" })
  assert.equal(dispatched.action, "account_request")
  assert.equal(dispatched.workflowId, "creator.bio.draft")
  assert.equal(dispatched.args.bioDraftRoute, "direct_specialist")
  assert.equal(dispatched.args.accountManagerRoute, "direct_tool")
  assert.equal(dispatched.args.requestedContentLanguage, "English")
})

test("Hub writing capabilities can start without optional preferences and omit null options at dispatch", async () => {
  let dispatched: any = null
  const tools = createLlmFirstResponsesHubTools({
    settings: { brandSearchEnabled: true, brandPitchDraftEnabled: true },
    conversation: { messages: [], pendingActions: [], workflowTasks: [] },
    executeRoute: async (action, args, workflowId) => { dispatched = { action, args, workflowId }; return { ok: true } },
  })
  const pitch = tools.find((item) => item.name === "hub_capability_draft_brand_pitch")
  assert.ok(pitch)
  assert.deepEqual(pitch.parameters.required, ["responseLanguage"])
  await pitch.execute({ requestedContentLanguage: null, brandWritingMode: null, searchTerms: null, responseLanguage: "en", workflowResumeTaskId: null })
  assert.equal(dispatched.action, "draft_brand_pitch")
  assert.equal(dispatched.args.turnIntent, "execute")
  assert.equal(Object.hasOwn(dispatched.args, "requestedContentLanguage"), false)
  assert.equal(Object.hasOwn(dispatched.args, "brandWritingMode"), false)
  assert.equal(Object.hasOwn(dispatched.args, "searchTerms"), false)
})

test("profile update and approved bio have direct Registry capability contracts over the existing account handler", async () => {
  const dispatched: any[] = []
  const tools = createLlmFirstResponsesHubTools({
    settings: {}, conversation: { messages: [], pendingActions: [], workflowTasks: [] },
    executeRoute: async (action, args, workflowId) => { dispatched.push({ action, args, workflowId }); return { ok: true } },
  })
  const update = tools.find((item) => item.name === "hub_capability_creator_profile_update")
  const applyBio = tools.find((item) => item.name === "hub_capability_creator_bio_apply")
  assert.ok(update)
  assert.ok(applyBio)
  assert.equal(update.workflowId, "creator.account")
  assert.equal(applyBio.workflowId, "creator.bio.apply")

  await update.execute({ fields: ["niche"], exactValues: { niche: "ceramics" }, responseLanguage: "en", workflowResumeTaskId: "" })
  assert.equal(dispatched[0].action, "account_request")
  assert.equal(dispatched[0].args.accountOperation, "update_profile")
  assert.deepEqual(dispatched[0].args.accountFields, ["niche"])
  assert.equal(dispatched[0].args.profileNiche, "ceramics")

  await applyBio.execute({ approvedBio: "The exact approved ceramics bio.", responseLanguage: "en", workflowResumeTaskId: "" })
  assert.equal(dispatched[1].args.accountOperation, "update_profile")
  assert.deepEqual(dispatched[1].args.accountFields, ["bio"])
  assert.equal(dispatched[1].args.profileBio, "The exact approved ceramics bio.")
})

test("direct capability can resume only a server-listed paused task", async () => {
  let dispatched: any = null
  const tools = createLlmFirstResponsesHubTools({
    settings: { brandSearchEnabled: true },
    conversation: { messages: [], pendingActions: [], workflowTasks: [{ taskId: "paused-task", status: "paused", action: "find_brands" }] },
    executeRoute: async (action, args) => { dispatched = { action, args }; return { ok: true } },
  })
  const search = tools.find((item) => item.name === "hub_capability_find_brands")
  assert.ok(search)
  assert.deepEqual((search.parameters.properties as any).workflowResumeTaskId.enum, ["", "paused-task"])
  await search.execute({ searchTerms: ["ceramics"], workflowResumeTaskId: "unowned-task" })
  assert.equal(dispatched.args.workflowTaskDecision, "none")
  assert.equal(dispatched.args.workflowResumeTaskId, "")
  await search.execute({ searchTerms: ["ceramics"], workflowResumeTaskId: "paused-task" })
  assert.equal(dispatched.args.workflowTaskDecision, "resume_paused")
  assert.equal(dispatched.args.workflowResumeTaskId, "paused-task")
})

test("persisted structured result retrieval is conversation scoped and returns sanitized metadata", async () => {
  const messages = [{ _id: "saved-result-1", role: "assistant", content: "Found Cedar.", metadata: { kind: "brand_recommendations", emails: ["private@example.test"], brands: ["Cedar"] } }]
  const tool = createPersistedConversationResultTool({ messages })
  const found: any = await tool.execute({ reference: "saved-result-1" })
  const missing: any = await tool.execute({ reference: "other-conversation-result" })
  assert.equal(found.__hubCreatorResult.ok, true)
  assert.equal(found.__hubCreatorResult.metadata.kind, "brand_recommendations")
  assert.deepEqual(found.__hubCreatorResult.metadata.brands, ["Cedar"])
  assert.equal(JSON.stringify(found).includes("private@example.test"), false)
  assert.deepEqual(missing, { ok: false, error: "conversation_result_not_found" })
})

test("LLM-first context preserves recent turns and compact structured references for detailed retrieval", () => {
  const message = { _id: "result-1", role: "assistant", content: "A saved draft summary", createdAt: new Date(), metadata: { kind: "email_draft_created", workflowTaskId: "task-1", subject: "A subject", body: "The complete generated email body.", pendingAction: { template: { title: "Nested saved title", body: "Nested saved template content." } } } }
  const longContent = "A complete assistant response. ".repeat(100)
  const context = JSON.parse(buildLlmFirstHubContext({
    prompt: "Can you revise that saved draft?", conversation: { messages: [message, { role: "assistant", content: longContent }], activeWorkflow: null },
    creatorMemory: [{ key: "niche", category: "preference", value: "ceramics", confidence: 1 }], platformKnowledge: [], scopeGuardReason: "",
    availableCapabilities: [{ name: "hub_capability_template_request", domain: "templates" }],
  }))
  assert.equal(context.contextVersion, "hub-context-v1")
  assert.match(context.conversationContext.recentMessages[1].content, /prior message excerpted/)
  assert.ok(context.conversationContext.recentMessages[1].content.length < longContent.length)
  assert.equal(context.creatorContext.persistentMemory[0].value, "ceramics")
  assert.equal(context.executionContext.availableCapabilities[0].name, "hub_capability_template_request")
  assert.equal(context.conversationContext.previousStructuredResults[0].reference, "result-1")
  assert.deepEqual(context.conversationContext.previousStructuredResults[0].collections, [])
  assert.equal(Object.hasOwn(context.conversationContext.previousStructuredResults[0], "deliverables"), false)
  const resultTool = createPersistedConversationResultTool({ _id: "chat-1", userId: "creator-1", messages: [message] }, "creator-1")
  return (resultTool.execute as any)({ reference: "result-1" }).then((result: any) => {
    assert.equal(result.__hubCreatorResult.metadata.body, "The complete generated email body.")
    assert.equal(result.__hubCreatorResult.metadata.pendingAction.template.title, "Nested saved title")
  })
})

test("plain Hub-generated content is addressable as a persisted conversation result", () => {
  const messages = [{ _id: "assistant-content-1", role: "assistant", content: "Hello, Armani Beauty. I create thoughtful skincare reviews.", metadata: null }]
  const context = JSON.parse(buildLlmFirstHubContext({ prompt: "Make that a reusable template", conversation: { messages }, creatorMemory: [], platformKnowledge: [], scopeGuardReason: "" }))
  assert.equal(context.conversationContext.previousStructuredResults[0].reference, "assistant-content-1")
  assert.equal(context.conversationContext.previousStructuredResults[0].kind, "conversation_output")
  assert.equal(Object.hasOwn(context.conversationContext.previousStructuredResults[0], "deliverables"), false)
  const tool = createPersistedConversationResultTool({ _id: "chat-1", userId: "creator-1", messages }, "creator-1")
  assert.equal((tool.execute as any) instanceof Function, true)
  return tool.execute({ reference: "assistant-content-1" }).then((result: any) => {
    assert.equal(result.__hubCreatorResult.text, messages[0].content)
    const foreignScopeTool = createPersistedConversationResultTool({ _id: "chat-2", userId: "creator-2", messages }, "creator-1")
    return foreignScopeTool.execute({ reference: "assistant-content-1" }).then((foreign: any) => assert.deepEqual(foreign, { ok: false, error: "result_scope_mismatch" }))
  })
})

test("Hub has one versioned Creator Manager identity and separates permanent grounding from live context", () => {
  const context = JSON.parse(buildLlmFirstHubContext({
    prompt: "Update my bio", conversation: { messages: [], collabId: "creator-account-manager" },
    creatorMemory: [], platformKnowledge: [{ id: "kb-1", title: "Profile guide", topic: "profile", summary: "Profile settings", body: "Published profile help", kind: "guide", steps: [], version: 1, updatedAt: new Date() } as any],
    scopeGuardReason: "", creatorPlan: "plus", availableCapabilities: [{ name: "hub_capability_creator_profile_update", domain: "creator_profile" }],
  }))
  assert.match(HUB_SYSTEM_PROMPT_VERSION, /^hub-llm-first-v1-/)
  assert.ok(HUB_SYSTEM_PROMPT.length < 3000, "permanent Hub identity and platform grounding should stay compact")
  assert.match(HUB_SYSTEM_PROMPT, /personal AI Creator Manager/)
  assert.match(HUB_SYSTEM_PROMPT, /explicit reference to another platform takes precedence/)
  assert.equal(context.creatorContext.accountRole, "authenticated_creator")
  assert.equal(context.creatorContext.planTier, "plus")
  assert.equal(context.platformContext.retrievedKnowledge[0].title, "Profile guide")
  assert.equal(context.executionContext.chatScope.title, "Profile & Account")
  assert.equal(context.executionContext.availableCapabilities[0].domain, "creator_profile")
  assert.equal(Object.hasOwn(context.executionContext, "loginEmail"), false)
})

test("deferred capability schemas are counted outside the initial model context", () => {
  const metrics = toolPayloadForMetrics([
    { name: "now", domain: "tasks", description: "Immediate", permission: "read", parameters: { type: "object", properties: { tiny: { type: "string" } } }, execute: async () => ({}) },
    { name: "later", domain: "brands", description: "Deferred lookup", permission: "read", deferred: true, parameters: { type: "object", properties: { huge: { type: "string", description: "x".repeat(1000) } } }, execute: async () => ({}) },
  ])
  assert.ok(metrics.deferredCharacters > 1000)
  assert.equal(metrics.deferredCount, 1)
  assert.ok(metrics.initialCharacters < metrics.deferredCharacters)
})

test("short exact names and IDs from prior brand results remain resolvable", () => {
  const shortNames = ["LG", "HP", "GE", "3M"]
  for (const name of shortNames) {
    assert.deepEqual(tokenize(name), [name.toLowerCase()])
    assert.equal(matchesDirectoryEntityName(`Write a pitch for ${name}`, name), true)
    assert.equal(isExplicitChatSendRequest(`Send an email to ${name}`, name), true)
    assert.deepEqual(buildSemanticBrandSearchTerms({ searchTerms: [name] }), [name])
  }
  assert.equal(matchesDirectoryEntityName("Write a pitch for LG", "LGE"), false)
  const ids = ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439012", "507f1f77bcf86cd799439013", "507f1f77bcf86cd799439014"]
  const messages = [{ role: "assistant", metadata: { kind: "brand_recommendations", results: shortNames.map((name, index) => ({ brandId: ids[index], name })) } }]
  for (const [index, name] of shortNames.entries()) assert.deepEqual(previousBrandResultIds(messages, name), [ids[index]])
})
