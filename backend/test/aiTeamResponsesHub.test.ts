import test from "node:test"
import assert from "node:assert/strict"
import { evaluateResponsesHubAnswer, groundResponsesHubAnswer, runResponsesHub, sanitizeAiHubException, sanitizeResponsesApiError, summarizeResponsesHubConversation, summarizeCapabilityArguments } from "../src/services/aiTeamResponsesHub.js"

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
  })
  assert.equal(toolRuns, 0)
})

test("provider error sanitizer extracts only the provider error fields and bounds sensitive text", () => {
  assert.deepEqual(sanitizeResponsesApiError({ error: {
    type: "invalid_request_error", code: "unsupported_parameter", param: "reasoning.effort",
    message: "Invalid value for user@example.test: Bearer abcdef123456 and https://private.example/path",
    request_id: "private-request-id", body: "full prompt must not be logged",
  } }), {
    type: "invalid_request_error", code: "unsupported_parameter", param: "reasoning.effort",
    message: "Invalid value for [email redacted]: Bearer [redacted] and [url redacted]",
  })
  assert.equal(sanitizeResponsesApiError({ error: { message: "" } }), undefined)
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
    if (requestCount === 2) {
      assert.equal(body.tool_choice, "none")
      return new Response(JSON.stringify({ output: [{ type: "function_call", name: "delete", call_id: "delete-1", arguments: "{}" }] }), { status: 200 })
    }
    assert.match(JSON.stringify(body.input), /hub_loop_stopped_after_pending_or_irreversible_result/)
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

test("partial failures keep the successful structured result as the user-facing outcome", () => {
  const result = groundResponsesHubAnswer("Nothing was completed.", [
    { result: { ok: true, disposition: "completed", text: "Salvei dois rascunhos sem enviar emails.", metadata: { kind: "email_draft_created", batch: true, drafts: [{ brandName: "First Brand" }, { brandName: "Second Brand" }] } } },
    { result: { ok: true, disposition: "failed", errorCode: "workflow_completion_evidence_missing", text: "Select a brand." } },
  ])
  assert.equal(result, "Salvei dois rascunhos sem enviar emails.\n\n1. First Brand\n2. Second Brand")
})

test("sanitized exception details remove identifiers, addresses, and URLs", () => {
  assert.deepEqual(sanitizeAiHubException(Object.assign(new Error("Rejected user@sample.test https://private.test/task_1234567890"), { code: "bad_payload", param: "input" })), {
    type: "Error", code: "bad_payload", param: "input", message: "Rejected [email redacted] [url redacted]",
  })
})

test("Hub model output is sanitized while the controller receipt keeps original creator metadata", async () => {
  let modelOutput = ""
  const actualMetadata = { kind: "brand_send_contact_picker", brandGroups: [{ choices: [{ label: "creator@brand.test", value: "creator@brand.test" }] }] }
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    if (body.input.length > 1) modelOutput = String(body.input.at(-1)?.output || "")
    return new Response(JSON.stringify(body.input.length === 1 ? { output: [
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
    }), { status: 200 })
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
  assert.deepEqual({ model: modelCall.model, inputTokens: modelCall.inputTokens, outputTokens: modelCall.outputTokens, stageStatus: modelCall.status }, { model: "gpt-6-luna", inputTokens: 30, outputTokens: 12, stageStatus: "succeeded" })
})

test("inbox telemetry distinguishes absent and invalid sanitized search criteria", () => {
  const absent: any = summarizeCapabilityArguments({ inboxOperation: "search" })
  assert.ok(absent.missingRelevantFields.includes("inboxSearchTerms"))
  const invalid: any = summarizeCapabilityArguments({ inboxOperation: "search", inboxSearchTerms: "hello@test.example", inboxFolder: "inbox" })
  assert.equal(invalid.inboxSearchTerms, "[email redacted]")
  assert.ok(invalid.invalidFields.includes("inboxSearchTerms"))
  assert.equal(JSON.stringify(invalid).includes("hello@test.example"), false)
})
