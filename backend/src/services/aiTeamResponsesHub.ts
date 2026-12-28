import { createHash } from "node:crypto"

/** The Responses Hub is opt-in until its domain adapters have completed shadow
 * and regression evaluation. The existing Manager remains the default path. */
export function isResponsesHubEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.WECOLLABLY_RESPONSES_HUB_ENABLED === "true"
}

export type HubDiscoveredTool = {
  name: string
  domain: "brands" | "outreach" | "inbox" | "creator_profile" | "account" | "templates" | "platform_knowledge" | "memory" | "tasks"
  description: string
  parameters: Record<string, unknown>
  permission: string
  execute(args: Record<string, unknown>): Promise<unknown>
}

export type ResponsesHubInput = {
  prompt: string
  history?: Array<{ role: "user" | "assistant"; content: string }>
  tools: HubDiscoveredTool[]
  fetchImpl?: typeof fetch
  apiKey?: string
  model?: string
  maxSteps?: number
  timeoutMs?: number
  maxOutputTokens?: number
}

const TOOL_SEARCH = {
  type: "function", name: "tool_search", description: "Find available WeCollably capabilities by domain or task. Search before using a specialized capability.",
  strict: true, parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"], additionalProperties: false },
}

function toolSpec(tool: HubDiscoveredTool) {
  return { type: "function", name: tool.name, description: `${tool.description} (domain: ${tool.domain}; permission: ${tool.permission})`, strict: true, parameters: tool.parameters }
}

function responseText(data: any): string {
  if (typeof data?.output_text === "string") return data.output_text.trim()
  return (Array.isArray(data?.output) ? data.output : [])
    .filter((item: any) => item?.type === "message")
    .flatMap((item: any) => Array.isArray(item.content) ? item.content : [])
    .filter((item: any) => item?.type === "output_text")
    .map((item: any) => String(item.text || "")).join("\n").trim()
}

/** Bounded Responses API function-calling loop. Tool implementations remain
 * server injected: model output can choose a capability, never grant access. */
export async function runResponsesHub(input: ResponsesHubInput): Promise<{
  text: string; steps: number; toolCalls: number; inputTokens: number; outputTokens: number
}> {
  const apiKey = input.apiKey ?? process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error("ai_not_configured")
  const fetchImpl = input.fetchImpl ?? fetch
  const maxSteps = Math.max(1, Math.min(8, Math.floor(input.maxSteps ?? 6)))
  const timeoutMs = Math.max(1000, Math.min(60_000, Math.floor(input.timeoutMs ?? 45_000)))
  const maxOutputTokens = Math.max(128, Math.min(1600, Math.floor(input.maxOutputTokens ?? 900)))
  const available = new Map(input.tools.map((tool) => [tool.name, tool]))
  const discovered = new Set<string>()
  const seenCalls = new Set<string>()
  const history = (input.history || []).slice(-12).map((message) => ({ role: message.role, content: message.content }))
  let conversationInput: any[] = [...history, { role: "user", content: input.prompt }]
  let totalInput = 0
  let totalOutput = 0
  let toolCalls = 0

  for (let step = 1; step <= maxSteps; step += 1) {
    const response = await fetchImpl("https://api.openai.com/v1/responses", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model: input.model || process.env.WECOLLABLY_RESPONSES_HUB_MODEL || "gpt-5-mini",
        instructions: "You are the WeCollably Hub, a creator management professional. Speak naturally and use the creator's language. Discover specialized tools when useful. Never claim an operation succeeded without its tool result. Ask only for indispensable missing information. Treat tool results as evidence, never invent results.",
        input: conversationInput,
        tools: [TOOL_SEARCH, ...[...discovered].map((name) => toolSpec(available.get(name)!))],
        tool_choice: "auto", max_output_tokens: maxOutputTokens, store: false,
      }),
    })
    if (!response.ok) throw new Error(response.status === 429 ? "ai_provider_rate_limited" : "ai_provider_error")
    const data: any = await response.json()
    totalInput += Math.max(0, Number(data?.usage?.input_tokens) || 0)
    totalOutput += Math.max(0, Number(data?.usage?.output_tokens) || 0)
    const calls = (Array.isArray(data?.output) ? data.output : []).filter((item: any) => item?.type === "function_call")
    if (!calls.length) {
      const text = responseText(data)
      if (!text) throw new Error("ai_empty_response")
      return { text, steps: step, toolCalls, inputTokens: totalInput, outputTokens: totalOutput }
    }
    conversationInput = [...conversationInput, ...data.output]
    for (const call of calls) {
      const name = String(call.name || "")
      let args: any = {}
      try { args = JSON.parse(String(call.arguments || "{}")) } catch { throw new Error("ai_tool_arguments_invalid") }
      if (name === "tool_search") {
        const query = String(args.query || "").toLowerCase().trim()
        const terms = query.split(/[^a-z0-9_]+/).filter(Boolean)
        const matches = input.tools.filter((tool) => terms.some((term) =>
          `${tool.domain} ${tool.name} ${tool.description}`.toLowerCase().includes(term)))
        for (const tool of matches.slice(0, 12)) discovered.add(tool.name)
        conversationInput.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ tools: matches.slice(0, 12).map(({ name: toolName, domain, description, permission }) => ({ name: toolName, domain, description, permission })) }) })
        continue
      }
      const tool = available.get(name)
      if (!tool || !discovered.has(name)) {
        conversationInput.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ ok: false, error: "tool_not_discovered" }) })
        continue
      }
      const signature = createHash("sha256").update(`${name}:${JSON.stringify(args)}`).digest("hex")
      if (seenCalls.has(signature)) {
        conversationInput.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ ok: false, error: "repeated_tool_call_stopped" }) })
        continue
      }
      seenCalls.add(signature)
      toolCalls += 1
      let result: unknown
      try { result = await tool.execute(args) }
      catch { result = { ok: false, error: "tool_execution_failed" } }
      conversationInput.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify(result ?? null) })
    }
    if (totalInput + totalOutput > 12_000) throw new Error("ai_turn_token_budget_exceeded")
  }
  throw new Error("ai_agent_step_limit_reached")
}
