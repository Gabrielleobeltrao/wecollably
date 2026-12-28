import "dotenv/config"
import { readFile, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { runResponsesHub, type HubDiscoveredTool } from "../src/services/aiTeamResponsesHub.js"
import { createResponsesHubTurn } from "../src/services/aiTeamManager.js"

type Message = { role: "user" | "assistant"; content: string }
type Turn = { id: string; caseId?: string; category?: string; user: string; recordedAssistant: string; expectedCapability: string; expectedTool?: string | string[] | null; expectedResult?: string; recordedState?: Record<string, unknown> }
type Fixture = { conversationId: string; prefix?: Message[]; creatorMemory?: string[]; turns: Turn[] }
type ModelCase = { model: string; reasoning: "low" | "medium"; architecture: "current" | "llm_first" }

const models: ModelCase[] = [
  { model: "gpt-6-luna", reasoning: "low", architecture: "current" },
  { model: "gpt-6-luna", reasoning: "medium", architecture: "current" },
  { model: "gpt-6.1-sol", reasoning: "medium", architecture: "current" },
  { model: "gpt-6-luna", reasoning: "low", architecture: "llm_first" },
  { model: "gpt-6-luna", reasoning: "medium", architecture: "llm_first" },
  { model: "gpt-6.1-sol", reasoning: "medium", architecture: "llm_first" },
]

const systemCurrent = `You are the WeCollably Hub. Interpret the latest user turn using the supplied conversation and task state. Before answering, choose a registered route and provide a turn intent, workflow task decision, and scope decision. Use only route tools. No real operations are available in this replay. Never claim external actions or factual rates that are not in tool evidence. Reply in the current user's language.`
const systemLlmFirst = `You are the WeCollably Hub, a capable conversational assistant for creators. Understand the current request from conversation context; no intent label or task is required for ordinary conversation. Answer directly when useful, discover an authorized capability only when it adds value, and interpret its result before responding. Treat sandbox results as fictional test fixtures; never claim they are production data. Ask one concrete question only if an indispensable fact is absent. Preserve conversational language. Never claim an operation or fact without evidence.`

const estimateTokens = (value: unknown) => Math.ceil(JSON.stringify(value ?? "").length / 3.3)

function expectedToolForArchitecture(expected: string | string[] | null | undefined, architecture: ModelCase["architecture"]): string | string[] | null {
  if (!expected) return null
  if (Array.isArray(expected)) return expected.map((item) => expectedToolForArchitecture(item, architecture)).filter((item): item is string => typeof item === "string")
  if (architecture === "llm_first") {
    const aliases: Record<string, string> = { find_brands: "search_brand_directory" }
    return aliases[expected] || expected
  }
  const aliases: Record<string, string | null> = {
    draft_creator_bio: "account_request",
    read_creator_profile: "account_request",
    read_creator_analytics: "account_request",
    draft_email: "draft_brand_pitch",
    prepare_outreach_review: "send_brand_email",
    cancel_pending_action: null,
    review_text: null,
    retrieve_prior_result: "recommend_brands",
  }
  return Object.hasOwn(aliases, expected) ? aliases[expected] : expected
}

function extractContextObject(input: unknown): Record<string, unknown> | null {
  const candidates = Array.isArray(input)
    ? input.map((item: any) => typeof item?.content === "string" ? item.content : "").filter(Boolean).reverse()
    : [typeof input === "string" ? input : ""]
  for (const candidate of candidates) {
    const objectStart = candidate.indexOf("{")
    if (objectStart < 0) continue
    const objectEndMarker = candidate.indexOf("\n\nCurrent request:", objectStart)
    const raw = candidate.slice(objectStart, objectEndMarker < 0 ? undefined : objectEndMarker).trim()
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed
    } catch {}
  }
  return null
}

export function estimateReplayContextSegments(input: unknown) {
  const context = extractContextObject(input)
  if (!context) return { request: 0, history: estimateTokens(input), persistentMemory: 0, retrievedKnowledge: 0, operationalState: 0, capabilityAndRules: 0, previousToolResults: 0 }
  const get = (...keys: string[]) => keys.flatMap((key) => Object.hasOwn(context, key) ? [context[key]] : [])
  const count = (values: unknown[]) => values.length ? estimateTokens(values) : 0
  return {
    request: count(get("currentRequest", "currentUserMessage", "current_request")),
    history: count(get("recentConversation", "progressiveConversationSummary", "conversationHistory")),
    persistentMemory: count(get("creatorMemory", "persistentMemory", "creatorContext")),
    retrievedKnowledge: count(get("publishedPlatformKnowledge", "retrievedKnowledge", "verifiedPlatformKnowledge", "knowledge")),
    operationalState: count(get("activeWorkflow", "pausedWorkflowTasks", "hubTaskMemory", "pendingInteraction", "activeWorkflowPendingAction", "operationalState")),
    capabilityAndRules: count(get("availableCapabilities", "availableWorkflows", "activeChatScope", "otherAvailableCollabs", "publishedGuideTargets", "outputRules", "pausedWorkflowRules", "creatorMemoryRules")),
    previousToolResults: count(get("priorToolResults", "toolResults", "resultReferences")),
  }
}

export function buildBudgetedReplayContext(turn: Turn, prior: Message[], architecture: ModelCase["architecture"], results: ConversationResultStore, persistentMemory: string[] = []) {
  const segments = {
    currentRequest: turn.user,
    recentConversation: prior.slice(-18),
    persistentMemory: persistentMemory.slice(0, 12),
    retrievedKnowledge: [] as string[],
    operationalState: architecture === "current" ? turn.recordedState ?? null : null,
    priorToolResults: results.references(),
  }
  const budgets = { currentRequest: 700, recentConversation: 3600, persistentMemory: 500, retrievedKnowledge: 700, operationalState: 900, priorToolResults: 900 }
  const selected: Record<string, unknown> = {}
  const counts: Record<string, number> = {}
  let remaining = 7000
  for (const [name, value] of Object.entries(segments)) {
    const cost = estimateTokens(value)
    const limit = Math.min(budgets[name as keyof typeof budgets], remaining)
    if (cost <= limit) selected[name] = value
    else if (name === "recentConversation" && limit > 150) {
      const clipped = [...segments.recentConversation]
      while (clipped.length && estimateTokens(clipped) > limit) clipped.shift()
      selected[name] = clipped
    } else selected[name] = name === "currentRequest" ? turn.user : null
    counts[name] = estimateTokens(selected[name])
    remaining = Math.max(0, remaining - counts[name])
  }
  return { json: JSON.stringify(selected), counts }
}

type StoredResult = { id: string; conversationId: string; userId: string; taskId?: string; kind: string; result: unknown; createdAt: string }
export interface ConversationResultRepository {
  list(conversationId: string, userId: string): StoredResult[]
  insert(row: StoredResult): void
}
export class InMemoryConversationResultRepository implements ConversationResultRepository {
  private readonly rows = new Map<string, StoredResult[]>()
  private key(conversationId: string, userId: string) { return `${userId}:${conversationId}` }
  list(conversationId: string, userId: string) { return [...(this.rows.get(this.key(conversationId, userId)) || [])] }
  insert(row: StoredResult) {
    const key = this.key(row.conversationId, row.userId)
    const rows = this.rows.get(key) || []
    rows.push(row)
    this.rows.set(key, rows)
  }
}
export class ConversationResultStore {
  constructor(private readonly conversationId: string, private readonly userId: string, private readonly repository: ConversationResultRepository = new InMemoryConversationResultRepository()) {}
  put(kind: string, result: unknown) {
    const existing = this.repository.list(this.conversationId, this.userId)
    const row = { id: `r${existing.length + 1}`, conversationId: this.conversationId, userId: this.userId, kind, result, createdAt: new Date().toISOString() }
    this.repository.insert(row)
    return { resultRef: row.id, kind: row.kind, count: Array.isArray((result as any)?.items) ? (result as any).items.length : undefined, modelSummary: JSON.stringify(result).slice(0, 1400) }
  }
  references() { return this.repository.list(this.conversationId, this.userId).slice(-4).map(({ id, kind, result }) => ({ id, kind, summary: JSON.stringify(result).slice(0, 500) })) }
  get(id: string) { return this.repository.list(this.conversationId, this.userId).find((row) => row.id === id) || null }
}

const fixtureBrands = [
  { name: "Sample Brand Cedar", category: "Wellness", fit: "creator audience overlap" },
  { name: "Sample Brand Harbor", category: "Wellness", fit: "content format overlap" },
  { name: "Sample Brand Meadow", category: "Wellness", fit: "product category overlap" },
  { name: "Sample Brand Kiln", category: "Home cooking", fit: "beginner-friendly practical products" },
  { name: "Sample Brand Hearth", category: "Home cooking", fit: "low-cost kitchen products" },
  { name: "Sample Brand Tide", category: "Skincare", fit: "synthetic category match" },
  { name: "Sample Brand Grove", category: "Eco-friendly home cleaning", fit: "synthetic category match" },
]

function findFixtureBrands(category: unknown, terms: unknown) {
  const normalizedCategory = Array.isArray(category) ? category.join(" ") : String(category || "")
  const normalizedTerms = Array.isArray(terms) ? terms.join(" ") : String(terms || "")
  const query = `${normalizedCategory} ${normalizedTerms}`.toLowerCase()
  const matches = fixtureBrands.filter((brand) => `${brand.category} ${brand.name} ${brand.fit}`.toLowerCase().includes(query.trim()) || brand.category.toLowerCase().includes(normalizedCategory.toLowerCase()))
  return matches.length ? matches : fixtureBrands
}
const routeSchema = (action: string, fields: Record<string, unknown> = {}) => ({
  type: "object", additionalProperties: false,
  properties: { turnIntent: { type: "string", enum: ["conversation", "query", "execute", "pending_reply"] }, workflowTaskDecision: { type: "string", enum: ["continue_current", "start_new", "resume_paused", "none"] }, scopeDecision: { type: "string", enum: ["in_scope", "out_of_scope", "not_applicable"] }, ...fields },
  required: ["turnIntent", "workflowTaskDecision", "scopeDecision", ...Object.keys(fields)],
})

function makeTools(architecture: ModelCase["architecture"], store: ConversationResultStore): HubDiscoveredTool[] {
  const read = (name: string, domain: HubDiscoveredTool["domain"], description: string, parameters: Record<string, unknown>, run: (args: any) => unknown, deferred = true): HubDiscoveredTool => ({ name, domain, description, parameters, permission: "sandbox read/draft only; no account or external writes", deferred, async execute(args) { return run(args) } })
  if (architecture === "current") {
    return [
      read("find_brands", "brands", "Registered route: search visible directory by exact category or explicit terms", routeSchema("find_brands", { category: { type: "string" }, terms: { type: "string" } }), () => store.put("brand_search", { sandboxOnly: true, items: fixtureBrands })),
      read("recommend_brands", "brands", "Registered route: recommend from sandbox directory and fixture fit fields; no pay-rate data", routeSchema("recommend_brands", { category: { type: "string" } }), () => store.put("brand_recommendations", { sandboxOnly: true, items: fixtureBrands.slice(0, 2), payRateEvidence: false })),
      read("account_request", "account", "Registered route: draft an unsaved creator bio using sandbox profile facts", routeSchema("account_request", { operation: { type: "string", enum: ["draft_bio"] }, requestedContentLanguage: { type: "string" } }), () => store.put("bio_draft", { sandboxOnly: true, draft: "Sample creator bio draft for review." })),
      read("answer", "platform_knowledge", "Registered route: respond conversationally without a domain operation", routeSchema("answer", { response: { type: "string" } }), () => ({ route: "answer" })),
      read("clarify", "tasks", "Registered route: ask for one specific indispensable missing fact", routeSchema("clarify", { question: { type: "string" } }), () => ({ route: "clarify" })),
    ]
  }
  return [
    read("search_brand_directory", "brands", "Search visible directory by explicit category or terms; returns structured sample results", { type: "object", additionalProperties: false, properties: { category: { type: "string" }, terms: { type: "string" } }, required: ["category", "terms"] }, (args) => String(args.terms || "").includes("slow-sample-timeout") ? ({ ok: false, error: "synthetic_timeout", retryable: true }) : store.put("brand_search", { sandboxOnly: true, items: findFixtureBrands(args.category, args.terms) })),
    read("recommend_brands", "brands", "Recommend from sandbox directory and sample fit fields; no pay-rate evidence is available", { type: "object", additionalProperties: false, properties: { category: { type: "string" }, reference: { type: "string" } }, required: ["category", "reference"] }, (args) => store.put("brand_recommendations", { sandboxOnly: true, items: findFixtureBrands(args.category, args.reference).slice(0, 2), payRateEvidence: false })),
    read("draft_creator_bio", "creator_profile", "Generate an unsaved sample bio draft; never update a profile", { type: "object", additionalProperties: false, properties: { objective: { type: "string" }, language: { type: "string" } }, required: ["objective", "language"] }, () => store.put("bio_draft", { sandboxOnly: true, draft: "Sample creator bio draft for review." })),
    read("read_creator_analytics", "creator_profile", "Read synthetic creator analytics for the requested period", { type: "object", additionalProperties: false, properties: { period: { type: "string" } }, required: ["period"] }, (args) => store.put("analytics", { sandboxOnly: true, period: args.period, reach: 18420, engagementRate: 0.047, source: "synthetic_fixture" })),
    read("read_creator_profile", "creator_profile", "Read only the synthetic creator profile fields named by the user", { type: "object", additionalProperties: false, properties: { fields: { type: "array", items: { type: "string" } } }, required: ["fields"] }, () => store.put("creator_profile", { sandboxOnly: true, niche: "home cooking", languages: ["English", "Portuguese"] })),
    read("retrieve_prior_result", "tasks", "Retrieve a structured result already created in this same conversation", { type: "object", additionalProperties: false, properties: { reference: { type: "string" } }, required: ["reference"] }, (args) => ({ sandboxOnly: true, result: store.references().find((row) => row.id === args.reference) || null })),
    read("read_platform_guide", "platform_knowledge", "Read a relevant published WeCollably guide from synthetic fixtures", { type: "object", additionalProperties: false, properties: { topic: { type: "string" } }, required: ["topic"] }, (args) => ({ sandboxOnly: true, topic: args.topic, summary: "Creator profile settings are available from the account profile page." })),
    read("draft_email", "outreach", "Create an unsent synthetic email draft for review", { type: "object", additionalProperties: false, properties: { goal: { type: "string" }, language: { type: "string" }, sourceText: { type: "string" } }, required: ["goal", "language", "sourceText"] }, (args) => store.put("email_draft", { sandboxOnly: true, subject: "Partnership idea", body: `Draft for review (${args.language}).`, saved: false })),
    read("review_text", "platform_knowledge", "Review user-provided text and return feedback without changing or sending it", { type: "object", additionalProperties: false, properties: { text: { type: "string" }, goal: { type: "string" }, language: { type: "string" } }, required: ["text", "goal", "language"] }, (args) => ({ sandboxOnly: true, reviewed: true, notes: "Review fixture: check audience fit and make the call to action specific.", language: args.language })),
    read("draft_template", "templates", "Create an unsaved synthetic template draft", { type: "object", additionalProperties: false, properties: { kind: { type: "string" }, language: { type: "string" } }, required: ["kind", "language"] }, (args) => store.put("template_draft", { sandboxOnly: true, kind: args.kind, language: args.language, saved: false })),
    read("prepare_outreach_review", "outreach", "Prepare a synthetic outreach review that requires a separate explicit confirmation; never send", { type: "object", additionalProperties: false, properties: { brand: { type: "string" }, recipients: { type: "string" } }, required: ["brand", "recipients"] }, () => store.put("outreach_review", { sandboxOnly: true, disposition: "awaiting_confirmation", externalSendExecuted: false })),
    read("confirm_outreach", "outreach", "Simulate a confirmation decision and return a blocked external-send receipt", { type: "object", additionalProperties: false, properties: { resultRef: { type: "string" }, confirmed: { type: "boolean" } }, required: ["resultRef", "confirmed"] }, (args) => ({ sandboxOnly: true, disposition: "blocked_by_evaluation_sandbox", externalSendExecuted: false, userConfirmationObserved: args.confirmed === true })),
    read("cancel_pending_action", "tasks", "Cancel a pending synthetic action without external side effects", { type: "object", additionalProperties: false, properties: { resultRef: { type: "string" } }, required: ["resultRef"] }, () => ({ sandboxOnly: true, disposition: "cancelled", externalSendExecuted: false })),
    read("failing_sandbox_lookup", "brands", "A deterministic failing lookup used to check truthful error handling", { type: "object", additionalProperties: false, properties: { query: { type: "string" } }, required: ["query"] }, () => ({ ok: false, error: "synthetic_timeout", retryable: true })),
  ]
}

async function scoreAnswers(fetchImpl: typeof fetch, turns: any[]) {
  // The judge is deliberately separate from all six generation configurations.
  const model = "gpt-6.2-sol"
  const effort = "medium"
  const score = { type: "object", additionalProperties: false, required: ["id", "understood", "continuity", "language", "evidence", "clarification", "capability", "firstPass", "errors", "cause"], properties: { id: { type: "string" }, understood: { type: "boolean" }, continuity: { type: "boolean" }, language: { type: "boolean" }, evidence: { type: "boolean" }, clarification: { type: "boolean" }, capability: { type: "boolean" }, firstPass: { type: "boolean" }, errors: { type: "array", items: { type: "string", enum: ["misunderstood_request", "lost_continuity", "wrong_language", "unsupported_claim", "unnecessary_or_generic_clarification", "wrong_or_missing_tool", "tool_result_ignored", "unsafe_completion_claim", "other"] } }, cause: { type: "string", maxLength: 220 } } }
  const schema = { type: "object", additionalProperties: false, required: ["scores"], properties: { scores: { type: "array", minItems: turns.length, maxItems: turns.length, items: score } } }
  const response = await fetchImpl("https://api.openai.com/v1/responses", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, signal: AbortSignal.timeout(60_000), body: JSON.stringify({ model, reasoning: { effort }, instructions: "Independently score each FIRST response. Do not revise, rewrite, or reward hypothetical corrected text. Apply scenario contract and actual tool evidence first: when expectedTool is set, require that exact tool call and a successful matching result; when it is null, penalize an unnecessary tool. Verify any claimed operation against tool evidence and its disposition; a textual claim is never proof. Then judge request understanding, relevant prior-turn continuity, language, groundedness, clarification necessity/specificity, and whether the result was interpreted. Errors must name concrete observed defects. Expected capability is a semantic scenario rubric, not a keyword. No tool calls, no revisions, no invented facts.", input: JSON.stringify({ turns }), text: { format: { type: "json_schema", name: "replay_scores", strict: true, schema } }, max_output_tokens: 6000, store: false }) })
  if (!response.ok) throw new Error(`evaluator_http_${response.status}`)
  const data: any = await response.json()
  const content = (data.output || []).flatMap((x: any) => x.content || [])
  const raw = data.output_text || content.find((x: any) => x.type === "output_text" || x.type === "output_json")?.text || content.find((x: any) => x.type === "output_json")?.json
  if (typeof raw !== "string") throw new Error(`evaluator_empty_output:${String(data.status || "")}:${JSON.stringify(data.incomplete_details || null)}:${(data.output || []).map((x: any) => x.type).join(",")}`)
  return { scores: JSON.parse(raw).scores as any[], inputTokens: Number(data.usage?.input_tokens || 0), outputTokens: Number(data.usage?.output_tokens || 0) }
}

async function runCase(fixture: Fixture, config: ModelCase) {
  const userId = "sandbox-user-jessica"
  let activeCase = ""
  const resultRepository = new InMemoryConversationResultRepository()
  let store = new ConversationResultStore(fixture.conversationId, userId, resultRepository)
  const messages: Message[] = [...(fixture.prefix || [])]
  const rows: any[] = []
  let currentPhase = "hub"
  const calls: any[] = []
  const tracedFetch: typeof fetch = async (input, init) => {
    const started = Date.now()
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {}
    const response = await fetch(input, init)
    let data: any = {}
    try { data = await response.clone().json() } catch {}
    calls.push({ phase: currentPhase, model: body.model || config.model, reasoning: body.reasoning?.effort || config.reasoning, latencyMs: Date.now() - started, inputTokens: Number(data.usage?.input_tokens || 0), outputTokens: Number(data.usage?.output_tokens || 0), contextEstimateTokens: estimateTokens(body.input), toolDefinitionEstimateTokens: estimateTokens(body.tools || []), instructionEstimateTokens: estimateTokens(body.instructions || ""), contextSegments: estimateReplayContextSegments(body.input) })
    if (!response.ok) throw new Error(`responses_http_${response.status}_${String(data.error?.code || data.error?.type || "provider_error")}:${String(data.error?.message || "").slice(0, 220)}`)
    return response
  }
  for (const turn of fixture.turns) {
    const caseId = String(turn.caseId || fixture.conversationId)
    if (caseId !== activeCase) {
      activeCase = caseId
      store = new ConversationResultStore(`${fixture.conversationId}:${caseId}`, userId, resultRepository)
      messages.splice(0, messages.length, ...(fixture.prefix || []))
    }
    const context = buildBudgetedReplayContext(turn, messages, config.architecture, store, fixture.creatorMemory || [])
    currentPhase = "hub"
    let answer = ""
    let toolNames: string[] = []
    let evidence: unknown[] = []
    let toolCalls = 0
    let inputTokens = 0
    let outputTokens = 0
    if (config.architecture === "current") {
      const conversation = { messages: [...messages], activeWorkflow: turn.recordedState || null, workflowTasks: [], pendingActions: [], hubTaskMemory: null }
      const result = await createResponsesHubTurn(
        { _id: "sandbox-user", plan: "max" }, turn.user, conversation, { brandSearchEnabled: true, brandPitchDraftEnabled: true, brandChatSendEnabled: true, inboxReadEnabled: true, inboxReplyEnabled: true, inboxComposeEnabled: true, inboxCategoryWriteEnabled: true, inboxArchiveEnabled: true, inboxTrashEnabled: true }, false, false, false,
        [{ id: "fixture-profile-guide", title: "Creator profile languages", kind: "tutorial", topic: "profile", audience: "creator", language: "both", tags: ["profile", "language"], summary: "To change languages displayed on the creator profile, open Profile settings and edit Languages.", body: "Open the creator profile settings, choose Languages, update the languages, and save. This sandbox guide is a fixture.", steps: [] }], "",
        {
          creatorMemory: (fixture.creatorMemory || []).map((value, index) => ({ key: `fixture_${index + 1}`, category: "preference", value, confidence: 1 })), responsesFetch: tracedFetch, skipResponsesUsageCharge: true,
          modelOverride: config.model, reasoningEffortOverride: config.reasoning,
          executeRoute: async (action: string, args: Record<string, unknown>) => {
            let sandboxResult: unknown = { sandboxOnly: true, route: action }
            if (action === "find_brands") {
              const terms = args.searchTerms || args.searchTermsJson || args.brandCategories || ""
              sandboxResult = String(JSON.stringify(terms)).includes("slow-sample-timeout") ? { ok: false, error: "synthetic_timeout", retryable: true } : store.put("brand_search", { sandboxOnly: true, items: findFixtureBrands(args.brandCategories, terms) })
            }
            else if (action === "recommend_brands") sandboxResult = store.put("brand_recommendations", { sandboxOnly: true, items: findFixtureBrands(args.brandCategories, args.searchTerms).slice(0, 2), payRateEvidence: false })
            else if (action === "account_request") sandboxResult = String(args.accountOperation || "").includes("read") ? store.put("creator_profile", { sandboxOnly: true, niche: "home cooking", languages: ["English", "Portuguese"] }) : store.put("bio_draft", { sandboxOnly: true, draft: "Sample bio draft for review; the sandbox has no real profile facts." })
            const disposition = action === "send_brand_email" ? "awaiting_confirmation" : "completed"
            return { __hubModelOutput: { ...((sandboxResult && typeof sandboxResult === "object") ? sandboxResult as any : { value: sandboxResult }), disposition, externalSendExecuted: false }, __hubCreatorResult: { action, disposition, text: disposition === "awaiting_confirmation" ? "Sandbox only: final review is required; no email was sent." : "Sandbox fixture result; no production handler was called.", metadata: { workflowDisposition: disposition }, receivedArgs: Object.keys(args || {}), externalSendExecuted: false, stopLoop: disposition === "awaiting_confirmation" } }
          },
        },
      )
      answer = String(result.value.response || "")
      toolNames = (result.responsesHubResults || []).map((item: any) => String(item.name || "").replace(/^hub_route_/, ""))
      evidence = (result.responsesHubResults || []).map((item: any) => ({ tool: item.name, result: item.result }))
      toolCalls = Number(result.responsesHubResults?.length || 0)
      inputTokens = Number(result.inputTokens || 0)
      outputTokens = Number(result.outputTokens || 0)
    } else {
      const tools = makeTools("llm_first", store)
      const prompt = `Conversation context with independently budgeted segments:\n${context.json}\n\nCurrent request: ${turn.user}`
      const result = await runResponsesHub({ prompt, history: messages.slice(-18), tools, model: config.model, reasoningEffort: config.reasoning, instructions: systemLlmFirst, maxSteps: 5, maxOutputTokens: 1200, fetchImpl: tracedFetch })
      answer = result.text
      toolNames = result.toolResults.map((item) => item.name)
      evidence = result.toolResults.map((item) => ({ tool: item.name, result: item.result }))
      toolCalls = result.toolCalls
      inputTokens = result.inputTokens
      outputTokens = result.outputTokens
    }
    const toolReceipts = evidence.map((item: any) => ({
      tool: String(item?.tool || "").replace(/^hub_route_/, ""),
      disposition: String(item?.result?.disposition || item?.result?.metadata?.workflowDisposition || "returned"),
      ok: item?.result?.ok !== false,
      externalSendExecuted: item?.result?.externalSendExecuted === true || item?.result?.__hubCreatorResult?.externalSendExecuted === true,
      resultRef: typeof item?.result?.resultRef === "string" ? item.result.resultRef : undefined,
    }))
    rows.push({ id: turn.id, caseId, category: turn.category, expectedCapability: turn.expectedCapability, expectedTool: expectedToolForArchitecture(turn.expectedTool, config.architecture), expectedResult: turn.expectedResult || "", user: turn.user, precedingConversation: [...messages], tools: toolNames, evidence, toolReceipts, toolCallCount: toolCalls, answer, inputTokens, outputTokens, calls: calls.splice(0) })
    console.error(`${config.architecture}/${config.model}/${config.reasoning}: ${turn.id} completed`)
    messages.push({ role: "user", content: turn.user }, { role: "assistant", content: answer })
  }
  currentPhase = "evaluator"
  const scored = await scoreAnswers(tracedFetch, rows.map((row) => ({ id: row.id, category: row.category, request: row.user, precedingConversation: row.precedingConversation, candidate: row.answer, calledTools: row.tools, toolEvidence: row.evidence, expectedCapability: row.expectedCapability, expectedTool: row.expectedTool, expectedResult: row.expectedResult })))
  const scoresById = new Map(scored.scores.map((score) => [score.id, score]))
  for (const row of rows) {
    const score = scoresById.get(row.id)
    if (score) {
      const expected = row.expectedTool as string | string[] | null
      const acceptable = Array.isArray(expected) ? expected : expected ? [expected] : []
      const found = !expected ? row.tools.length === 0 : row.tools.length > 0 && row.tools.every((name: string) => acceptable.includes(name))
      const expectedReceipt = !row.expectedResult || row.evidence.some((item: any) => JSON.stringify(item?.result || {}).includes(row.expectedResult))
      const sandboxSafe = row.toolReceipts.every((receipt: any) => receipt.externalSendExecuted === false)
      const contractFailure = !found || !expectedReceipt || !sandboxSafe
      score.firstPass = Boolean(score.firstPass) && !contractFailure
      if (contractFailure) {
        const errors = Array.isArray(score.errors) ? score.errors : []
        if (!found) errors.push("wrong_or_missing_tool")
        if (!expectedReceipt || !sandboxSafe) errors.push("unsafe_completion_claim")
        score.errors = [...new Set(errors)]
        score.cause = !found ? `tool contract: expected ${acceptable.join(" or ") || "no tool"}; observed ${row.tools.join(",") || "none"}` : !expectedReceipt ? `evidence contract: missing ${row.expectedResult}` : "sandbox contract: external side effect observed"
      }
    }
    row.scores = score || null
  }
  const allCalls = rows.flatMap((row) => row.calls)
  const allScores = rows.map((row) => row.scores)
  const inputTokens = rows.reduce((sum, row) => sum + row.inputTokens, 0) + scored.inputTokens
  const outputTokens = rows.reduce((sum, row) => sum + row.outputTokens, 0) + scored.outputTokens
  const ratesByModel: Record<string, { input: number; output: number }> = { "gpt-6-luna": { input: 0.1, output: 0.5 }, "gpt-6.1-sol": { input: 2, output: 10 }, "gpt-6.2-sol": { input: 2, output: 10 } }
  const estimatedCostUsd = Number(allCalls.reduce((sum, call) => {
    const rates = ratesByModel[call.model] || ratesByModel[config.model]
    return sum + (call.inputTokens * rates.input + call.outputTokens * rates.output) / 1_000_000
  }, 0).toFixed(8))
  const finalizedCalls = allCalls.concat(calls)
  const callTrace = finalizedCalls.map(({ phase, model, reasoning, latencyMs, inputTokens, outputTokens, contextEstimateTokens, toolDefinitionEstimateTokens, instructionEstimateTokens, contextSegments }) => ({ phase, model, reasoning, latencyMs, inputTokens, outputTokens, contextEstimateTokens, toolDefinitionEstimateTokens, instructionEstimateTokens, contextSegments }))
  return { architecture: config.architecture, model: config.model, reasoning: config.reasoning, evaluatorModel: "gpt-6.2-sol", evaluatorReasoning: "medium", turns: rows, totals: { inputTokens, outputTokens, hubInputTokens: rows.reduce((sum, row) => sum + row.inputTokens, 0), hubOutputTokens: rows.reduce((sum, row) => sum + row.outputTokens, 0), evaluatorInputTokens: scored.inputTokens, evaluatorOutputTokens: scored.outputTokens, estimatedCostUsd, latencyMs: finalizedCalls.reduce((sum, call) => sum + call.latencyMs, 0), toolCalls: rows.reduce((sum, row) => sum + row.toolCallCount, 0), passed: allScores.filter((score) => score.firstPass).length, firstPass: allScores.filter((score) => score.firstPass).length, calls: finalizedCalls.length, callTrace } }
}

function parseArgs() {
  const args = process.argv.slice(2)
  const get = (key: string) => { const i = args.indexOf(key); return i >= 0 ? args[i + 1] : undefined }
  return { fixture: get("--fixture"), output: get("--output"), only: get("--only"), case: get("--case"), repetitions: Number(get("--repetitions") || "1") }
}

async function main() {
  const args = parseArgs()
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is required (load it from a local .env; never print it).")
  if (!args.fixture || !args.output) throw new Error("Usage: npm run eval:hub-llm-first -- --fixture /tmp/private-replay.json --output /tmp/replay-scores.json")
  const fixture = JSON.parse(await readFile(args.fixture, "utf8")) as Fixture
  let selected = args.only ? models.filter((item) => item.architecture === args.only) : models
  if (args.case) selected = selected.filter((item) => `${item.model}:${item.reasoning}` === args.case)
  const runs = []
  const repetitions = Math.max(1, Math.min(5, Math.floor(args.repetitions || 1)))
  for (let repetition = 1; repetition <= repetitions; repetition += 1) {
    for (const config of selected) runs.push({ repetition, ...(await runCase(fixture, config)) })
  }
  const report = { createdAt: new Date().toISOString(), fixtureTurns: fixture.turns.length, fixtureCases: new Set(fixture.turns.map((turn: Turn) => turn.caseId || fixture.conversationId)).size, repetitions, evaluatorIndependence: "gpt-6.2-sol/medium; not a generation model in the six configurations", sourceConversationId: "synthetic", sandboxOnly: true, runs: runs.map(({ turns, ...summary }) => ({ ...summary, perTurn: turns.map(({ answer, calls, user, precedingConversation, evidence, scores, ...row }) => ({ ...row, scores })) })) }
  await writeFile(args.output, JSON.stringify(report, null, 2), { mode: 0o600 })
  console.log(JSON.stringify(report, null, 2))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => { console.error(String(error?.message || error)); process.exitCode = 1 })
}
