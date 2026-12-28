import test from "node:test"
import assert from "node:assert/strict"
import { isResponsesHubEnabled, runResponsesHub } from "../src/services/aiTeamResponsesHub.js"

test("Responses Hub is explicitly opt-in", () => {
  assert.equal(isResponsesHubEnabled({}), false)
  assert.equal(isResponsesHubEnabled({ WECOLLABLY_RESPONSES_HUB_ENABLED: "true" }), true)
  assert.equal(isResponsesHubEnabled({ WECOLLABLY_RESPONSES_HUB_ENABLED: "1" }), false)
})

test("dynamic discovery exposes matching tools and runs bounded function calls", async () => {
  const requests: any[] = []
  let sent = 0
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    requests.push(body)
    if (requests.length === 1) return new Response(JSON.stringify({
      output: [{ type: "function_call", name: "tool_search", call_id: "search-1", arguments: JSON.stringify({ query: "brands" }) }],
      usage: { input_tokens: 20, output_tokens: 5 },
    }), { status: 200 })
    if (requests.length === 2) return new Response(JSON.stringify({
      output: [{ type: "function_call", name: "find_brands", call_id: "brands-1", arguments: JSON.stringify({ category: "skincare" }) }],
      usage: { input_tokens: 30, output_tokens: 8 },
    }), { status: 200 })
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "I found three skincare brands." }] }], usage: { input_tokens: 10, output_tokens: 9 } }), { status: 200 })
  }
  const result = await runResponsesHub({
    prompt: "Find skincare brands",
    apiKey: "test-key",
    fetchImpl,
    tools: [{
      name: "find_brands", domain: "brands", description: "Search the brand directory.", permission: "brand.search",
      parameters: { type: "object", properties: { category: { type: "string" } }, required: ["category"], additionalProperties: false },
      execute: async () => { sent += 1; return { ok: true, count: 3 } },
    }],
  })
  assert.equal(result.text, "I found three skincare brands.")
  assert.equal(result.steps, 3)
  assert.equal(result.toolCalls, 1)
  assert.equal(sent, 1)
  assert.equal(requests[0].tool_choice, "auto")
  assert.equal(requests[0].tools.length, 1)
  assert.equal(requests[1].tools.some((tool: any) => tool.name === "find_brands"), true)
  assert.equal(requests[2].input.at(-1).type, "function_call_output")
})

test("repeated identical calls do not execute twice", async () => {
  let sent = 0
  let requestCount = 0
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    requestCount += 1
    if (requestCount === 1) return new Response(JSON.stringify({ output: [{ type: "function_call", name: "tool_search", call_id: "s", arguments: '{"query":"brands"}' }] }), { status: 200 })
    if (requestCount < 4) return new Response(JSON.stringify({ output: [{ type: "function_call", name: "find_brands", call_id: `c${requestCount}`, arguments: '{"category":"beauty"}' }] }), { status: 200 })
    assert.match(JSON.stringify(body.input), /repeated_tool_call_stopped/)
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "Done." }] }] }), { status: 200 })
  }
  const result = await runResponsesHub({ prompt: "Find brands", apiKey: "test-key", fetchImpl, tools: [{
    name: "find_brands", domain: "brands", description: "Search brands.", permission: "brand.search",
    parameters: { type: "object", properties: { category: { type: "string" } }, required: ["category"], additionalProperties: false },
    execute: async () => { sent += 1; return { ok: true } },
  }] })
  assert.equal(result.text, "Done.")
  assert.equal(sent, 1)
})
