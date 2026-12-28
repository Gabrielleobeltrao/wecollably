import assert from "node:assert/strict"
import test from "node:test"
import { createManagerPlan, normalizeManagerRouterOutput } from "../src/services/aiTeamManager.js"

type ModelCall = {
  value: Record<string, unknown>
  model: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  creditsCharged: number
  estimatedCostUsd: number
  providerRetryAttempts: number
  credits: null
}

function modelCall(value: Record<string, unknown>): ModelCall {
  return {
    value,
    model: "conversation-fixture",
    inputTokens: 100,
    outputTokens: 30,
    totalTokens: 130,
    creditsCharged: 0,
    estimatedCostUsd: 0,
    providerRetryAttempts: 0,
    credits: null,
  }
}

function plannerResult(input: {
  turnIntent: "conversation" | "query" | "execute" | "pending_reply"
  action: string
  response: string
  actionArgs?: Record<string, unknown>
  workflowTaskDecision?: "continue_current" | "start_new" | "resume_paused" | "none"
}) {
  return {
    turnIntent: input.turnIntent,
    scopeDecision: "not_applicable",
    scopeHelpTargetType: "none",
    scopeHelpTargetCollabId: "",
    scopeHelpTargetPath: "",
    action: input.action,
    response: input.response,
    responseLanguage: "pt",
    routeConfidence: "high",
    actionArgsJson: JSON.stringify(input.actionArgs || {}),
    hubTaskMemoryJson: "{}",
    creatorMemoryUpdatesJson: "[]",
    workflowTaskDecision: input.workflowTaskDecision || "none",
    workflowResumeTaskId: "",
  }
}

function usage(value: Record<string, unknown>) {
  return modelCall(value)
}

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
  const plan = normalizeManagerRouterOutput({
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

test("Responses Hub flag routes through the native Registry function-call path", async () => {
  const priorFlag = process.env.WECOLLABLY_RESPONSES_HUB_ENABLED
  const priorApiKey = process.env.OPENAI_API_KEY
  process.env.WECOLLABLY_RESPONSES_HUB_ENABLED = "true"
  process.env.OPENAI_API_KEY = "test-key"
  const requests: any[] = []
  const routedCalls: any[] = []
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body || "{}"))
    requests.push(body)
    if (requests.length === 1) return new Response(JSON.stringify({ output: [
      { type: "tool_search_call", execution: "server", call_id: null, status: "completed", arguments: { paths: ["brands"] } },
      { type: "tool_search_output", execution: "server", call_id: null, status: "completed", tools: [{ type: "function", name: "hub_route_find_brands" }] },
      { type: "function_call", name: "hub_route_find_brands", call_id: "route-1", arguments: JSON.stringify({
        turnIntent: "query", workflowTaskDecision: "start_new", workflowResumeTaskId: "", scopeDecision: "not_applicable",
        scopeHelpTargetType: "none", scopeHelpTargetCollabId: "", scopeHelpTargetPath: "", hubTaskMemoryJson: "{}",
        creatorMemoryUpdatesJson: "[]", searchTerms: ["skincare"], brandCategories: ["skincare"], brandResultLimit: 0,
      }) },
    ], usage: { input_tokens: 80, output_tokens: 25 } }), { status: 200 })
    assert.match(JSON.stringify(body.input), /actual visible brands: Aster and North/)
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "I found Aster and North." }] }], usage: { input_tokens: 40, output_tokens: 12 } }), { status: 200 })
  }
  try {
    const result = await createManagerPlan(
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
    assert.ok(deferredRouteTools.some((tool: any) => tool.name === "hub_route_find_brands" && tool.defer_loading === true))
    const inboxTool = deferredRouteTools.find((tool: any) => tool.name === "hub_route_inbox_request")
    assert.ok(inboxTool)
    assert.equal(inboxTool.parameters.properties.inboxOperation.enum.includes("delete_permanently"), false)
    assert.equal(requests[0].reasoning.effort, "low")
  } finally {
    if (priorFlag === undefined) delete process.env.WECOLLABLY_RESPONSES_HUB_ENABLED
    else process.env.WECOLLABLY_RESPONSES_HUB_ENABLED = priorFlag
    if (priorApiKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = priorApiKey
  }
})

test("a post-handler model failure returns the persisted handler receipt and all observed tokens", async () => {
  const priorFlag = process.env.WECOLLABLY_RESPONSES_HUB_ENABLED
  const priorApiKey = process.env.OPENAI_API_KEY
  process.env.WECOLLABLY_RESPONSES_HUB_ENABLED = "true"
  process.env.OPENAI_API_KEY = "test-key"
  let requests = 0
  let routed = 0
  const fetchImpl: typeof fetch = async () => {
    requests += 1
    if (requests === 1) return new Response(JSON.stringify({ output: [
      { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "hub_route_recommend_brands" }] },
      { type: "function_call", name: "hub_route_recommend_brands", call_id: "recommend-1", arguments: JSON.stringify({
        turnIntent: "query", workflowTaskDecision: "start_new", workflowResumeTaskId: "", scopeDecision: "not_applicable",
        scopeHelpTargetType: "none", scopeHelpTargetCollabId: "", scopeHelpTargetPath: "", hubTaskMemoryJson: "{}",
        creatorMemoryUpdatesJson: "[]", brandCategories: [], excludePreviouslyContacted: true, brandResultLimit: 5,
      }) },
    ], usage: { input_tokens: 31, output_tokens: 8 } }), { status: 200 })
    throw new Error("simulated model outage after handler execution")
  }
  try {
    const result = await createManagerPlan(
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
    if (priorFlag === undefined) delete process.env.WECOLLABLY_RESPONSES_HUB_ENABLED
    else process.env.WECOLLABLY_RESPONSES_HUB_ENABLED = priorFlag
    if (priorApiKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = priorApiKey
  }
})

test("no-tool conversation turn finalizes with its full model usage", async () => {
  const priorFlag = process.env.WECOLLABLY_RESPONSES_HUB_ENABLED
  const priorApiKey = process.env.OPENAI_API_KEY
  process.env.WECOLLABLY_RESPONSES_HUB_ENABLED = "true"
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
    const result = await createManagerPlan(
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
    if (priorFlag === undefined) delete process.env.WECOLLABLY_RESPONSES_HUB_ENABLED
    else process.env.WECOLLABLY_RESPONSES_HUB_ENABLED = priorFlag
    if (priorApiKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = priorApiKey
  }
})

test("Hub planner classifies natural multi-turn utterances and recovers a query misrouted as sending", async () => {
  const modelPrompts: Array<{ schemaName: string; value: any }> = []
  const conversation: any = {
    collabId: null,
    messages: [
      { role: "user", content: "Quero preparar uma proposta para duas marcas de skincare." },
      { role: "assistant", content: "Encontrei dois contatos. Quer que eu envie a proposta para os dois?" },
    ],
    activeWorkflow: {
      taskId: "outreach-task-1",
      status: "awaiting_confirmation",
      domain: "brand_outreach",
      action: "send_brand_email",
      objective: "Enviar o rascunho para dois contatos de marcas de skincare.",
      interactionKind: "brand_send_final_confirmation",
      pendingActionId: "pending-send-1",
      operationalState: { stage: "confirmation", brandIds: ["brand-a", "brand-b"], writingMode: "template" },
    },
    pendingActions: [{
      actionId: "pending-send-1",
      type: "brand_email_batch_send",
      status: "pending",
      expiresAt: new Date(Date.now() + 60_000),
    }],
  }

  const userTurn = "Antes disso, você acha que marcas de skincare costumam trabalhar com creators pequenos?"
  const result = await createManagerPlan(
    { _id: "000000000000000000000001", role: "Creator" },
    userTurn,
    conversation,
    settings,
    false,
    false,
    false,
    [{
      id: "creator-partnerships", title: "Creator partnerships", kind: "guide", topic: "brand outreach",
      summary: "Paid and product partnerships vary by brand.", body: "A brand's past behavior does not guarantee an offer.",
      steps: [], version: 1, updatedAt: new Date(),
    } as any],
    "",
    {
      creatorMemory: [{ key: "niche", category: "profile", value: "skincare", confidence: 0.95 }],
      callModel: async (_user: any, prompt: string, schemaName: string) => {
        const parsed = JSON.parse(prompt)
        modelPrompts.push({ schemaName, value: parsed })
        if (schemaName === "hub_conversational_query_recovery") {
          return usage({ response: "Sim. Muitas marcas de skincare trabalham com creators menores, especialmente quando o conteúdo e o público combinam; isso varia por marca e não garante uma parceria paga." })
        }
        // Deliberately model the observed classifier failure: a natural-language
        // question during a pending send is labeled query but gets a send route.
        assert.equal(parsed.currentRequest, userTurn)
        assert.equal(parsed.recentConversation.length, 2)
        assert.equal(parsed.activeWorkflow.taskId, "outreach-task-1")
        return usage(plannerResult({
          turnIntent: "query",
          action: "send_brand_email",
          response: "Vou enviar para as duas marcas.",
          workflowTaskDecision: "continue_current",
        }))
      },
    },
  )

  assert.equal(modelPrompts.length, 2, "the planner and conversational recovery both see the real turn")
  assert.equal(modelPrompts[0].schemaName, "manager_request_plan_compact")
  assert.equal(modelPrompts[1].schemaName, "hub_conversational_query_recovery")
  assert.equal(result.value.turnIntent, "query")
  assert.equal(result.value.action, "answer")
  assert.equal(result.value.workflowTaskDecision, "start_new")
  assert.match(result.value.response, /creators menores/)
  assert.doesNotMatch(result.value.response, /enviar|enviei|vou fazer/i)
  assert.equal(result.value.conversationRecoveryRequired, false)
  assert.equal(result.totalTokens, 260)
})

test("Hub planner routes a natural inbox-filter question as a read, without consuming another task", async () => {
  const currentRequest = "Você consegue filtrar minha inbox para mostrar só mensagens recebidas e não lidas desta semana?"
  let plannerPrompt: any = null
  const result = await createManagerPlan(
    { _id: "000000000000000000000002", role: "Creator" },
    currentRequest,
    {
      collabId: null,
      messages: [
        { role: "user", content: "Atualiza minha bio para destacar conteúdo de beleza." },
        { role: "assistant", content: "Qual é o texto exato que você quer colocar na bio?" },
      ],
      activeWorkflow: {
        taskId: "bio-task-1", status: "awaiting_input", domain: "account", action: "account_request",
        objective: "Atualizar a bio do perfil.", interactionKind: "account_request_clarification",
        pendingActionId: "", operationalState: { stage: "details" },
      },
      pendingActions: [],
    },
    settings,
    false,
    false,
    false,
    [],
    "",
    {
      creatorMemory: [],
      callModel: async (_user: any, prompt: string, schemaName: string) => {
        assert.equal(schemaName, "manager_request_plan_compact")
        plannerPrompt = JSON.parse(prompt)
        return usage(plannerResult({
          turnIntent: "query",
          action: "inbox_request",
          response: "Vou filtrar a inbox.",
          actionArgs: { inboxOperation: "filter", inboxDirection: "received", inboxUnreadOnly: true, inboxDateFrom: "2026-12-21" },
          workflowTaskDecision: "continue_current",
        }))
      },
    },
  )

  assert.equal(plannerPrompt.currentRequest, currentRequest)
  assert.match(plannerPrompt.activeWorkflow.objective, /bio/)
  assert.equal(result.value.turnIntent, "query")
  assert.equal(result.value.action, "inbox_request")
  assert.equal(result.value.inboxOperation, "filter")
  assert.equal(result.value.workflowTaskDecision, "start_new")
})

test("Hub planner keeps a direct answer to a live recipient question in the existing task", async () => {
  const currentRequest = "Para os dois contatos que você mostrou, e pode usar o template inicial que já escolhemos."
  const result = await createManagerPlan(
    { _id: "000000000000000000000003", role: "Creator" },
    currentRequest,
    {
      collabId: null,
      messages: [
        {
          role: "assistant",
          content: "Qual contato devo usar: o de parcerias ou o de imprensa?",
          createdAt: new Date(),
          metadata: {
            kind: "text_choice", purpose: "brand_send_recipient_policy", workflowTaskId: "outreach-task-2",
            pendingActionId: "pending-send-2", choiceOptions: [{ label: "Parcerias", value: "partnerships" }, { label: "Imprensa", value: "press" }],
          },
        },
        { role: "user", content: currentRequest },
      ],
      activeWorkflow: {
        taskId: "outreach-task-2", status: "awaiting_input", domain: "brand_outreach", action: "send_brand_email",
        objective: "Preparar um primeiro contato para a marca selecionada.", interactionKind: "brand_send_recipient_picker",
        pendingActionId: "pending-send-2", operationalState: { stage: "recipient_selection", templateId: "template-1", writingMode: "template" },
      },
      pendingActions: [{ actionId: "pending-send-2", type: "brand_email_batch_send", status: "pending", expiresAt: new Date(Date.now() + 60_000) }],
    },
    settings,
    true,
    true,
    false,
    [],
    "",
    {
      creatorMemory: [],
      callModel: async (_user: any, prompt: string, schemaName: string) => {
        assert.equal(schemaName, "manager_request_plan_compact")
        const parsed = JSON.parse(prompt)
        assert.equal(parsed.pendingInteraction.kind, "brand_send_clarification")
        return usage(plannerResult({
          turnIntent: "pending_reply",
          action: "send_brand_email",
          response: "Vou preparar a prévia para os dois contatos com o template inicial.",
          actionArgs: { brandNames: ["Aster"], templateName: "Initial" },
          workflowTaskDecision: "continue_current",
        }))
      },
    },
  )

  assert.equal(result.value.turnIntent, "pending_reply")
  assert.equal(result.value.action, "send_brand_email")
  assert.equal(result.value.workflowTaskDecision, "continue_current")
  assert.equal(result.value.workflowResumeTaskId, "")
})
