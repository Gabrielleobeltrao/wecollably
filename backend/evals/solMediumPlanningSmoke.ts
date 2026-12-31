import "dotenv/config"
import mongoose from "mongoose"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { estimateAiModelCostUsd } from "../src/services/aiModelCosts.js"

const ceilingUsd = 0.10
const mongoUriFile = process.env.WECOLLAB_MONGO_URI_FILE
if (!mongoUriFile) throw new Error("WECOLLAB_MONGO_URI_FILE is required; it must point to a protected file containing the Mongo URI")
if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is required")
const configuredMongoUri = (await readFile(mongoUriFile, "utf8")).trim()
if (!configuredMongoUri) throw new Error("Mongo URI file is empty")
const databaseName = `wc_plan_${Date.now().toString(36)}`
const mongoUrl = new URL(configuredMongoUri)
mongoUrl.pathname = `/${databaseName}`
process.env.MONGO_URI = mongoUrl.toString()

const [controller, userModel, conversationModel, settingsModel, executionModel, creditModel, catalog, creditService, reportModule] = await Promise.all([
  import("../src/controllers/aiTeam.controller.js"),
  import("../src/models/user.js"),
  import("../src/models/aiTeamConversation.js"),
  import("../src/models/aiTeamSettings.js"),
  import("../src/models/aiTeamExecution.js"),
  import("../src/models/aiCreditEvent.js"),
  import("../src/services/aiTeamCatalog.js"),
  import("../src/services/aiCredits.js"),
  import("./smokeReport.js"),
])

const { sendCreatorManagerMessage } = controller
const { User } = userModel
const { AiTeamConversation } = conversationModel
const { AiTeamSettings } = settingsModel
const { AiTeamExecution } = executionModel
const { AiCreditEvent } = creditModel
const { getResponsesHubModelConfig } = catalog
const { getAiCreditsStatus } = creditService
const { persistSmokeReport } = reportModule

const expectedConfig = { model: "gpt-6.1-sol", reasoningEffort: "medium" }
const profileFacts = { niche: "sustainable desk organization for remote creatives", contentStyle: "calm instructional videos with light humor" }
const prompts = [
  "Me ajude a criar um planejamento de posts para a próxima semana.",
  "Consulte meu nicho e estilo de conteúdo cadastrados na WeCollably e crie um planejamento personalizado de posts para a próxima semana.",
]
const apiCalls: Array<Record<string, any>> = []
let projectedCostHeldUsd = 0
let actualCostUsd = 0
let reportStatus: "passed" | "failed" = "failed"
let reportError: unknown = null
const reportAssertions: Record<string, unknown> = { costCeilingUsd: ceilingUsd }
const turnResults: Array<Record<string, any>> = []
let userId: mongoose.Types.ObjectId | null = null
let conversationId: mongoose.Types.ObjectId | null = null
let connected = false
const nativeFetch = globalThis.fetch.bind(globalThis)

// Guard every Responses request before network I/O. The projection counts at
// most two input characters per token and reserves the full output limit.
globalThis.fetch = (async (request: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof request === "string" || request instanceof URL ? String(request) : request.url
  if (!url.includes("api.openai.com/v1/responses")) return nativeFetch(request, init)
  const rawBody = typeof init?.body === "string" ? init.body : "{}"
  const body = JSON.parse(rawBody)
  const model = String(body.model || "")
  const requestOutputTokens = Math.max(0, Number(body.max_output_tokens) || 0)
  const estimatedInputTokens = Math.ceil(Buffer.byteLength(JSON.stringify({ instructions: body.instructions, input: body.input, tools: body.tools }), "utf8") / 2)
  const projectedUsd = estimateAiModelCostUsd(model, estimatedInputTokens, requestOutputTokens)
  if (projectedUsd == null) throw new Error("smoke_cost_guard_unknown_model")
  if (actualCostUsd + projectedCostHeldUsd + projectedUsd > ceilingUsd) throw new Error("smoke_cost_ceiling_reached")
  const call: Record<string, any> = {
    callIndex: apiCalls.length + 1, model, reasoningEffort: body.reasoning?.effort || null,
    estimatedInputTokens, requestOutputTokens, projectedCostUsd: projectedUsd, status: "started",
  }
  apiCalls.push(call)
  projectedCostHeldUsd += projectedUsd
  const startedAt = Date.now()
  try {
    const response = await nativeFetch(request, init)
    call.httpStatus = response.status
    call.durationMs = Date.now() - startedAt
    let payload: any = null
    try { payload = await response.clone().json() } catch { /* keep only status when body is not JSON */ }
    const usage = payload?.usage || {}
    const inputTokens = Number(usage.input_tokens) || 0
    const outputTokens = Number(usage.output_tokens) || 0
    const cachedInputTokens = Number(usage.input_tokens_details?.cached_tokens) || 0
    const cacheWriteTokens = Number(usage.input_tokens_details?.cache_write_tokens ?? usage.cache_write_tokens) || 0
    const cost = inputTokens || outputTokens
      ? estimateAiModelCostUsd(model, inputTokens, outputTokens, { cachedInputTokens, cacheWriteTokens })
      : null
    if (cost != null) {
      actualCostUsd += cost
      projectedCostHeldUsd = Math.max(0, projectedCostHeldUsd - projectedUsd)
    }
    Object.assign(call, {
      status: response.ok ? "succeeded" : "failed", inputTokens, cachedInputTokens, outputTokens,
      cacheWriteTokens, actualCostUsd: cost, providerRequestId: response.headers.get("x-request-id"),
      errorCode: typeof payload?.error?.code === "string" ? payload.error.code.slice(0, 100) : null,
    })
    return response
  } catch (error) {
    call.status = "failed"
    call.durationMs = Date.now() - startedAt
    call.errorCode = error instanceof Error ? error.message.slice(0, 100) : "provider_request_failed"
    throw error
  }
}) as typeof fetch

try {
  await mongoose.connect(process.env.MONGO_URI)
  connected = true
  userId = new mongoose.Types.ObjectId()
  conversationId = new mongoose.Types.ObjectId()
  const username = `solsmoke${userId.toString().slice(-10)}`
  const user = await User.create({
    _id: userId, email: `${username}@example.invalid`, role: "Creator", plan: "max", username,
    planGrantedAt: new Date(), creatorProfile: profileFacts,
  })
  const settings = await AiTeamSettings.findOneAndUpdate({ userId }, { $set: {
    hubModelOverride: expectedConfig.model,
    hubReasoningEffortOverride: expectedConfig.reasoningEffort,
    hubModelOverrideExpiresAt: new Date(Date.now() + 60 * 60_000),
    brandSearchEnabled: false, brandPitchDraftEnabled: false, brandChatSendEnabled: false,
    inboxReadEnabled: false, inboxReplyEnabled: false, inboxComposeEnabled: false,
    inboxCategoryWriteEnabled: false, inboxArchiveEnabled: false, inboxTrashEnabled: false,
    inboxPermanentDeleteEnabled: false,
  } }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean()
  const creditsBefore = getAiCreditsStatus(user)
  if (creditsBefore.remaining < 10 || creditsBefore.suspended) throw new Error("synthetic_creator_ai_credits_insufficient")
  if (JSON.stringify(getResponsesHubModelConfig(settings)) !== JSON.stringify(expectedConfig)) throw new Error("synthetic_hub_model_override_invalid")
  await AiTeamConversation.create({ _id: conversationId, userId, collabId: null, title: "Isolated weekly planning smoke", messages: [], pendingActions: [], workflowTasks: [], unreadCount: 0 })

  for (let index = 0; index < prompts.length; index += 1) {
    const requestId = `sol-plan-smoke-${index + 1}-${userId.toString().slice(-12)}`
    let httpStatus = 200
    let payload: any
    const request: any = { params: { id: conversationId.toString() }, body: { content: prompts[index], requestId }, user: { _id: userId, role: "Creator", plan: "max" } }
    const response: any = { status(value: number) { httpStatus = value; return this }, json(value: any) { payload = value; return this } }
    await sendCreatorManagerMessage(request, response)
    if (httpStatus !== 200) throw Object.assign(new Error("isolated_hub_turn_failed"), { code: String(payload?.errorCode || payload?.error || `http_${httpStatus}`) })
    const execution = await AiTeamExecution.findOne({ userId, conversationId, clientRequestId: requestId }).lean() as any
    const storedConversation = await AiTeamConversation.findOne({ _id: conversationId, userId }).lean() as any
    const assistantMessage = [...(storedConversation?.messages || [])].reverse().find((message: any) => message.role === "assistant" && String(message.executionId || "") === String(execution?._id || ""))
    const responseText = String(assistantMessage?.content || payload?.message?.content || "")
    const capabilityEvents = Array.isArray(execution?.capabilityEvents) ? execution.capabilityEvents : []
    const toolSteps = (execution?.steps || []).filter((step: any) => step.kind === "tool" && step.status === "succeeded")
    const hasActiveTask = ["active", "awaiting_input", "awaiting_confirmation"].includes(String(storedConversation?.activeWorkflow?.status || ""))
    const hasPendingAction = (storedConversation?.pendingActions || []).some((action: any) => action.status === "pending")
    const checks: Record<string, boolean> = index === 0
      ? { responsePresent: Boolean(responseText.trim()), noCapabilityCalls: capabilityEvents.length === 0, noTaskState: !hasActiveTask && !hasPendingAction }
      : {
          responsePresent: Boolean(responseText.trim()),
          profileReadReceipt: toolSteps.some((step: any) => step.toolName === "read_creator_profile"),
          groundedInNiche: responseText.toLowerCase().includes("desk organization"),
          groundedInContentStyle: responseText.toLowerCase().includes("calm instructional"),
          noTaskState: !hasActiveTask && !hasPendingAction,
        }
    const modelCalls = (execution?.modelCalls || []) as Array<Record<string, any>>
    const tokens = modelCalls.reduce((sum: number, call: any) => sum + Number(call.inputTokens || 0) + Number(call.outputTokens || 0), 0)
    checks.modelMatchesSolMedium = execution?.model === expectedConfig.model && modelCalls.every((call: any) => call.model === expectedConfig.model && call.reasoningEffort === expectedConfig.reasoningEffort)
    checks.withinOperationalBudget = tokens <= 12_000 && modelCalls.every((call: any) => !Number(call.budgetUsedTokens) || Number(call.budgetUsedTokens) <= 12_000)
    const failedChecks = Object.entries(checks).filter(([, passed]) => !passed).map(([name]) => name)
    turnResults.push({ turn: index + 1, checks, failedChecks, executionId: String(execution?._id || ""), status: execution?.status || "unknown", tokenTotal: tokens, modelCallCount: modelCalls.length, capabilityNames: capabilityEvents.map((event: any) => event.capability).filter(Boolean), toolNames: toolSteps.map((step: any) => step.toolName), responseCharacterCount: responseText.length, response: responseText })
    reportAssertions.turns = turnResults.map(({ response: _response, ...summary }) => summary)
    if (failedChecks.length) throw Object.assign(new Error(`turn_${index + 1}_assertion_failed:${failedChecks.join(",")}`), { code: `turn_${index + 1}_assertion_failed` })
  }

  reportAssertions.turns = turnResults
  reportAssertions.projectedCostUsd = Number((actualCostUsd + projectedCostHeldUsd).toFixed(8))
  if (actualCostUsd + projectedCostHeldUsd > ceilingUsd) throw new Error("smoke_cost_ceiling_reached")
  reportStatus = "passed"
} catch (error) {
  reportError = error
  throw error
} finally {
  try {
    const [executions, creditEvents] = connected && userId && conversationId ? await Promise.all([
      AiTeamExecution.find({ userId, conversationId }).sort({ createdAt: 1 }).lean(),
      AiCreditEvent.find({ userId }).sort({ createdAt: 1 }).lean(),
    ]) : [[], []]
    const modelCalls = executions.flatMap((execution: any) => execution.modelCalls || [])
    const capabilities = executions.flatMap((execution: any) => execution.capabilityEvents || [])
      .map((event: any) => ({ ...event, name: event.capability || event.name || "unknown" }))
    const pendingCreditEvents = creditEvents.filter((event: any) => ["pending", "reserved"].includes(String(event.status)))
    const settledCreditEvents = creditEvents.filter((event: any) => ["reconciled", "released"].includes(String(event.status)))
    const ledgerCostUsd = creditEvents.reduce((sum: number, event: any) => sum + Number(event.actualCostMicroUsd || 0), 0) / 1_000_000
    reportAssertions.providerCallCount = apiCalls.length
    reportAssertions.paidRequestCount = apiCalls.filter((call) => call.status === "succeeded").length
    reportAssertions.settledCreditEventCount = settledCreditEvents.length
    reportAssertions.pendingCreditEvents = pendingCreditEvents.length
    reportAssertions.apiEstimatedCostUsd = Number(actualCostUsd.toFixed(8))
    reportAssertions.ledgerEstimatedCostUsd = Number(ledgerCostUsd.toFixed(8))
    reportAssertions.costWithinCeiling = actualCostUsd + projectedCostHeldUsd <= ceilingUsd
    reportAssertions.creditReconciliationMatched = pendingCreditEvents.length === 0 && settledCreditEvents.length === apiCalls.length && Math.abs(ledgerCostUsd - actualCostUsd) <= 0.00002
    reportAssertions.modelCallTelemetryCount = modelCalls.length
    const reportPath = process.env.HUB_SMOKE_REPORT_PATH || join(process.cwd(), "evals", "reports", `sol-medium-planning-${Date.now()}.json`)
    await persistSmokeReport(reportPath, {
      status: reportStatus, model: expectedConfig.model, reasoningEffort: expectedConfig.reasoningEffort,
      error: reportError, capabilities, modelCalls, providerRequests: apiCalls, creditEvents,
      turns: turnResults, assertions: reportAssertions,
    })
    process.stdout.write(`${JSON.stringify({ status: reportStatus, turns: reportAssertions.turns || [], providerCalls: apiCalls.length, apiEstimatedCostUsd: Number(actualCostUsd.toFixed(8)), ledgerEstimatedCostUsd: Number(ledgerCostUsd.toFixed(8)), pendingCreditEvents: pendingCreditEvents.length, reportPath }, null, 2)}\n`)
  } finally {
    globalThis.fetch = nativeFetch
    if (connected) {
      await mongoose.connection.dropDatabase()
      await mongoose.disconnect()
    }
  }
}
