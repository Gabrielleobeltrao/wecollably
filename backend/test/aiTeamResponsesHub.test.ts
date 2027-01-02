import test from "node:test"
import assert from "node:assert/strict"
import { appendHubDeliverables, compactResponsesHubContinuationPrompt, compactResponsesHubInitialPrompt, decideResponsesHubBudget, evaluateResponsesHubAnswer, groundResponsesHubAnswer, runResponsesHub, sanitizeAiHubException, sanitizeResponsesApiError, shouldFinalizeReadReceiptsAsConversation, summarizeResponsesHubConversation, summarizeCapabilityArguments } from "../src/services/aiTeamResponsesHub.js"

test("native tool search loads a deferred tool before its function call", async () => {
  const requests: any[] = []
  let sent = 0
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    requests.push(body)
    if (requests.length === 1) return new Response(JSON.stringify({
      output: [
        { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "find_brands" }] },
        { type: "function_call", name: "find_brands", call_id: "brands-1", arguments: JSON.stringify({ category: "skincare" }) },
      ],
      usage: { input_tokens: 20, output_tokens: 5 },
    }), { status: 200 })
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "I found three skincare brands." }] }], usage: { input_tokens: 10, output_tokens: 9 } }), { status: 200 })
  }
  const result = await runResponsesHub({
    prompt: "Find skincare brands",
    apiKey: "test-key",
    fetchImpl,
    tools: [{
      name: "find_brands", domain: "brands", description: "Search the brand directory.", permission: "brand.search",
      deferred: true,
      parameters: { type: "object", properties: { category: { type: "string" } }, required: ["category"], additionalProperties: false },
      execute: async () => { sent += 1; return { ok: true, count: 3 } },
    }],
  })
  assert.equal(result.text, "I found three skincare brands.")
  assert.equal(result.steps, 2)
  assert.equal(result.toolCalls, 1)
  assert.equal(sent, 1)
  assert.equal(requests[0].tool_choice, "auto")
  assert.equal(requests[0].tools[0].type, "tool_search")
  const namespace = requests[0].tools.find((tool: any) => tool.type === "namespace" && tool.name === "brands")
  assert.equal(namespace.tools[0].defer_loading, true)
  assert.equal(requests[1].input.at(-1).type, "function_call_output")
})

test("optional source result selector nulls are accepted and malformed types remain visible", () => {
  const optional = summarizeCapabilityArguments({
    sourceResultReference: null, sourceResultSelection: null, sourceResultCollection: null,
    sourceResultIndexes: null, sourceResultItemIds: null,
  })
  assert.equal(optional.invalidFields, undefined)
  const invalid = summarizeCapabilityArguments({ sourceResultReference: {}, sourceResultCollection: [], sourceResultIndexes: "0", sourceResultItemIds: [" "] })
  assert.deepEqual((invalid.invalidFields as string[]).sort(), ["sourceResultCollection", "sourceResultIndexes", "sourceResultItemIds", "sourceResultReference"])
})

test("strict function schemas preserve optional arguments as required nullable fields", async () => {
  let request: any
  await runResponsesHub({
    prompt: "Draft a bio",
    apiKey: "test-key",
    fetchImpl: async (_url, init) => {
      request = JSON.parse(String(init?.body || "{}"))
      return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "Ready." }] }] }), { status: 200 })
    },
    tools: [{
      name: "draft_bio", domain: "creator_profile", description: "Draft a bio", permission: "profile.write", deferred: true,
      parameters: { type: "object", properties: { objective: { type: "string" }, language: { type: "string", enum: ["en", "pt"] } }, required: ["objective"], additionalProperties: false },
      execute: async () => ({ ok: true }),
    }],
  })
  const schema = request.tools.find((tool: any) => tool.type === "namespace").tools[0].parameters
  assert.deepEqual(schema.required, ["objective", "language"])
  assert.equal(schema.properties.objective.type, "string")
  assert.deepEqual(schema.properties.language.type, ["string", "null"])
  assert.deepEqual(schema.properties.language.enum, ["en", "pt", null])
  assert.equal(schema.additionalProperties, false)
})

test("Hub records the effective model, reasoning, token usage, and capability lifecycle per call", async () => {
  const modelCalls: any[] = []
  const capabilityEvents: any[] = []
  const discoveryEvents: any[] = []
  let requestCount = 0
  const fetchImpl: typeof fetch = async () => {
    requestCount += 1
    return new Response(JSON.stringify(requestCount === 1 ? {
      output: [
        { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "read" }] },
        { type: "function_call", name: "read", call_id: "read-1", arguments: JSON.stringify({ searchTerms: ["mobile brands", "private@creator.test"], brandCategories: "electronics", brandResultLimit: 3 }) },
      ], usage: { input_tokens: 19, output_tokens: 7 },
    } : { output: [{ type: "message", content: [{ type: "output_text", text: "Read completed." }] }], usage: { input_tokens: 11, output_tokens: 5 } }), { status: 200 })
  }
  const result = await runResponsesHub({
    prompt: "Read the result", model: "gpt-6-luna", reasoningEffort: "low", apiKey: "test-key", fetchImpl,
    tools: [{ name: "read", domain: "tasks", description: "Read a result", permission: "conversation.read", deferred: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false }, execute: async () => ({ ok: true }) }],
    onModelCall: (event) => modelCalls.push(event), onCapabilityEvent: (event) => capabilityEvents.push(event),
    onToolDiscovery: (event) => discoveryEvents.push(event),
  })
  assert.equal(result.toolCalls, 1)
  assert.equal(modelCalls.length, 2)
  assert.equal(modelCalls[0].model, "gpt-6-luna")
  assert.equal(modelCalls[0].reasoningEffort, "low")
  assert.equal(modelCalls[0].inputTokens, 19)
  assert.equal(modelCalls[1].inputTokens, 11)
  assert.equal(modelCalls[0].estimateCalibrationFactor, 1.1)
  assert.ok(modelCalls[1].estimateCalibrationFactor < modelCalls[0].estimateCalibrationFactor)
  assert.deepEqual(capabilityEvents.map((event) => event.status), ["started", "succeeded"])
  assert.deepEqual(discoveryEvents[0].toolNames, ["read"])
  assert.deepEqual(capabilityEvents[0].argumentSummary.providedKeys, ["brandCategories", "brandResultLimit", "searchTerms"])
  assert.deepEqual(capabilityEvents[0].argumentSummary.searchTerms, ["mobile brands", "[email redacted]"])
  assert.deepEqual(capabilityEvents[0].argumentSummary.brandCategories, [])
  assert.equal(capabilityEvents[0].argumentSummary.fieldTypes.brandCategories, "string")
  assert.deepEqual(capabilityEvents[0].argumentSummary.invalidFields, ["brandCategories"])
})

test("provider HTTP failures retain the provider status and error category without running tools", async () => {
  const modelCalls: any[] = []
  let toolRuns = 0
  await assert.rejects(runResponsesHub({
    prompt: "Draft a bio", model: "gpt-6.1-sol", reasoningEffort: "medium", apiKey: "test-key",
    fetchImpl: async () => new Response(JSON.stringify({ error: { type: "invalid_request_error", code: "invalid_value", param: "tools[0].parameters", message: "Schema rejected for creator@example.test with sk-test_secret_value_1234 and resource 507f1f77bcf86cd799439011." } }), { status: 400 }),
    tools: [{
      name: "draft_bio", domain: "creator_profile", description: "Draft a profile bio.", permission: "creator.profile.bio.draft",
      parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
      execute: async () => { toolRuns += 1; return { ok: true } },
    }],
    onModelCall: (event) => modelCalls.push(event),
  }), (error: any) => error?.code === "ai_provider_error" && error?.hubState?.inputTokens === 0)
  assert.equal(modelCalls.length, 1)
  assert.equal(modelCalls[0].model, "gpt-6.1-sol")
  assert.equal(modelCalls[0].reasoningEffort, "medium")
  assert.equal(modelCalls[0].errorCode, "http_400")
  assert.deepEqual(modelCalls[0].providerError, {
    type: "invalid_request_error", code: "invalid_value", param: "tools[0].parameters",
    message: "Schema rejected for [email redacted] with [credential redacted] and resource [id redacted].",
    httpStatus: 400, providerRequestId: null,
  })
  assert.equal(toolRuns, 0)
})

test("an incomplete Responses API result is recorded as failed and its partial text is never returned as complete", async () => {
  const modelCalls: any[] = []
  await assert.rejects(runResponsesHub({
    prompt: "Create a complete weekly plan", apiKey: "test-key",
    fetchImpl: async () => new Response(JSON.stringify({
      id: "resp_synthetic", status: "incomplete", incomplete_details: { reason: "max_output_tokens" },
      output_text: "For production: choose a topic and then stop…",
      usage: { input_tokens: 123, output_tokens: 900 },
    }), { status: 200, headers: { "x-request-id": "req_synthetic" } }),
    tools: [], onModelCall: (event) => modelCalls.push(event),
  }), (error: any) => error?.code === "ai_output_limit_reached"
    && error?.hubState?.inputTokens === 123 && error?.hubState?.outputTokens === 900)
  assert.equal(modelCalls.length, 1)
  assert.equal(modelCalls[0].status, "failed")
  assert.equal(modelCalls[0].providerResponseStatus, "incomplete")
  assert.equal(modelCalls[0].incompleteReason, "max_output_tokens")
  assert.equal(modelCalls[0].errorCode, "ai_output_limit_reached")
})

test("provider error sanitizer extracts only the provider error fields and bounds sensitive text", () => {
  assert.deepEqual(sanitizeResponsesApiError({ error: {
    type: "invalid_request_error", code: "unsupported_parameter", param: "reasoning.effort",
    message: "Invalid value for user@example.test: Bearer abcdef123456 and https://private.example/path",
    request_id: "private-request-id", body: "full prompt must not be logged",
  } }), {
    type: "invalid_request_error", code: "unsupported_parameter", param: "reasoning.effort",
    message: "Invalid value for [email redacted]: Bearer [redacted] and [url redacted]",
    httpStatus: null, providerRequestId: "private-request-id",
  })
  assert.equal(sanitizeResponsesApiError({ error: { message: "" } }), undefined)
})

test("capability argument telemetry distinguishes absent and invalid references without recording raw values", () => {
  const summary = summarizeCapabilityArguments({
    sourceResultReference: "creator@example.test invalid", sourceResultSelection: "all creator@example.test",
    sourceResultCollection: "creator@example.test", sourceResultIndexes: [0, -1], inboxSearchTerms: "not-an-array",
  })
  assert.equal(summary.sourceResultReferencePresent, true)
  assert.equal(summary.sourceResultSelection, "[invalid]")
  assert.equal(summary.sourceResultCollection, "[invalid]")
  assert.ok((summary.invalidFields as string[]).includes("sourceResultReference"))
  assert.ok((summary.invalidFields as string[]).includes("sourceResultSelection"))
  assert.ok((summary.invalidFields as string[]).includes("sourceResultIndexes"))
  assert.ok((summary.invalidFields as string[]).includes("inboxSearchTerms"))
  assert.ok((summary.missingRelevantFields as string[]).includes("brandCategories"))
  assert.doesNotMatch(JSON.stringify(summary), /creator@example\.test/)
})

test("repeated identical calls do not execute twice", async () => {
  let sent = 0
  let requestCount = 0
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    requestCount += 1
    if (requestCount === 1) return new Response(JSON.stringify({ output: [
      { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "find_brands" }] },
      { type: "function_call", name: "find_brands", call_id: "c1", arguments: '{"category":"beauty"}' },
    ] }), { status: 200 })
    if (requestCount === 2) return new Response(JSON.stringify({ output: [{ type: "function_call", name: "find_brands", call_id: "c2", arguments: '{"category":"beauty"}' }] }), { status: 200 })
    assert.match(JSON.stringify(body.input), /repeated_tool_call_stopped/)
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "Done." }] }] }), { status: 200 })
  }
  const result = await runResponsesHub({ prompt: "Find brands", apiKey: "test-key", fetchImpl, tools: [{
    name: "find_brands", domain: "brands", description: "Search brands.", permission: "brand.search",
    deferred: true,
    parameters: { type: "object", properties: { category: { type: "string" } }, required: ["category"], additionalProperties: false },
    execute: async () => { sent += 1; return { ok: true } },
  }] })
  assert.equal(result.text, "Done.")
  assert.equal(sent, 1)
})

test("actual workflow receipts return to the Hub before it chooses a follow-up tool", async () => {
  const seen: any[] = []
  let executions = 0
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    seen.push(body)
    if (seen.length === 1) return new Response(JSON.stringify({ output: [
      { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "recommend" }, { type: "function", name: "draft" }] },
      { type: "function_call", name: "recommend", call_id: "recommend-1", arguments: "{}" },
    ] }), { status: 200 })
    if (seen.length === 2) {
      assert.deepEqual(JSON.parse(body.input.at(-1).output).brands, ["Aster", "North"])
      return new Response(JSON.stringify({ output: [
        { type: "function_call", name: "draft", call_id: "draft-1", arguments: "{\"brand\":\"Aster\"}" },
      ] }), { status: 200 })
    }
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "I drafted a pitch for Aster." }] }] }), { status: 200 })
  }
  const tools = ["recommend", "draft"].map((name) => ({
    name, domain: "brands" as const, description: name, permission: "brand.read", deferred: true,
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
    execute: async () => { executions += 1; return name === "recommend" ? { ok: true, brands: ["Aster", "North"] } : { ok: true, draftId: "draft-1" } },
  }))
  const result = await runResponsesHub({ prompt: "Recommend brands then draft for Aster", apiKey: "test-key", fetchImpl, tools })
  assert.equal(result.text, "I drafted a pitch for Aster.")
  assert.equal(executions, 2)
  assert.equal(result.toolResults.length, 2)
})

test("a workflow waiting for creator input stops additional tool execution", async () => {
  let executions = 0
  let requestCount = 0
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    requestCount += 1
    if (requestCount === 1) return new Response(JSON.stringify({ output: [
      { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "send" }, { type: "function", name: "delete" }] },
      { type: "function_call", name: "send", call_id: "send-1", arguments: "{}" },
    ] }), { status: 200 })
    assert.equal(requestCount, 2)
    assert.equal(body.tool_choice, "none")
    assert.deepEqual(body.tools, [])
    assert.match(JSON.stringify(body.input), /awaiting_confirmation/)
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "I need your confirmation before sending." }] }] }), { status: 200 })
  }
  const result = await runResponsesHub({ prompt: "Send", apiKey: "test-key", fetchImpl, tools: ["send", "delete"].map((name) => ({
    name, domain: "brands" as const, description: name, permission: "brand.send", deferred: true,
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
    execute: async () => { executions += 1; return { disposition: "awaiting_confirmation", stopLoop: true } },
  })) })
  assert.equal(result.text, "I need your confirmation before sending.")
  assert.equal(executions, 1)
})

test("a repeated capability call without new registered inputs reuses the successful receipt", async () => {
  let executions = 0
  let requestCount = 0
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    requestCount += 1
    if (requestCount === 1) return new Response(JSON.stringify({ output: [
      { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "draft" }] },
      { type: "function_call", name: "draft", call_id: "draft-1", arguments: JSON.stringify({ brandIds: ["brand-a", "brand-b"], sourceResultReference: "result-1" }) },
    ] }), { status: 200 })
    if (requestCount === 2) return new Response(JSON.stringify({ output: [
      { type: "function_call", name: "draft", call_id: "draft-2", arguments: JSON.stringify({ brandIds: [], sourceResultReference: "" }) },
    ] }), { status: 200 })
    assert.equal(body.tool_choice, "none")
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "Two drafts are saved." }] }] }), { status: 200 })
  }
  const result = await runResponsesHub({ prompt: "Draft for both selected brands", apiKey: "test-key", fetchImpl, tools: [{
    name: "draft", domain: "outreach", description: "Create drafts", permission: "brand_pitch_draft", deferred: true,
    operationInputKeys: ["brandIds"],
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
    execute: async () => { executions += 1; return { ok: true, disposition: "completed", evidenceSteps: [{ toolName: "save_email_draft", status: "succeeded" }], text: "Two drafts are saved." } },
  }] })
  assert.equal(executions, 1)
  assert.equal(result.toolCalls, 1)
  assert.equal(result.toolResults.length, 1)
  assert.equal(result.text, "Two drafts are saved.")
})

test("capability exceptions preserve sanitized cause, stage, args, and call correlation", async () => {
  const events: any[] = []
  const requests: any[] = []
  let requestCount = 0
  const fetchImpl: typeof fetch = async (_url, init) => {
    requests.push(JSON.parse(String(init?.body || "{}")))
    requestCount += 1
    if (requestCount === 1) return new Response(JSON.stringify({ output: [
      { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "recommend_brands" }] },
      { type: "function_call", name: "recommend_brands", call_id: "provider-call-42", arguments: JSON.stringify({ searchTerms: ["consumer electronics"], sourceResultReference: "result-brands-7", sourceResultSelection: "all" }) },
    ], usage: { input_tokens: 80, output_tokens: 20 } }), { status: 200 })
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "I recommended three brands." }] }], usage: { input_tokens: 40, output_tokens: 12 } }), { status: 200 })
  }
  const result = await runResponsesHub({
    prompt: "Recommend from the previous results", apiKey: "test-key", fetchImpl,
    onCapabilityEvent: (event) => events.push(event),
    tools: [{ name: "recommend_brands", domain: "brands", description: "Recommend visible brands.", permission: "brand.read", deferred: true,
      parameters: { type: "object", properties: { searchTerms: { type: "array", items: { type: "string" } }, sourceResultReference: { type: "string" }, sourceResultSelection: { type: "string" } }, required: [], additionalProperties: false },
      execute: async () => { throw Object.assign(new Error("Rejected for jessica@example.test, task_abcdef123456"), { code: "recommendation_handler_rejected", param: "sourceResultReference" }) },
    }],
  })
  const failure = events.find((event) => event.status === "failed")
  assert.equal(result.toolResults.length, 1)
  assert.equal((result.toolResults[0].result as any).ok, false)
  assert.equal(failure.capability, "recommend_brands")
  assert.equal(failure.callId, "provider-call-42")
  assert.equal(failure.errorCode, "recommendation_handler_rejected")
  assert.equal(failure.failureStage, "capability_handler")
  assert.equal(failure.argumentSummary.sourceResultReferencePresent, true)
  assert.equal(failure.argumentSummary.sourceResultSelection, "all")
  assert.match(failure.errorDetails.message, /\[email redacted\]/)
  assert.doesNotMatch(JSON.stringify(failure), /jessica@example\.test|task_abcdef123456/)
  assert.doesNotMatch(JSON.stringify(requests[1].input), /tool_search_output/)
  assert.match(JSON.stringify(requests[1].input), /function_call_output/)
})

test("tool execution compacts prior context and keeps a finalization reserve", async () => {
  const requests: any[] = []
  let requestCount = 0
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    requests.push(body)
    requestCount += 1
    if (requestCount === 1) return new Response(JSON.stringify({ output: [
      { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "find" }] },
      { type: "function_call", name: "find", call_id: "find-1", arguments: "{}" },
    ], usage: { input_tokens: 5000, output_tokens: 200 } }), { status: 200 })
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "Found the requested results." }] }], usage: { input_tokens: 3000, output_tokens: 120 } }), { status: 200 })
  }
  const largeContext = JSON.stringify({ contextVersion: "test", creatorContext: { accountRole: "creator", largeIrrelevant: "unused ".repeat(5000) }, conversationContext: { currentRequest: "Find brands", recentMessages: [{ role: "assistant", content: "Earlier context" }], previousStructuredResults: [] }, executionContext: { availableCapabilities: [{ name: "find", domain: "brands" }] } })
  const result = await runResponsesHub({ prompt: largeContext, apiKey: "test-key", fetchImpl, maxOutputTokens: 900, tools: [{
    name: "find", domain: "brands", description: "Find brands", permission: "brand.read", deferred: true,
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
    execute: async () => ({ ok: true, disposition: "completed", text: "Found Aster and Northstar." }),
  }] })
  assert.equal(result.text, "Found the requested results.")
  assert.equal(requests.length, 2)
  assert.ok(requests[0].max_output_tokens <= 900)
  assert.match(JSON.stringify(requests[1].input), /function_call_output/)
  assert.doesNotMatch(JSON.stringify(requests[1].input), /tool_search_output/)
  assert.match(JSON.stringify(requests[1].input), /Found Aster and Northstar/)
})

test("the 5,646 consumed / 6,174 next input case reserves finalizer input and output", () => {
  const decision = decideResponsesHubBudget({
    consumedTokens: 5_646,
    mainInputEstimate: 6_174,
    finalizationInputEstimate: 1_250,
    outputReserve: 900,
  })
  assert.equal(decision.remainingTokens, 6_354)
  assert.equal(decision.requiredFinalizationTokens, 2_150)
  assert.equal(decision.mode, "finalization")
  assert.equal(decision.availableOutputTokens, 900)
})

test("initial Hub budget compaction preserves the current request and starts before provider budget failure", async () => {
  const prompt = JSON.stringify({
    conversationContext: { currentRequest: "Prepare this pitch", summary: "recent context", recentMessages: [{ role: "assistant", content: "stale".repeat(600) }] },
    executionContext: { activeWorkflow: Object.fromEntries(Array.from({ length: 24 }, (_, index) => [`optional${index}`, "old workflow detail ".repeat(45)])) },
    creatorContext: { persistentMemory: ["optional memory ".repeat(200)] },
  })
  const compact = compactResponsesHubInitialPrompt(prompt)
  assert.match(compact, /Prepare this pitch/)
  assert.doesNotMatch(compact, /optional memory/)
  assert.ok(compact.length < 3000)
  let requests = 0
  const result = await runResponsesHub({
    prompt, apiKey: "test-key", fetchImpl: async () => {
      requests += 1
      return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "Pitch prepared." }] }], usage: { input_tokens: 100, output_tokens: 20 } }), { status: 200 })
    }, tools: [],
  })
  assert.equal(requests, 1)
  assert.equal(result.text, "Pitch prepared.")
})

test("Hub restores validated deliverables omitted by a generic evaluator narration", () => {
  const delivered = appendHubDeliverables("Preparei um rascunho para revisão.", [
    { label: "Subject", content: "Partnership idea" }, { label: "Pitch", content: "Hello team, I create technology videos." },
  ])
  assert.match(delivered, /Partnership idea/)
  assert.match(delivered, /Hello team, I create technology videos\./)
  assert.equal(appendHubDeliverables("Partnership idea\n\nHello team, I create technology videos.", [
    { label: "Subject", content: "Partnership idea" }, { label: "Pitch", content: "Hello team, I create technology videos." },
  ]), "Partnership idea\n\nHello team, I create technology videos.")
})

test("a budget-constrained continuation finalizes from compact receipts without repeating the capability", async () => {
  let requestCount = 0
  let effects = 0
  const requestBodies: any[] = []
  const fetchImpl: typeof fetch = async (_url, init) => {
    requestBodies.push(JSON.parse(String(init?.body || "{}")))
    requestCount += 1
    if (requestCount === 1) return new Response(JSON.stringify({ output: [
      { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "save_draft" }] },
      { type: "function_call", name: "save_draft", call_id: "save-1", arguments: "{}" },
    ], usage: { input_tokens: 5_368, output_tokens: 278 } }), { status: 200 })
    assert.equal(requestBodies[1].tool_choice, "none")
    assert.deepEqual(requestBodies[1].tools, [])
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "The requested draft is saved and ready for review." }] }], usage: { input_tokens: 780, output_tokens: 90 } }), { status: 200 })
  }
  const result = await runResponsesHub({ prompt: "Save a draft", apiKey: "test-key", fetchImpl, tools: [{
    name: "save_draft", domain: "outreach", description: "Save one draft", permission: "draft.write", deferred: true,
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
    execute: async () => { effects += 1; return { ok: true, disposition: "completed", evidenceSteps: [{ kind: "tool", toolName: "save_email_draft", status: "succeeded" }], text: `Saved one unsent draft. ${"receipt detail ".repeat(1_500)}` } },
  }] })
  assert.equal(effects, 1)
  assert.equal(result.finalizedFromReceipts, true)
  assert.equal(result.text, "The requested draft is saved and ready for review.")
  assert.match(result.toolResults[0].result.text, /^Saved one unsent draft\./)
  assert.equal(result.inputTokens + result.outputTokens, 6_516)
  assert.equal(requestBodies.length, 2)
})

test("finalization follows auxiliary profile, brand, inbox, and structured-reference reads", async () => {
  const scenarios = [
    { toolName: "hub_capability_account_request", prompt: "Use profile context to give professional advice.", arguments: { accountOperation: "read_profile", accountFields: ["niche", "contentStyle"] } },
    { toolName: "search_brands", prompt: "Use the saved criteria and explain the best matches." },
    { toolName: "search_inbox", prompt: "Review the returned inbox results and summarize them." },
    { toolName: "resolve_reference", prompt: "Use the selected structured result for the next step." },
  ]
  for (const scenario of scenarios) {
    let executions = 0
    let requests = 0
    const fetchImpl: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body || "{}"))
      requests += 1
      if (requests === 1) return new Response(JSON.stringify({ output: [
        { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: scenario.toolName }] },
        { type: "function_call", name: scenario.toolName, call_id: `${scenario.toolName}-1`, arguments: JSON.stringify(scenario.arguments || {}) },
      ], usage: { input_tokens: 5_368, output_tokens: 278 } }), { status: 200 })
      assert.equal(body.tool_choice, "none")
      assert.deepEqual(body.tools, [])
      assert.match(JSON.stringify(body.input), /completedCapabilityReceipts/)
      return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "Here is the requested answer based on the available results." }] }], usage: { input_tokens: 750, output_tokens: 80 } }), { status: 200 })
    }
    const result = await runResponsesHub({ prompt: JSON.stringify({ contextVersion: "test", conversationContext: { currentRequest: scenario.prompt, previousStructuredResults: [{ reference: "result-1", kind: "test_result", summary: "Selected result" }] } }), apiKey: "test-key", fetchImpl, tools: [{
      name: scenario.toolName, domain: "account", description: scenario.toolName, permission: "read.scoped", deferred: true, effect: "read",
      parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
      execute: async () => {
        executions += 1
        return { ok: true, disposition: "completed", text: `Read result for ${scenario.toolName}. ${"detail ".repeat(3_000)}`, ...(scenario.toolName === "hub_capability_account_request" ? { metadata: { kind: "account_profile_answer" }, evidenceSteps: [{ kind: "tool", toolName: "read_creator_profile", status: "succeeded" }] } : {}) }
      },
    }] })
    assert.equal(result.finalizedFromReceipts, true)
    assert.equal(result.toolCalls, 1)
    assert.equal(executions, 1)
    assert.equal(requests, 2)
    if (scenario.toolName === "hub_capability_account_request") {
      assert.equal((result.toolResults[0].result as any).metadata.kind, "account_profile_answer")
      assert.equal((result.toolResults[0].args as any).accountOperation, "read_profile")
      assert.deepEqual((result.toolResults[0].result as any).evidenceSteps.map((step: any) => step.toolName), ["read_creator_profile"])
    }
  }
})

test("read-only finalization clears auxiliary task ownership but preserves pending and non-read work", () => {
  const readReceipt = { effect: "read" as const, result: { ok: true, disposition: "completed" } }
  assert.equal(shouldFinalizeReadReceiptsAsConversation({ finalizedFromReceipts: true, pendingInteraction: false, toolResults: [readReceipt] }), true)
  assert.equal(shouldFinalizeReadReceiptsAsConversation({ finalizedFromReceipts: true, pendingInteraction: true, toolResults: [readReceipt] }), false)
  assert.equal(shouldFinalizeReadReceiptsAsConversation({ finalizedFromReceipts: true, pendingInteraction: false, toolResults: [readReceipt, { effect: "reversible_write", result: { ok: true } }] }), false)
})

test("continuation prompt keeps result order and task references while dropping unrelated payload", () => {
  const compact = compactResponsesHubContinuationPrompt(JSON.stringify({
    contextVersion: "v1", creatorContext: { accountRole: "creator", planTier: "max", irrelevant: "x".repeat(6000) },
    conversationContext: { currentRequest: "Pitch the second result", previousStructuredResults: [{ reference: "brands-1", kind: "brands", collections: { brands: [{ id: "one", name: "First" }, { id: "two", name: "Second" }] } }] },
    executionContext: { activeWorkflow: { taskId: "task_test123456", status: "awaiting_input", objective: "Pitch selected brands" } },
  }))
  assert.match(compact, /Pitch the second result/)
  assert.ok(compact.indexOf("First") < compact.indexOf("Second"))
  assert.match(compact, /task_test123456/)
  assert.ok(compact.length < 1500)
})

test("continuation compaction keeps generated email content while redacting addresses", () => {
  const compact = compactResponsesHubContinuationPrompt(JSON.stringify({
    conversationContext: {
      currentRequest: "Turn the email above into a template",
      previousStructuredResults: [{ kind: "email_draft_created", emailDrafts: [{ subject: "Intro", body: "Hello brand team. Contact me at creator@example.test." }] }],
    },
  }))
  assert.match(compact, /emailDrafts/)
  assert.match(compact, /Hello brand team/)
  assert.doesNotMatch(compact, /creator@example\.test/)
  assert.match(compact, /\[email redacted\]/)
})

test("a capability can run again when the model supplies a new registered target", async () => {
  const executed: string[][] = []
  let requestCount = 0
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    requestCount += 1
    if (requestCount === 1) return new Response(JSON.stringify({ output: [
      { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "draft" }] },
      { type: "function_call", name: "draft", call_id: "draft-a", arguments: JSON.stringify({ brandIds: ["brand-a"] }) },
    ] }), { status: 200 })
    if (requestCount === 2) return new Response(JSON.stringify({ output: [
      { type: "function_call", name: "draft", call_id: "draft-b", arguments: JSON.stringify({ brandIds: ["brand-b"] }) },
    ] }), { status: 200 })
    assert.equal(body.tool_choice, "auto")
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "Both requested drafts are saved." }] }] }), { status: 200 })
  }
  const result = await runResponsesHub({ prompt: "Draft for each selected brand", apiKey: "test-key", fetchImpl, tools: [{
    name: "draft", domain: "outreach", description: "Create drafts", permission: "brand_pitch_draft", deferred: true,
    operationInputKeys: ["brandIds"],
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
    execute: async (args) => {
      const ids = args.brandIds as string[]
      executed.push(ids)
      return { ok: true, disposition: "completed", evidenceSteps: [{ toolName: "save_email_draft", status: "succeeded" }], text: `Saved ${ids[0]}.` }
    },
  }] })
  assert.deepEqual(executed, [["brand-a"], ["brand-b"]])
  assert.equal(result.toolCalls, 2)
  assert.equal(result.toolResults.length, 2)
})

test("structured brand responses preserve result order and exclude model-invented entities", () => {
  const result = groundResponsesHubAnswer("Logitech, Samsung, and Anker are my picks.", [{ result: {
    ok: true, disposition: "completed", text: "Encontrei 3 marcas elegíveis.",
    metadata: { kind: "brand_search_results", brands: [{ name: "The Kript" }, { name: "Frontier Airlines" }, { name: "Casely" }] },
  } }])
  assert.equal(result, "Encontrei 3 marcas elegíveis.\n\n1. The Kript\n2. Frontier Airlines\n3. Casely")
})

test("campaign search responses are rendered from exact handler results even when model text denies results", () => {
  const result = groundResponsesHubAnswer("I don’t have any campaign results to list yet.", [{ name: "radar_search_campaigns", result: {
    ok: true, disposition: "completed", workflowId: "creator.campaign.search", campaigns: [{ brandName: "Copper Pine Ceramics", title: "Paid creator tutorial", compensation: { type: "paid", minUsd: 425, maxUsd: 475 }, backendOpenNow: true, remainingSlots: 2 }],
  } }], "en")
  assert.equal(result, "Campaigns found:\nCopper Pine Ceramics — Paid creator tutorial — USD 425–475 — open now; 2 slots remaining")
})

test("Maven direct-chat result grounding preserves only terms and questions returned by the proposal handler", () => {
  const result = groundResponsesHubAnswer("I could not find the proposal.", [{ name: "maven_review_proposal", result: {
    ok: true, disposition: "completed", workflowId: "creator.brand_deal.review", sourceSubject: "Copper Pine paid pottery proposal",
    terms: [{ term: "Compensation", status: "explicit", value: "USD 450" }, { term: "Usage", status: "ambiguous", value: "90 days organic usage" }],
    questions: ["Confirm the payment date."],
  } }], "en")
  assert.equal(result, "Proposal terms identified:\nSource: Copper Pine paid pottery proposal\n- Compensation (explicit): USD 450\n- Usage (ambiguous): 90 days organic usage\n\nQuestions to clarify:\n- Confirm the payment date.")
})

test("partial failures keep the successful structured result as the user-facing outcome", () => {
  const result = groundResponsesHubAnswer("Nothing was completed.", [
    { result: { ok: true, disposition: "completed", text: "Salvei dois rascunhos sem enviar emails.", metadata: { kind: "email_draft_created", batch: true, drafts: [{ brandName: "First Brand" }, { brandName: "Second Brand" }] } } },
    { result: { ok: true, disposition: "failed", errorCode: "workflow_completion_evidence_missing", text: "Select a brand." } },
  ])
  assert.equal(result, "Salvei dois rascunhos sem enviar emails.\n\n1. First Brand\n2. Second Brand")
})

test("sanitized exception details remove identifiers, addresses, and URLs", () => {
  const sanitized = sanitizeAiHubException(Object.assign(new Error("Rejected user@sample.test https://private.test/task_1234567890"), { code: "bad_payload", param: "input" }))
  assert.equal(sanitized.type, "Error")
  assert.equal(sanitized.code, "bad_payload")
  assert.equal(sanitized.param, "input")
  assert.equal(sanitized.message, "Rejected [email redacted] [url redacted]")
  assert.equal(sanitized.cause, null)
  assert.equal(sanitized.recoverable, null)
  assert.equal(sanitized.httpStatus, null)
  assert.equal(sanitized.retryAttempt, null)
  assert.ok(typeof sanitized.stack === "string")
  assert.doesNotMatch(sanitized.stack || "", /user@sample\.test|private\.test|task_1234567890/)
})

test("Hub model output is sanitized while the controller receipt keeps original creator metadata", async () => {
  let modelOutput = ""
  const actualMetadata = { kind: "brand_send_contact_picker", brandGroups: [{ choices: [{ label: "creator@brand.test", value: "creator@brand.test" }] }] }
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    if (body.tool_choice === "none") modelOutput = JSON.stringify(body.input)
    return new Response(JSON.stringify(body.tool_choice !== "none" ? { output: [
      { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "picker" }] },
      { type: "function_call", name: "picker", call_id: "picker-1", arguments: "{}" },
    ] } : { output: [{ type: "message", content: [{ type: "output_text", text: "Choose a recipient." }] }] }), { status: 200 })
  }
  const result = await runResponsesHub({ prompt: "Send this pitch", apiKey: "test-key", fetchImpl, tools: [{
    name: "picker", domain: "outreach", description: "Prepare a picker", permission: "brand.send", deferred: true,
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
    execute: async () => ({
      __hubModelOutput: { metadata: { kind: "brand_send_contact_picker", brandGroups: [{ choices: [{ label: "[email redacted]", value: "[email redacted]" }] }] } },
      __hubCreatorResult: { metadata: actualMetadata, disposition: "awaiting_input", stopLoop: true },
    }),
  }] })
  assert.doesNotMatch(modelOutput, /creator@brand\.test/)
  assert.match(modelOutput, /brand_send_contact_picker/)
  assert.equal((result.toolResults[0].result as any).metadata.brandGroups[0].choices[0].value, "creator@brand.test")
})

test("evaluator can optimize wording from structured evidence without a tool call", async () => {
  let body: any
  const fetchImpl: typeof fetch = async (_url, init) => {
    body = JSON.parse(String(init?.body || "{}"))
    return new Response(JSON.stringify({
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ verdict: "correct", response: "I prepared the draft for your review.", deliverables: [{ key: "pitch.body", kind: "pitch", language: "Portuguese", content: "Olá, Aster." }] }) }] }],
      usage: { input_tokens: 100, output_tokens: 20 },
    }), { status: 200 })
  }
  const result = await evaluateResponsesHubAnswer({
    prompt: "Draft a pitch", candidate: "I sent the pitch.", disposition: "awaiting_confirmation", language: "en",
    evidence: [{ tool: "save_email_draft", status: "succeeded", summary: "Saved an unsent draft." }],
    deliverables: [{ key: "pitch.body", kind: "pitch", language: "Portuguese", content: "Hi, Aster." }],
    model: "gpt-6-luna", fetchImpl, apiKey: "test-key",
  })
  assert.equal(result.text, "I prepared the draft for your review.")
  assert.equal(result.deliverables[0].content, "Olá, Aster.")
  assert.equal(result.inputTokens, 100)
  assert.equal(body.store, false)
  assert.equal(body.tools, undefined)
})

test("progressive conversation summary retains recent language and task context", async () => {
  let body: any
  let modelCall: any = null
  const fetchImpl: typeof fetch = async (_url, init) => {
    body = JSON.parse(String(init?.body || "{}"))
    return new Response(JSON.stringify({
      output: [{ type: "message", content: [{ type: "output_text", text: "The creator is preparing a skincare pitch in English; the draft awaits review." }] }],
      usage: { input_tokens: 30, output_tokens: 12 },
    }), { status: 200, headers: { "x-request-id": "req-summary-123" } })
  }
  const result = await summarizeResponsesHubConversation({
    previousSummary: "Earlier goal: contact selected brands.",
    messages: [{ role: "user", content: "Please draft this in English." }, { role: "assistant", content: "A draft is ready." }],
    model: "gpt-6-luna", fetchImpl, apiKey: "test-key",
    onModelCall: (event) => { modelCall = event },
  })
  assert.match(result.summary, /skincare pitch in English/)
  assert.match(body.input, /Earlier goal: contact selected brands/)
  assert.match(body.instructions, /without email addresses/)
  assert.deepEqual({ model: modelCall.model, inputTokens: modelCall.inputTokens, outputTokens: modelCall.outputTokens, providerRequestId: modelCall.providerRequestId, stageStatus: modelCall.status }, { model: "gpt-6-luna", inputTokens: 30, outputTokens: 12, providerRequestId: "req-summary-123", stageStatus: "succeeded" })
})

test("evaluator and summary retain sanitized provider failure details and request IDs", async () => {
  const fetchImpl: typeof fetch = async () => new Response(JSON.stringify({ error: {
    type: "invalid_request_error", code: "bad_input", param: "input", message: "Rejected user@example.test at https://private.test/path",
  } }), { status: 400, headers: { "x-request-id": "req-diagnostic-123" } })
  const observed: any[] = []
  const common = { fetchImpl, apiKey: "test-key", model: "gpt-6-luna", onModelCall: (event: any) => observed.push(event) }
  await assert.rejects(evaluateResponsesHubAnswer({
    ...common, prompt: "Draft", candidate: "Draft ready", disposition: "completed", language: "en", evidence: [],
  }))
  await assert.rejects(summarizeResponsesHubConversation({
    ...common, previousSummary: "", messages: [{ role: "user", content: "Hello" }],
  }))
  assert.equal(observed.length, 2)
  assert.ok(observed.every((event) => event.providerRequestId === "req-diagnostic-123" && event.providerError.httpStatus === 400))
  assert.ok(observed.every((event) => !JSON.stringify(event.providerError).includes("user@example.test")))
  assert.ok(observed.every((event) => !JSON.stringify(event.providerError).includes("private.test")))
})

test("inbox telemetry distinguishes absent and invalid sanitized search criteria", () => {
  const absent: any = summarizeCapabilityArguments({ inboxOperation: "search" })
  assert.ok(absent.missingRelevantFields.includes("inboxSearchTerms"))
  const invalid: any = summarizeCapabilityArguments({ inboxOperation: "search", inboxSearchTerms: "hello@test.example", inboxFolder: "inbox" })
  assert.equal(invalid.inboxSearchTerms, "[email redacted]")
  assert.ok(invalid.invalidFields.includes("inboxSearchTerms"))
  assert.equal(JSON.stringify(invalid).includes("hello@test.example"), false)
})
