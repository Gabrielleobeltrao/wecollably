import assert from "node:assert/strict"
import { test } from "node:test"
import mongoose from "mongoose"
import { safeUserMessage, sendCreatorManagerMessage } from "../src/controllers/aiTeam.controller.js"
import { persistPendingBrandSendOutcome } from "../src/services/aiTeamManager.js"
import { AiCreatorMemory } from "../src/models/aiCreatorMemory.js"
import { AiTeamConversation } from "../src/models/aiTeamConversation.js"
import { AiTeamExecution } from "../src/models/aiTeamExecution.js"
import { AiTeamPlatformControl } from "../src/models/aiTeamPlatformControl.js"
import { AiTeamSettings } from "../src/models/aiTeamSettings.js"
import { Message } from "../src/models/message.js"
import { TalentRelationship } from "../src/models/talentRelationship.js"
import { User } from "../src/models/user.js"
import { AiCreditEvent } from "../src/models/aiCreditEvent.js"

const userId = "507f1f77bcf86cd799439211"
const chatId = "507f1f77bcf86cd799439212"

test("safe chat failures use neutral Portuguese copy instead of email-specific English", () => {
  const providerMessage = safeUserMessage({ code: "ai_provider_error" }, "cria uma bio para mim")
  const genericMessage = safeUserMessage({ code: "ai_execution_failed" }, "quero criar um texto para colocar na minha bio")
  assert.equal(providerMessage, "O serviço de IA não conseguiu processar essa solicitação. Tente novamente em instantes.")
  assert.equal(genericMessage, "Não consegui concluir essa solicitação agora. Tente novamente em instantes.")
  assert.doesNotMatch(providerMessage, /email|e-mail/i)
  assert.doesNotMatch(genericMessage, /email|e-mail/i)
})

test("output-limit messaging does not assume that no earlier capability effects occurred", () => {
  const message = safeUserMessage({ code: "ai_output_limit_reached" }, "Create a plan")
  assert.match(message, /reached its output limit before finishing/i)
  assert.match(message, /completed actions remain recorded/i)
  assert.doesNotMatch(message, /no email was sent|no account changes were made/i)
})

test("a saved delivery receipt survives failure to finalize its pending action", async () => {
  const originalFindOne = AiTeamConversation.findOne
  const originalConsoleError = console.error
  try {
    ;(AiTeamConversation as any).findOne = () => Promise.reject(Object.assign(new Error("database details must not be logged"), { code: "db_unavailable" }))
    console.error = () => undefined
    await assert.doesNotReject(persistPendingBrandSendOutcome({
      userId, conversationId: chatId, actionId: "pending-action", actionType: "brand_email_send",
      executionId: "test-execution", delivered: true,
    }))
  } finally {
    ;(AiTeamConversation as any).findOne = originalFindOne
    console.error = originalConsoleError
  }
})

test("controller → Responses Hub → account handler persists one real handler receipt", async () => {
  const originals = {
    platform: AiTeamPlatformControl.findOneAndUpdate,
    settings: AiTeamSettings.findOneAndUpdate,
    userFind: User.findById,
    userUpdate: User.findOneAndUpdate,
    userFindOne: User.findOne,
    userUpdateOne: User.updateOne,
    creditCreate: AiCreditEvent.create,
    creditFindById: AiCreditEvent.findById,
    creditUpdateOne: AiCreditEvent.updateOne,
    memoryFind: AiCreatorMemory.find,
    chatFind: AiTeamConversation.findOne,
    executionFind: AiTeamExecution.findOne,
    executionCreate: AiTeamExecution.create,
    relationshipAggregate: TalentRelationship.aggregate,
    messageAggregate: Message.aggregate,
    messageCount: Message.countDocuments,
    fetch: globalThis.fetch,
    key: process.env.OPENAI_API_KEY,
  }
  process.env.OPENAI_API_KEY = "test-key"
  const user: any = { _id: new mongoose.Types.ObjectId(userId), role: "Creator", plan: "max", aiCreditsUsage: {} }
  let conversationSaves = 0
  let executionSaves = 0
  const conversation: any = {
    _id: new mongoose.Types.ObjectId(chatId), userId: user._id, collabId: null, title: "Plan question",
    messages: [], pendingActions: [], workflowTasks: [], activeWorkflow: null,
    async save() { conversationSaves += 1 },
  }
  const executionRows: any[] = []
  const userProjections: any[] = []
  let persistedExecution: any = null
  const originalFetch = originals.fetch
  let apiCalls = 0
  let hubCalls = 0
  let failProvider = false
  const longAnswer = `# Weekly creator plan\n\n${"Plan the content around a clear idea, a helpful hook, and one practical takeaway. ".repeat(110)}\n\nClosing: choose the first post to draft.`
  assert.ok(longAnswer.length > 6000)
  const creditEvents = new Map<string, any>()

  try {
    ;(AiTeamPlatformControl as any).findOneAndUpdate = () => ({ lean: async () => ({ managerChatEnabled: true }) })
    ;(AiTeamSettings as any).findOneAndUpdate = () => ({ lean: async () => ({
      maxInboxDataEligibleSince: new Date(Date.now() - 60_000), brandSearchEnabled: true,
      brandPitchDraftEnabled: true, brandChatSendEnabled: false,
    }) })
    ;(User as any).findById = () => ({ select(projection: any) { userProjections.push(projection); return this }, lean: async () => user })
    ;(User as any).findOneAndUpdate = () => ({ select() { return this }, lean: async () => ({ ...user, aiCreditsUsage: { monthKey: "test", used: 1, charged: 0 } }) })
    ;(User as any).findOne = () => ({ select() { return this }, lean: async () => user })
    ;(User as any).updateOne = async () => ({ modifiedCount: 1 })
    ;(AiCreditEvent as any).create = async (doc: any) => {
      const event = { ...doc, _id: new mongoose.Types.ObjectId(), status: doc.status || "pending" }
      creditEvents.set(String(event._id), event)
      return event
    }
    ;(AiCreditEvent as any).findById = (id: any) => ({ lean: async () => creditEvents.get(String(id)) || null })
    ;(AiCreditEvent as any).updateOne = async (filter: any, update: any) => {
      const event = creditEvents.get(String(filter._id))
      if (event && update?.$set) Object.assign(event, update.$set)
      return { modifiedCount: event ? 1 : 0 }
    }
    ;(TalentRelationship as any).aggregate = async () => []
    ;(Message as any).aggregate = async () => []
    ;(Message as any).countDocuments = async () => 0
    ;(AiCreatorMemory as any).find = () => ({ sort() { return this }, limit() { return this }, select() { return this }, lean: async () => [] })
    ;(AiTeamConversation as any).findOne = (filter: any) => {
      assert.equal(String(filter.userId), userId)
      return {
        lean: async () => conversation,
        then: (resolve: any, reject: any) => Promise.resolve(conversation).then(resolve, reject),
      }
    }
    ;(AiTeamExecution as any).findOne = (filter: any) => ({
      lean: async () => filter.clientRequestId && persistedExecution ? persistedExecution : null,
    })
    ;(AiTeamExecution as any).create = async (input: any) => {
      const row: any = {
        ...input, userId: "test-user", steps: [],
        async save() { executionSaves += 1; executionRows.push(this) },
      }
      persistedExecution = row
      return row
    }

    globalThis.fetch = (async (url: any, init?: any) => {
      if (!String(url).startsWith("https://api.openai.com/v1/responses")) return originalFetch(url, init)
      apiCalls += 1
      if (failProvider) return new Response(JSON.stringify({ error: { type: "invalid_request_error", code: "simulated_rejection", param: "input", message: "Synthetic provider rejection for test@example.test" } }), { status: 400 })
      const body = JSON.parse(String(init?.body || "{}"))
      if (Array.isArray(body.input) && hubCalls === 0) {
        hubCalls += 1
        const route = body.tools.flatMap((item: any) => item.type === "namespace" ? item.tools : [item])
          .find((item: any) => item.name === "hub_capability_account_request")
        assert.ok(route, "account Registry route is available to the Hub")
        const args: Record<string, any> = {}
        const defaultValue = (schema: any): any => {
          if (schema.anyOf) {
            const nullable = schema.anyOf.find((part: any) => part.type === "null")
            return nullable ? null : defaultValue(schema.anyOf[0])
          }
          if (schema.enum) return schema.enum.includes(null) ? null : schema.enum[0]
          const types = Array.isArray(schema.type) ? schema.type : [schema.type]
          if (types.includes("null")) return null
          if (types.includes("object")) return Object.fromEntries((schema.required || []).map((key: string) => [key, defaultValue(schema.properties[key])]))
          if (types.includes("array")) return []
          if (types.includes("boolean")) return false
          if (types.includes("integer") || types.includes("number")) return 0
          return ""
        }
        for (const [key, schema] of Object.entries(route.parameters.properties)) args[key] = defaultValue(schema)
        Object.assign(args, {
          turnIntent: "query", workflowTaskDecision: "start_new", scopeDecision: "not_applicable",
          responseLanguage: "en", accountOperation: "read_plan", accountFields: ["plan"],
        })
        return new Response(JSON.stringify({ output: [
          { type: "tool_search_output", execution: "server", status: "completed", tools: [{ type: "function", name: "hub_capability_account_request" }] },
          { type: "function_call", name: "hub_capability_account_request", call_id: "account-plan-1", arguments: JSON.stringify(args) },
        ], usage: { input_tokens: 70, output_tokens: 24 } }), { status: 200 })
      }
      if (Array.isArray(body.input)) {
        hubCalls += 1
        const receipt = body.input.find((item: any) => item.type === "function_call_output")
        assert.ok(receipt, "the real handler receipt is returned to the model")
        assert.match(receipt.output, /Max/i)
        return new Response(JSON.stringify({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: longAnswer }] }], usage: { input_tokens: 30, output_tokens: 800 } }), { status: 200 })
      }
      return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ verdict: "keep", response: "Your account is on Max.", deliverables: [] }) }] }], usage: { input_tokens: 20, output_tokens: 5 } }), { status: 200 })
    }) as typeof fetch

    const req: any = { params: { id: chatId }, body: { content: "What plan am I on?", requestId: "hub-controller-request-0001" }, user: { _id: userId, role: "Creator", plan: "max" } }
    let statusCode = 200
    let responseBody: any
    const res: any = {
      status(code: number) { statusCode = code; return this },
      json(value: any) { responseBody = value; return this },
    }
    await sendCreatorManagerMessage(req, res)

    assert.equal(statusCode, 200)
    assert.equal(responseBody.message.content, longAnswer)
    assert.equal(responseBody.message.metadata.kind, "account_plan_answer")
    assert.equal(responseBody.execution.routedAction, "account_request")
    assert.equal(responseBody.execution.status, "succeeded")
    assert.ok(userProjections.some((projection) => projection.role === 1), "the runtime user projection includes role for Creator workspace capability checks")
    assert.equal(responseBody.execution.inputTokens, 100)
    assert.equal(responseBody.execution.outputTokens, 824)
    assert.equal(responseBody.execution.model, "gpt-6-luna", "the execution identifies the model used by the Hub")
    assert.equal(responseBody.execution.traceId, responseBody.execution.id)
    assert.equal(persistedExecution.traceId, String(persistedExecution._id))
    assert.equal(persistedExecution.requestSummary, "Authenticated Hub conversation request.")
    assert.ok(persistedExecution.traceEvents.some((event: any) => event.component === "context_engine" && event.stage === "build_context" && event.status === "succeeded"))
    assert.ok(persistedExecution.traceEvents.some((event: any) => event.component === "responses_api" && event.stage === "model_request" && event.status === "started"))
    assert.ok(responseBody.execution.steps.some((step: any) => step.agentId === "general-manager" && step.agentName === "Responses Hub" && step.model === "gpt-6-luna"), "each actual Hub model call is represented by its real execution step")
    assert.ok(persistedExecution.steps.some((step: any) => step.agentId === "general-manager" && step.model === "gpt-6-luna"), "Hub model steps are persisted with the execution")
    assert.equal(persistedExecution.modelCalls.reduce((sum: number, call: any) => sum + Number(call.inputTokens || 0), 0), responseBody.execution.inputTokens)
    assert.equal(persistedExecution.modelCalls.reduce((sum: number, call: any) => sum + Number(call.outputTokens || 0), 0), responseBody.execution.outputTokens)
    assert.ok(persistedExecution.modelCalls.every((call: any) => Number.isFinite(call.estimatedCostUsd)))
    assert.equal(persistedExecution.modelCalls.reduce((sum: number, call: any) => sum + Number(call.estimatedCostUsd || 0), 0), responseBody.execution.estimatedCostUsd)
    assert.equal(conversation.messages.length, 2)
    assert.equal(conversation.activeWorkflow.status, "completed")
    assert.ok(conversationSaves >= 2, "user message and final workflow receipt are persisted")
    assert.ok(executionSaves >= 2, "handler and final Hub token usage are persisted")
    assert.equal(hubCalls, 2, "Hub routed, read the handler result, and finalized the conversation")
    assert.equal(apiCalls, 2, "the Hub finalized after reading the handler receipt without a second conversational review")
    const callsBeforeReplay = apiCalls
    let replayBody: any
    await sendCreatorManagerMessage(req, { status() { return this }, json(value: any) { replayBody = value; return this } } as any)
    assert.equal(replayBody.message.content, responseBody.message.content)
    assert.equal(apiCalls, callsBeforeReplay, "request replay returns the persisted receipt without rerunning the handler/model")
    assert.equal(conversation.messages.length, 2)

    failProvider = true
    conversation.messages = []
    conversation.activeWorkflow = null
    conversation.workflowTasks = []
    conversation.pendingActions = []
    persistedExecution = null
    const failedReq: any = { params: { id: chatId }, body: { content: "Check my account plan", requestId: "hub-controller-provider-failure-0002" }, user: { _id: userId, role: "Creator", plan: "max" } }
    let failedBody: any
    await sendCreatorManagerMessage(failedReq, { status() { return this }, json(value: any) { failedBody = value; return this } } as any)
    assert.equal(failedBody.execution.status, "failed")
    assert.equal(failedBody.message.execution.modelCalls[0].status, "failed")
    assert.ok(failedBody.execution.steps.some((step: any) => step.agentId === "general-manager" && step.status === "failed"), "the failed real model call is persisted as an execution step")
    assert.ok(persistedExecution.steps.some((step: any) => step.agentId === "general-manager" && step.status === "failed"))
    assert.doesNotMatch(JSON.stringify(persistedExecution.failureDetails), /test@example\.test/)
    assert.match(persistedExecution.modelCalls[0].providerError.message, /\[email redacted\]/)
    assert.ok(persistedExecution.traceEvents.some((event: any) => event.component === "responses_api" && event.status === "failed" && event.error?.httpStatus === 400))

    // Missing credentials fail before the Responses API is called, but still
    // leave a correlated preflight event and a persisted execution failure.
    failProvider = false
    delete process.env.OPENAI_API_KEY
    conversation.messages = []
    conversation.activeWorkflow = null
    conversation.workflowTasks = []
    conversation.pendingActions = []
    persistedExecution = null
    const callsBeforePreflight = apiCalls
    const unconfiguredReq: any = { params: { id: chatId }, body: { content: "Check my account plan", requestId: "hub-controller-preflight-failure-0003" }, user: { _id: userId, role: "Creator", plan: "max" } }
    let unconfiguredBody: any
    await sendCreatorManagerMessage(unconfiguredReq, { status() { return this }, json(value: any) { unconfiguredBody = value; return this } } as any)
    assert.equal(unconfiguredBody.execution.status, "failed")
    assert.equal(unconfiguredBody.execution.errorCode, "ai_not_configured")
    assert.equal(apiCalls, callsBeforePreflight, "no provider request is made when preflight has no API key")
    assert.ok(persistedExecution.traceEvents.some((event: any) => event.component === "responses_hub" && event.stage === "provider_preflight" && event.status === "failed" && event.error?.code === "ai_not_configured"))
    assert.equal(unconfiguredBody.execution.traceId, String(persistedExecution._id))
  } finally {
    ;(AiTeamPlatformControl as any).findOneAndUpdate = originals.platform
    ;(AiTeamSettings as any).findOneAndUpdate = originals.settings
    ;(User as any).findById = originals.userFind
    ;(User as any).findOneAndUpdate = originals.userUpdate
    ;(User as any).findOne = originals.userFindOne
    ;(User as any).updateOne = originals.userUpdateOne
    ;(AiCreditEvent as any).create = originals.creditCreate
    ;(AiCreditEvent as any).findById = originals.creditFindById
    ;(AiCreditEvent as any).updateOne = originals.creditUpdateOne
    ;(AiCreatorMemory as any).find = originals.memoryFind
    ;(AiTeamConversation as any).findOne = originals.chatFind
    ;(AiTeamExecution as any).findOne = originals.executionFind
    ;(AiTeamExecution as any).create = originals.executionCreate
    ;(TalentRelationship as any).aggregate = originals.relationshipAggregate
    ;(Message as any).aggregate = originals.messageAggregate
    ;(Message as any).countDocuments = originals.messageCount
    globalThis.fetch = originals.fetch
    if (originals.key === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = originals.key
  }
})
