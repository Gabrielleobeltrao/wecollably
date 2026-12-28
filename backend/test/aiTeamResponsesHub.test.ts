import test from "node:test"
import assert from "node:assert/strict"
import { evaluateResponsesHubAnswer, isResponsesHubEnabled, runResponsesHub, summarizeResponsesHubConversation } from "../src/services/aiTeamResponsesHub.js"

test("Responses Hub is explicitly opt-in", () => {
  assert.equal(isResponsesHubEnabled({}), false)
  assert.equal(isResponsesHubEnabled({ WECOLLABLY_RESPONSES_HUB_ENABLED: "true" }), true)
  assert.equal(isResponsesHubEnabled({ WECOLLABLY_RESPONSES_HUB_ENABLED: "1" }), false)
})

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

test("evaluator can optimize wording from structured evidence without a tool call", async () => {
  let body: any
  const fetchImpl: typeof fetch = async (_url, init) => {
    body = JSON.parse(String(init?.body || "{}"))
    return new Response(JSON.stringify({
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ verdict: "correct", response: "I prepared the draft for your review." }) }] }],
      usage: { input_tokens: 100, output_tokens: 20 },
    }), { status: 200 })
  }
  const result = await evaluateResponsesHubAnswer({
    prompt: "Draft a pitch", candidate: "I sent the pitch.", disposition: "awaiting_confirmation", language: "en",
    evidence: [{ tool: "save_email_draft", status: "succeeded", summary: "Saved an unsent draft." }],
    model: "gpt-6-luna", fetchImpl, apiKey: "test-key",
  })
  assert.equal(result.text, "I prepared the draft for your review.")
  assert.equal(result.inputTokens, 100)
  assert.equal(body.store, false)
  assert.equal(body.tools, undefined)
})

test("progressive conversation summary retains recent language and task context", async () => {
  let body: any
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
  })
  assert.match(result.summary, /skincare pitch in English/)
  assert.match(body.input, /Earlier goal: contact selected brands/)
  assert.match(body.instructions, /without email addresses/)
})
