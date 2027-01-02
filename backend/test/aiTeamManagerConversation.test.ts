import assert from "node:assert/strict"
import test, { afterEach, beforeEach } from "node:test"
import { BRAND_PITCH_BATCH_WRITER_INSTRUCTIONS, BRAND_PITCH_MAX_BODY_CHARS, buildSemanticBrandSearchTerms, createResponsesHubTurn, isExactPendingGeneratedBioApproval, isExactPreviouslyGeneratedProfileValue, isGenericAiFailureTemplateBody, mergeRegisteredCapabilityReceipts, normalizeResponsesHubRouteOutput, recommendBrandsForCreator, reconcileHubCapabilityReceipts, resolvePinnedBrandSendTemplate } from "../src/services/aiTeamManager.js"

const originalApiKey = process.env.OPENAI_API_KEY
beforeEach(() => { process.env.OPENAI_API_KEY = "test-key" })
afterEach(() => {
  if (originalApiKey === undefined) delete process.env.OPENAI_API_KEY
  else process.env.OPENAI_API_KEY = originalApiKey
})

const settings = {
  inboxReadEnabled: true,
  inboxEmbeddingEnabled: true,
  inboxReplyEnabled: true,
  inboxComposeEnabled: true,
  brandSearchEnabled: true,
  brandChatSendEnabled: true,
  brandPitchDraftEnabled: true,
}

test("action-argument deliverable language survives router normalization", () => {
  const plan = normalizeResponsesHubRouteOutput({
    action: "draft_brand_pitch",
    actionArgsJson: JSON.stringify({ requestedContentLanguage: "French", pitchBody: "Bonjour." }),
    requestedContentLanguage: "",
    responseLanguage: "en",
    hubTaskMemoryJson: "{}",
    creatorMemoryUpdatesJson: "[]",
  })
  assert.equal(plan.responseLanguage, "en")
  assert.equal(plan.requestedContentLanguage, "French")
  assert.equal(plan.pitchBody, "Bonjour.")
})

test("Hub only carries exact explicitly discussed email recipients into a pitch draft plan", () => {
  const plan = normalizeResponsesHubRouteOutput({
    action: "draft_brand_pitch",
    actionArgsJson: JSON.stringify({ pitchRecipientEmails: ["PARTNERS@apple.test", "partners@apple.test"] }),
    hubTaskMemoryJson: "{}", creatorMemoryUpdatesJson: "[]",
  })
  assert.deepEqual(plan.pitchRecipientEmails, ["partners@apple.test"])
  const noRecipient = normalizeResponsesHubRouteOutput({
    action: "draft_brand_pitch", actionArgsJson: "{}", hubTaskMemoryJson: "{}", creatorMemoryUpdatesJson: "[]",
  })
  assert.deepEqual(noRecipient.pitchRecipientEmails, [])
})

test("batch Pitch Writer instructions honor requested length without a fixed short-word cap", () => {
  assert.match(BRAND_PITCH_BATCH_WRITER_INSTRUCTIONS, /honoring the creator's requested length/i)
  assert.doesNotMatch(BRAND_PITCH_BATCH_WRITER_INSTRUCTIONS, /concise pitch/i)
  assert.equal(BRAND_PITCH_MAX_BODY_CHARS, 2400)
})

test("Hub arguments control language, template edits, and inbox follow-up operation", () => {
  const template = normalizeResponsesHubRouteOutput({
    action: "template_request",
    responseLanguage: "pt",
    actionArgsJson: JSON.stringify({
      responseLanguage: "pt", templateOperation: "update", templateName: "Launch note",
      templateBody: "New exact body", templateContentRequested: true, templateImageRequested: false,
    }),
    hubTaskMemoryJson: "{}", creatorMemoryUpdatesJson: "[]",
  })
  assert.equal(template.responseLanguage, "pt")
  assert.equal(template.templateOperation, "update")
  assert.equal(template.templateBody, "New exact body")
  assert.equal(template.templateContentRequested, true)
  assert.equal(template.templateImageRequested, false)

  const inbox = normalizeResponsesHubRouteOutput({
    action: "search_inbox",
    responseLanguage: "en",
    actionArgsJson: JSON.stringify({ responseLanguage: "en", inboxSelectionOperation: "archive", inboxSearchTerms: ["PR"] }),
    hubTaskMemoryJson: "{}", creatorMemoryUpdatesJson: "[]",
  })
  assert.equal(inbox.inboxSelectionOperation, "archive")
  assert.deepEqual(inbox.inboxSearchTerms, ["PR"])
})

test("a profile write may reuse only the exact persisted bio from the matching pending draft", () => {
  const conversation = {
    activeWorkflow: { taskId: "bio-task-1", status: "awaiting_confirmation", action: "account_request", interactionKind: "profile_bio_draft" },
    messages: [{ role: "assistant", metadata: { kind: "profile_bio_draft", workflowTaskId: "bio-task-1", bio: "A ceramics creator focused on thoughtful home pieces." } }],
  }
  const pendingReply = { turnIntent: "pending_reply", pendingActionDecision: "confirm" } as any
  assert.equal(isExactPendingGeneratedBioApproval(conversation, "A ceramics creator focused on thoughtful home pieces.", pendingReply), true)
  assert.equal(isExactPendingGeneratedBioApproval(conversation, "A different bio.", pendingReply), false)
  assert.equal(isExactPendingGeneratedBioApproval(conversation, "A ceramics creator focused on thoughtful home pieces.", { turnIntent: "conversation" } as any), false)
  assert.equal(isExactPendingGeneratedBioApproval(conversation, "A ceramics creator focused on thoughtful home pieces.", { turnIntent: "pending_reply", pendingActionDecision: "none" } as any), false)
  assert.equal(isExactPendingGeneratedBioApproval({ ...conversation, activeWorkflow: { ...conversation.activeWorkflow, taskId: "bio-task-2" } }, "A ceramics creator focused on thoughtful home pieces.", pendingReply), false)
  assert.equal(isExactPendingGeneratedBioApproval({ ...conversation, messages: [{ role: "assistant", metadata: { ...conversation.messages[0]?.metadata, workflowTaskId: "bio-task-2" } }] }, "A ceramics creator focused on thoughtful home pieces.", pendingReply), false)
})

test("an explicitly requested profile write can reuse an exact earlier Hub-generated value", () => {
  const conversation = {
    messages: [
      { role: "assistant", content: "Thoughtful skincare reviews for a Gen Z audience." },
      { role: "assistant", content: "Here is the approved wording.", metadata: { generatedContent: { niche: "beauty and skincare" } } },
    ],
  }
  const execute = { turnIntent: "execute", accountFields: ["niche"] } as any
  assert.equal(isExactPreviouslyGeneratedProfileValue(conversation, "beauty and skincare", "niche", execute), true)
  assert.equal(isExactPreviouslyGeneratedProfileValue(conversation, "beauty and skincare ", "niche", execute), true)
  assert.equal(isExactPreviouslyGeneratedProfileValue(conversation, "beauty and skincare for everyone", "niche", execute), false)
  assert.equal(isExactPreviouslyGeneratedProfileValue(conversation, "beauty and skincare", "bio", execute), false)
  assert.equal(isExactPreviouslyGeneratedProfileValue(conversation, "beauty and skincare", "niche", { ...execute, turnIntent: "conversation" } as any), false)
})

test("a pending profile approval only reuses generated content bound to its active task", () => {
  const conversation = {
    activeWorkflow: { taskId: "profile-task-9", status: "awaiting_confirmation", action: "account_request", interactionKind: "profile_bio_draft" },
    messages: [
      { role: "assistant", metadata: { kind: "profile_bio_draft", workflowTaskId: "profile-task-8", bio: "Stale draft" } },
      { role: "assistant", metadata: { kind: "profile_bio_draft", workflowTaskId: "profile-task-9", bio: "Exact approved bio" } },
    ],
  }
  const confirm = { turnIntent: "pending_reply", pendingActionDecision: "confirm", accountFields: ["bio"] } as any
  assert.equal(isExactPreviouslyGeneratedProfileValue(conversation, "Exact approved bio", "bio", confirm), true)
  assert.equal(isExactPreviouslyGeneratedProfileValue(conversation, "Stale draft", "bio", confirm), false)
  assert.equal(isExactPreviouslyGeneratedProfileValue(conversation, "Exact approved bio edited", "bio", confirm), false)
})

test("brand recommendation accepts natural-language criteria with an empty creator profile", async () => {
  const searchCalls: any[] = []
  const execution = { steps: [] as any[] }
  const searchTerms = buildSemanticBrandSearchTerms({
    searchTerms: ["consumer mobile devices"],
    unresolvedCategoryTerms: ["technology products"],
  })
  const results = await recommendBrandsForCreator({
    user: { _id: "creator-empty-profile" }, profile: {}, searchTerms, brandCategories: [],
    excludePreviouslyContacted: false, limit: 3, execution,
  }, {
    findBrands: async (input) => {
      searchCalls.push(input)
      return [{
        id: "brand-mobile-1", name: "Northstar Mobile", description: "Mobile devices", tags: ["electronics"],
        matchedTerms: ["mobile", "devices"], eligibleContactCount: 1, replyRate: null,
      }]
    },
    getBrandIntelligenceRows: async () => [],
  })

  assert.deepEqual(searchTerms, ["consumer mobile devices", "technology products"])
  assert.equal(searchCalls.length, 1)
  assert.equal(searchCalls[0].brandCategories, undefined)
  assert.deepEqual(searchCalls[0].searchTerms, searchTerms)
  assert.equal(results[0].name, "Northstar Mobile")
})

test("explicit recommendation criteria are not diluted by generic profile text", async () => {
  const searchCalls: any[] = []
  await recommendBrandsForCreator({
    user: { _id: "creator-profile" },
    profile: { niche: "fashion", bio: "ideas for new lifestyle products", contentStyle: "casual and creative" },
    searchTerms: ["tecnologia"], brandCategories: [], excludePreviouslyContacted: false, limit: 5, execution: { steps: [] },
  }, {
    findBrands: async (input) => { searchCalls.push(input); return [] },
    getBrandIntelligenceRows: async () => [],
  })
  assert.equal(searchCalls.length, 1)
  assert.deepEqual(searchCalls[0].searchTerms, ["tecnologia"])
})

test("profile-led recommendations prioritize a known niche over generic bio and style text", async () => {
  const calls: any[] = []
  await recommendBrandsForCreator({
    user: { _id: "creator-technology" },
    profile: { niche: "Technology", bio: "I love sharing fun lifestyle stories and creative ideas", contentStyle: "warm, casual, and engaging" },
    excludePreviouslyContacted: false, limit: 5, execution: { steps: [] },
  }, { findBrands: async (input) => { calls.push(input); return [] }, getBrandIntelligenceRows: async () => [] })
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].searchTerms, ["Technology"])
})

test("generic operational failure responses cannot be saved as template content", () => {
  assert.equal(isGenericAiFailureTemplateBody("<p>Não consegui preparar um corpo de e-mail seguro para salvar. Diga o que quer escrever e tento novamente.</p>"), true)
  assert.equal(isGenericAiFailureTemplateBody("I couldn't complete that request right now. Please try again shortly."), true)
  assert.equal(isGenericAiFailureTemplateBody("<p>Olá {{firstName}}, podemos conversar sobre uma parceria?</p>"), false)
})

test("a prepared send reuses the exact selected template ID and rejects changed versions", () => {
  const updatedAt = new Date("2027-01-01T12:00:00.000Z")
  const selected = { _id: "template-2", type: "initial", name: "Creator's template", updatedAt, body: "Hello {{companyName}}" }
  assert.equal(resolvePinnedBrandSendTemplate([selected, { ...selected, _id: "template-3", name: "Other" }], "template-2", updatedAt), selected)
  assert.throws(() => resolvePinnedBrandSendTemplate([{ ...selected, updatedAt: new Date(updatedAt.getTime() + 1) }], "template-2", updatedAt), /manager_template_changed/)
  assert.throws(() => resolvePinnedBrandSendTemplate([], "template-2", updatedAt), /manager_template_changed/)
})

test("a later failed capability preserves the earlier successful receipt as partial execution", () => {
  const execution: any = { status: "failed", errorCode: null, resultSummary: "later failure" }
  const partial = reconcileHubCapabilityReceipts(execution, [
    { name: "hub_capability_draft_brand_pitch", result: { ok: true, disposition: "completed", evidenceSteps: [{ toolName: "save_email_draft", status: "succeeded" }] } },
    { name: "hub_capability_draft_brand_pitch", result: { ok: true, disposition: "failed", errorCode: "workflow_completion_evidence_missing" } },
  ], { type: "Error", code: "provider_error", param: null, message: "sanitized" })
  assert.equal(partial, true)
  assert.equal(execution.status, "partial")
  assert.equal(execution.errorCode, "workflow_completion_evidence_missing")
  assert.equal(execution.failureStage, "hub_capability_followup")
  assert.equal(execution.failureDetails.message, "sanitized")
})

test("a direct specialized capability receipt survives a later Hub token-budget failure", () => {
  const execution: any = { status: "failed", errorCode: null, resultSummary: "later failure" }
  const changed = reconcileHubCapabilityReceipts(execution, [
    { name: "maven_search_inbox", result: { ok: true, disposition: "completed", workflowId: "creator.inbox.search", results: [{ conversationId: "conversation-1" }] } },
    { name: "maven_review_proposal", result: { ok: true, disposition: "completed", workflowId: "creator.brand_deal.review", sourceSubject: "Copper Pine proposal", terms: [{ term: "Compensation", status: "explicit", value: "USD 450" }] } },
  ], { type: "Error", code: null, param: null, message: "ai_turn_token_budget_exceeded" })
  assert.equal(changed, true)
  assert.equal(execution.status, "partial")
  assert.equal(execution.errorCode, "hub_followup_failed")
  assert.equal(execution.failureStage, "hub_capability_followup")
})

test("a required failed capability cannot be reconciled as succeeded", () => {
  const execution: any = { status: "running", errorCode: null, steps: [] }
  const changed = reconcileHubCapabilityReceipts(execution, [{
    name: "hub_capability_recommend_brands",
    result: {
      ok: false, disposition: "failed", errorCode: "workflow_completion_evidence_missing",
      failureStage: "workflow_completion_evidence",
      failureDetails: { type: "WorkflowReceiptError", code: "workflow_completion_evidence_missing", param: "completionEvidence", message: "Registered completion evidence was not returned by the capability handler." },
    },
  }])
  assert.equal(changed, true)
  assert.equal(execution.status, "failed")
  assert.equal(execution.errorCode, "workflow_completion_evidence_missing")
  assert.equal(execution.failureStage, "workflow_completion_evidence")
  assert.equal(execution.failureDetails.code, "workflow_completion_evidence_missing")
})

test("fallback evidence rows remain real Hub tool steps instead of synthetic agents", () => {
  const execution: any = { steps: [] }
  mergeRegisteredCapabilityReceipts(execution, [{ result: {
    evidenceSteps: [{ kind: "tool", toolName: "recommend_profile_matched_brands", status: "succeeded" }],
  } }])
  assert.equal(execution.steps.length, 1)
  assert.equal(execution.steps[0].agentId, "general-manager")
  assert.equal(execution.steps[0].agentName, "Responses Hub")
  assert.equal(execution.steps[0].toolName, "recommend_profile_matched_brands")
})

test("a valid pending confirmation is visible as waiting and is not auto-confirmed", () => {
  const execution: any = { status: "running", workflowStatus: null, errorCode: null, steps: [] }
  const changed = reconcileHubCapabilityReceipts(execution, [{
    name: "hub_capability_send_brand_email",
    result: { ok: true, disposition: "awaiting_confirmation", metadata: { pendingActionId: "pending-1" }, evidenceSteps: [] },
  }])
  assert.equal(changed, true)
  assert.equal(execution.status, "running")
  assert.equal(execution.workflowStatus, "awaiting_confirmation")
  assert.equal(execution.errorCode, null)
})

test("brand recommendation falls back to a broad eligible search without inventing profile criteria", async () => {
  const searchCalls: any[] = []
  const results = await recommendBrandsForCreator({
    user: { _id: "creator-empty-profile" }, profile: {}, searchTerms: [], brandCategories: [],
    excludePreviouslyContacted: false, limit: 3, execution: { steps: [] },
  }, {
    findBrands: async (input) => {
      searchCalls.push(input)
      return [{ id: "brand-broad-1", name: "Open Campaign Studio", tags: [], matchedTerms: [], eligibleContactCount: 1 }]
    },
    getBrandIntelligenceRows: async () => [],
  })
  assert.equal(searchCalls.length, 1)
  assert.deepEqual(searchCalls[0].searchTerms, [])
  assert.equal(results[0].name, "Open Campaign Studio")
})

test("Responses Hub is the default native Registry function-call path", async () => {
  const priorApiKey = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = "test-key"
  const requests: any[] = []
  const routedCalls: any[] = []
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    requests.push(body)
    if (requests.length === 1) return new Response(JSON.stringify({ output: [
      { type: "tool_search_call", execution: "server", call_id: null, status: "completed", arguments: { paths: ["brands"] } },
      { type: "tool_search_output", execution: "server", call_id: null, status: "completed", tools: [{ type: "function", name: "hub_capability_find_brands" }] },
      { type: "function_call", name: "hub_capability_find_brands", call_id: "route-1", arguments: JSON.stringify({
        turnIntent: "query", workflowTaskDecision: "start_new", workflowResumeTaskId: "", scopeDecision: "not_applicable",
        scopeHelpTargetType: "none", scopeHelpTargetCollabId: "", scopeHelpTargetPath: "", hubTaskMemoryJson: "{}",
        creatorMemoryUpdatesJson: "[]", searchTerms: ["skincare"], brandCategories: ["skincare"], brandResultLimit: 0,
      }) },
    ], usage: { input_tokens: 80, output_tokens: 25 } }), { status: 200 })
    assert.match(JSON.stringify(body.input), /actual visible brands: Aster and North/)
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "I found Aster and North." }] }], usage: { input_tokens: 40, output_tokens: 12 } }), { status: 200 })
  }
  try {
    const result = await createResponsesHubTurn(
      { _id: "creator-1", plan: "max", aiCreditsUsage: {} },
      "Find skincare brands",
      { collabId: null, messages: [], workflowTasks: [], pendingActions: [] },
      settings,
      false,
      false,
      false,
      [],
      "",
      { responsesFetch: fetchImpl, skipResponsesUsageCharge: true, executeRoute: async (action, args, workflowId) => {
        routedCalls.push({ action, args, workflowId })
        return { ok: true, disposition: "completed", text: "actual visible brands: Aster and North", metadata: { kind: "brand_results" } }
      } },
    )
    assert.equal(result.value.action, "find_brands")
    assert.deepEqual(result.value.searchTerms, ["skincare"])
    assert.equal(routedCalls.length, 1)
    assert.equal(routedCalls[0].action, "find_brands")
    assert.equal(routedCalls[0].workflowId, "creator.brand.directory_search")
    assert.equal(result.model, "gpt-6-luna")
    assert.equal(requests[0].tool_choice, "auto")
    assert.equal(requests[0].tools[0].type, "tool_search")
    const deferredRouteTools = requests[0].tools.flatMap((tool: any) => tool.type === "namespace" ? tool.tools : [tool])
    assert.ok(deferredRouteTools.some((tool: any) => tool.name === "hub_capability_find_brands" && tool.defer_loading === true))
    const inboxTool = deferredRouteTools.find((tool: any) => tool.name === "hub_capability_inbox_request")
    assert.ok(inboxTool)
    assert.equal(inboxTool.parameters.properties.inboxOperation.enum.includes("delete_permanently"), false)
    assert.equal(requests[0].reasoning.effort, "low")
  } finally {
    if (priorApiKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = priorApiKey
  }
})

test("recommendation capability accepts conversation criteria even with an empty profile", async () => {
  const priorApiKey = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = "test-key"
  const requests: any[] = []
  const routedCalls: any[] = []
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    requests.push(body)
    if (requests.length === 1) {
      const tool = body.tools.flatMap((entry: any) => entry.type === "namespace" ? entry.tools : [entry])
        .find((entry: any) => entry.name === "hub_capability_recommend_brands")
      assert.ok(tool)
      assert.ok(tool.parameters.properties.searchTerms)
      return new Response(JSON.stringify({ output: [
        { type: "tool_search_call", execution: "server", call_id: null, status: "completed", arguments: { paths: ["brands"] } },
        { type: "tool_search_output", execution: "server", call_id: null, status: "completed", tools: [{ type: "function", name: "hub_capability_recommend_brands" }] },
        { type: "function_call", name: "hub_capability_recommend_brands", call_id: "recommend-1", arguments: JSON.stringify({
          turnIntent: "query", workflowTaskDecision: "continue_current", workflowResumeTaskId: "", scopeDecision: "not_applicable",
          scopeHelpTargetType: "none", scopeHelpTargetCollabId: "", scopeHelpTargetPath: "", hubTaskMemoryJson: "{}",
          creatorMemoryUpdatesJson: "[]", searchTerms: ["portable mobile devices"], brandCategories: [], brandResultLimit: 3,
        }) },
      ] }), { status: 200 })
    }
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "I found eligible brands using your conversation criteria." }] }] }), { status: 200 })
  }
  try {
    const result = await createResponsesHubTurn(
      { _id: "creator-empty", plan: "max", aiCreditsUsage: {}, creatorProfile: {} },
      "Recommend brands for portable mobile devices", { collabId: null, messages: [], workflowTasks: [], pendingActions: [] },
      settings, false, false, false, [], "",
      { responsesFetch: fetchImpl, skipResponsesUsageCharge: true, executeRoute: async (action, args, workflowId) => {
        routedCalls.push({ action, args, workflowId })
        return { ok: true, disposition: "completed", text: "actual directory search returned Northstar Mobile", metadata: { kind: "brand_search_results" } }
      } },
    )
    assert.equal(result.value.action, "recommend_brands")
    assert.deepEqual(routedCalls[0].args.searchTerms, ["portable mobile devices"])
    assert.equal(routedCalls[0].workflowId, "creator.brand.recommendations")
    assert.match(result.value.response, /eligible brands/)
  } finally {
    if (priorApiKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = priorApiKey
  }
})

test("a request to turn the previous generated email into a template reaches the Hub with its exact body", async () => {
  const priorApiKey = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = "test-key"
  const emailBody = "Hello Armani Beauty, I create editorial beauty content and would love to discuss a collaboration."
  const requests: any[] = []
  let dispatched: any = null
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    requests.push(body)
    if (requests.length === 1) {
      const available = body.tools.flatMap((tool: any) => tool.type === "namespace" ? tool.tools : [tool])
      const templateTool = available.find((tool: any) => tool.name === "hub_capability_template_request")
      assert.ok(templateTool)
      const args: Record<string, unknown> = {}
      for (const [key, schema] of Object.entries(templateTool.parameters.properties as Record<string, any>)) {
        const types = Array.isArray(schema.type) ? schema.type : [schema.type]
        args[key] = Array.isArray(schema.enum) ? (schema.enum.includes(null) ? null : schema.enum[0])
          : types.includes("null") ? null
            : types.includes("array") ? []
              : types.includes("boolean") ? false
                : types.includes("number") ? 0 : ""
      }
      Object.assign(args, {
        scopeDecision: "in_scope", templateOperation: "create", templateType: "initial",
        templateName: "Armani introduction", templateTitle: "A creator introduction", templateBody: emailBody,
        sourceResultReference: null, sourceResultSelection: null, sourceResultCollection: null,
        sourceResultIndexes: [], sourceResultItemIds: [],
      })
      return new Response(JSON.stringify({ output: [
        { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: templateTool.name }] },
        { type: "function_call", name: templateTool.name, call_id: "template-from-prior-email", arguments: JSON.stringify(args) },
      ], usage: { input_tokens: 91, output_tokens: 24 } }), { status: 200 })
    }
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "I prepared the template for review." }] }], usage: { input_tokens: 37, output_tokens: 10 } }), { status: 200 })
  }
  try {
    const result = await createResponsesHubTurn(
      { _id: "creator-1", plan: "max", aiCreditsUsage: {} },
      "legal, cria um template para mim com esse email",
      { collabId: "specialist:pitch-writer", messages: [{ role: "assistant", content: emailBody, metadata: { kind: "email_draft_created", body: emailBody } }], workflowTasks: [], pendingActions: [] },
      settings, false, false, false, [], "",
      { responsesFetch: fetchImpl, skipResponsesUsageCharge: true, executeRoute: async (action, args, workflowId) => {
        dispatched = { action, args, workflowId }
        return { ok: true, disposition: "awaiting_confirmation", text: "I prepared the template for review.", metadata: { kind: "creator_template_change" }, stopLoop: true }
      } },
    )
    assert.ok(JSON.stringify(requests[0].input).includes(emailBody))
    assert.equal(dispatched.action, "template_request")
    assert.equal(dispatched.args.templateBody, emailBody)
    assert.equal(dispatched.workflowId, "creator.templates")
    assert.equal(result.value.action, "template_request")
  } finally {
    if (priorApiKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = priorApiKey
  }
})

test("a post-handler model failure returns the persisted handler receipt and all observed tokens", async () => {
  const priorApiKey = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = "test-key"
  let requests = 0
  let routed = 0
  const fetchImpl: typeof fetch = async () => {
    requests += 1
    if (requests === 1) return new Response(JSON.stringify({ output: [
      { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "hub_capability_recommend_brands" }] },
      { type: "function_call", name: "hub_capability_recommend_brands", call_id: "recommend-1", arguments: JSON.stringify({
        turnIntent: "query", workflowTaskDecision: "start_new", workflowResumeTaskId: "", scopeDecision: "not_applicable",
        scopeHelpTargetType: "none", scopeHelpTargetCollabId: "", scopeHelpTargetPath: "", hubTaskMemoryJson: "{}",
        creatorMemoryUpdatesJson: "[]", brandCategories: [], excludePreviouslyContacted: true, brandResultLimit: 5,
      }) },
    ], usage: { input_tokens: 31, output_tokens: 8 } }), { status: 200 })
    throw new Error("simulated model outage after handler execution")
  }
  try {
    const result = await createResponsesHubTurn(
      { _id: "creator-1", plan: "max", aiCreditsUsage: {} },
      "Recommend brands for me",
      { collabId: null, messages: [], workflowTasks: [], pendingActions: [] },
      settings, false, false, false, [], "",
      { responsesFetch: fetchImpl, skipResponsesUsageCharge: true, executeRoute: async (action) => {
        routed += 1
        return { action, disposition: "awaiting_input", text: "Your recommendations are ready for review.", metadata: { kind: "brand_recommendations" }, stopLoop: true }
      } },
    )
    assert.equal(result.value.action, "recommend_brands")
    assert.equal(result.value.response, "Your recommendations are ready for review.")
    assert.equal(result.inputTokens, 31)
    assert.equal(result.outputTokens, 8)
    assert.equal(result.responsesHubResults.length, 1)
    assert.equal(routed, 1, "the handler must not be invoked again after model finalization fails")
    assert.equal(requests, 2)
  } finally {
    if (priorApiKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = priorApiKey
  }
})

test("no-tool conversation turn finalizes with its full model usage", async () => {
  const priorApiKey = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = "test-key"
  let requests = 0
  const fetchImpl: typeof fetch = async () => {
    requests += 1
    return new Response(JSON.stringify({
      output: [{ type: "message", content: [{ type: "output_text", text: "You can edit that in your profile settings." }] }],
      usage: { input_tokens: 44, output_tokens: 17 },
    }), { status: 200 })
  }
  try {
    const result = await createResponsesHubTurn(
      { _id: "creator-1", plan: "max", aiCreditsUsage: {} },
      "Where can I edit my profile?",
      { collabId: null, messages: [], workflowTasks: [], pendingActions: [] },
      settings, false, false, false, [], "",
      { responsesFetch: fetchImpl, skipResponsesUsageCharge: true },
    )
    assert.equal(result.value.action, "answer")
    assert.equal(result.value.response, "You can edit that in your profile settings.")
    assert.equal(result.inputTokens, 44)
    assert.equal(result.outputTokens, 17)
    assert.deepEqual(result.responsesHubResults, [])
    assert.equal(requests, 1)
  } finally {
    if (priorApiKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = priorApiKey
  }
})

function responseForRoute(routeName: string, requestedArgs: Record<string, unknown>, finalTexts: string[]) {
  let callCount = 0
  const fetchImpl: typeof fetch = async (_url, init) => {
    callCount += 1
    const request = JSON.parse(String(init?.body || "{}"))
    if (callCount === 1) {
      const flattened = request.tools.flatMap((tool: any) => tool.type === "namespace" ? tool.tools : [tool])
      const route = flattened.find((tool: any) => tool.name === routeName)
      assert.ok(route, `Hub should expose ${routeName}`)
      const args: Record<string, unknown> = {}
      for (const [key, schema] of Object.entries(route.parameters.properties as Record<string, any>)) {
        const types = Array.isArray(schema.type) ? schema.type : [schema.type]
        args[key] = Array.isArray(schema.enum) ? (schema.enum.includes(null) ? null : schema.enum[0])
          : types.includes("null") ? null
            : types.includes("array") ? []
              : types.includes("boolean") ? false
                : types.includes("number") ? 0 : ""
      }
      Object.assign(args, requestedArgs)
      return new Response(JSON.stringify({ output: [
        { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: routeName }] },
        { type: "function_call", name: routeName, call_id: `route-${callCount}`, arguments: JSON.stringify(args) },
      ], usage: { input_tokens: 80, output_tokens: 25 } }), { status: 200 })
    }
    const text = finalTexts[Math.min(callCount - 2, finalTexts.length - 1)]
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text }] }], usage: { input_tokens: 40, output_tokens: 12 } }), { status: 200 })
  }
  return { fetchImpl, get calls() { return callCount } }
}

test("Responses Hub answers a side question without invoking the pending operational capability", async () => {
  const userTurn = "Antes disso, você acha que marcas costumam trabalhar com creators pequenos?"
  let calls = 0
  const fetchImpl: typeof fetch = async () => {
    calls += 1
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "Sim, algumas marcas trabalham com creators menores, mas isso varia por campanha." }] }], usage: { input_tokens: 34, output_tokens: 11 } }), { status: 200 })
  }
  const result = await createResponsesHubTurn(
    { _id: "000000000000000000000001", plan: "max", role: "Creator" }, userTurn,
    { collabId: null, messages: [{ role: "assistant", content: "Quer que eu envie para as duas marcas?" }], activeWorkflow: { taskId: "outreach-task-1", status: "awaiting_confirmation", domain: "brand_outreach", action: "send_brand_email", objective: "Enviar pitch" }, pendingActions: [], workflowTasks: [] },
    settings, false, false, false, [], "", { creatorMemory: [], responsesFetch: fetchImpl, skipResponsesUsageCharge: true },
  )
  assert.equal(result.value.action, "answer")
  assert.match(result.value.response, /varia por campanha/)
  assert.equal(calls, 1)
})

test("Responses Hub routes inbox filters as read tools without resuming an unrelated task", async () => {
  const currentRequest = "Você consegue filtrar minha inbox para mostrar só mensagens recebidas e não lidas desta semana?"
  const fixture = responseForRoute("hub_capability_inbox_request", {
    turnIntent: "query", workflowTaskDecision: "start_new", inboxOperation: "filter",
    inboxDirection: "received", inboxUnreadOnly: true, inboxDateFrom: "2026-12-21",
  }, ["Filtrei a inbox para mensagens recebidas e não lidas desta semana."])
  const result = await createResponsesHubTurn(
    { _id: "000000000000000000000002", plan: "max", role: "Creator" }, currentRequest,
    { collabId: null, messages: [], activeWorkflow: { taskId: "bio-task-1", status: "awaiting_input", domain: "account", action: "account_request", objective: "Atualizar a bio" }, pendingActions: [], workflowTasks: [] },
    settings, false, false, false, [], "", { creatorMemory: [], responsesFetch: fixture.fetchImpl, skipResponsesUsageCharge: true },
  )
  assert.equal(result.value.action, "inbox_request")
  assert.equal(result.value.inboxOperation, "filter")
  assert.equal(result.value.workflowTaskDecision, "start_new")
  assert.equal(fixture.calls, 2)
})

test("Responses Hub preserves a direct answer to a live recipient interaction", async () => {
  const currentRequest = "Use os dois contatos que você mostrou e o template inicial que escolhemos."
  const fixture = responseForRoute("hub_capability_send_brand_email", {
    turnIntent: "pending_reply", workflowTaskDecision: "continue_current", brandNames: ["Aster"],
    templateName: "Initial", usePreviousBrandResults: true,
  }, ["Vou preparar a prévia para os dois contatos. Nenhum envio foi realizado."])
  const result = await createResponsesHubTurn(
    { _id: "000000000000000000000003", plan: "max", role: "Creator" }, currentRequest,
    { collabId: null, messages: [{ role: "assistant", content: "Qual contato devo usar?", metadata: { kind: "text_choice", purpose: "brand_send_recipient_policy", workflowTaskId: "outreach-task-2", pendingActionId: "pending-send-2", choiceOptions: [{ label: "Parcerias", value: "partnerships" }, { label: "Imprensa", value: "press" }] } }], activeWorkflow: { taskId: "outreach-task-2", status: "awaiting_input", domain: "brand_outreach", action: "send_brand_email", objective: "Preparar primeiro contato", interactionKind: "brand_send_recipient_picker", pendingActionId: "pending-send-2", operationalState: { stage: "recipient_selection", templateId: "template-1", writingMode: "template" } }, pendingActions: [{ actionId: "pending-send-2", type: "brand_email_batch_send", status: "pending", expiresAt: new Date(Date.now() + 60_000) }], workflowTasks: [] },
    settings, true, true, false, [], "", { creatorMemory: [], responsesFetch: fixture.fetchImpl, skipResponsesUsageCharge: true },
  )
  assert.equal(result.value.turnIntent, "pending_reply")
  assert.equal(result.value.action, "send_brand_email")
  assert.equal(result.value.workflowTaskDecision, "continue_current")
  assert.equal(result.value.workflowResumeTaskId, "")
})
