import "dotenv/config"
import mongoose from "mongoose"
import { join } from "node:path"

if (process.env.HUB_SMOKE_USE_ISOLATED_DATABASE !== "true") throw new Error("Set HUB_SMOKE_USE_ISOLATED_DATABASE=true to create and drop a temporary database")
if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is required")
if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required for isolated persistence smoke tests")

const databaseName = `wecollably_hub_smoke_${Date.now()}`
const mongoUrl = new URL(process.env.MONGO_URI)
mongoUrl.pathname = `/${databaseName}`
process.env.MONGO_URI = mongoUrl.toString()

const [{ sendCreatorManagerMessage }, { User }, { Brand }, { AiTeamConversation }, { AiTeamSettings }, { AiTeamExecution }, { AiCreditEvent }, { createResponsesHubTurn }, { persistSmokeReport }] = await Promise.all([
  import("../src/controllers/aiTeam.controller.js"),
  import("../src/models/user.js"),
  import("../src/models/brand.js"),
  import("../src/models/aiTeamConversation.js"),
  import("../src/models/aiTeamSettings.js"),
  import("../src/models/aiTeamExecution.js"),
  import("../src/models/aiCreditEvent.js"),
  import("../src/services/aiTeamManager.js"),
  import("./smokeReport.js"),
])

const model = (await import("../src/services/aiTeamCatalog.js")).getAiAgentModelConfig("general-manager")
if (model.model !== "gpt-6-luna" || model.reasoningEffort !== "low") throw new Error("Unexpected Hub model configuration")

await mongoose.connect(process.env.MONGO_URI)
let reportStatus: "passed" | "failed" = "failed"
let reportError: unknown = null
const reportAssertions: Record<string, unknown> = {}
let smokeUserId: mongoose.Types.ObjectId | null = null
let smokeConversationId: mongoose.Types.ObjectId | null = null
try {
const userId = new mongoose.Types.ObjectId()
const conversationId = new mongoose.Types.ObjectId()
smokeUserId = userId
smokeConversationId = conversationId
const email = `hub-smoke-${userId.toString()}@example.invalid`
const user = await User.create({ _id: userId, email, role: "Creator", plan: "max", username: `hs-${userId.toString().slice(-12)}`, planGrantedAt: new Date() })
await AiTeamSettings.findOneAndUpdate({ userId }, { $set: {
  brandSearchEnabled: true, brandPitchDraftEnabled: true, brandChatSendEnabled: false,
  inboxReadEnabled: false, inboxReplyEnabled: false, inboxComposeEnabled: false,
  inboxCategoryWriteEnabled: false, inboxArchiveEnabled: false, inboxTrashEnabled: false,
  inboxPermanentDeleteEnabled: false,
} }, { upsert: true, new: true, setDefaultsOnInsert: true })
await Brand.create({ name: "Smoke Test Ceramics Studio", description: "Synthetic brand record for an isolated Hub smoke test.", tags: ["ceramics", "home"], emailList: [] })
await AiTeamConversation.create({ _id: conversationId, userId, collabId: null, title: "Isolated Hub smoke", messages: [], pendingActions: [], workflowTasks: [], unreadCount: 0 })

let sequence = 0
async function send(content: string) {
  let status = 200
  let payload: any
  const req: any = { params: { id: String(conversationId) }, body: { content, requestId: `hub-smoke-${userId}-${++sequence}` }, user: { _id: userId, role: "Creator", plan: "max" } }
  const res: any = { status(code: number) { status = code; return this }, json(value: any) { payload = value; return this } }
  await sendCreatorManagerMessage(req, res)
  if (status !== 200) {
    reportError = { name: "SmokeHttpError", code: String(payload?.errorCode || payload?.error || `http_${status}`), status }
    throw new Error(`Hub request returned HTTP ${status}: ${String(payload?.errorCode || payload?.error || "unknown")}`)
  }
  return payload
}

  const first = await send("I make handmade pottery in Portland. What are two simple ways to describe my niche?")
  const pivot = await send("Separate question: what makes a first-contact creator pitch feel professional?")
  const resumed = await send("Back to my profile: what did I say I make?")
  if (!/pottery|ceramic/i.test(String(resumed.message?.content || ""))) throw new Error("Conversation continuity did not recover the earlier pottery context")
  if (!first.message?.content || !pivot.message?.content) throw new Error("Natural conversation turn was empty")

  const found = await send("Search the brand directory for the ceramics category and show the matching brand.")
  if (found.execution?.routedAction !== "find_brands" || found.message?.metadata?.kind !== "brand_search_results") {
    throw new Error(`Real brand directory capability did not return a persisted search receipt: ${JSON.stringify({ action: found.execution?.routedAction, kind: found.message?.metadata?.kind })}`)
  }
  const stored = await AiTeamConversation.findOne({ _id: conversationId, userId }).lean() as any
  const storedResult = [...(stored?.messages || [])].reverse().find((message: any) => message.role === "assistant" && message.metadata?.kind === "brand_search_results")
  if (!storedResult?._id) throw new Error("Structured capability result was not persisted")
  const recallUser = await User.findById(userId).lean()
  const recallSettings = await AiTeamSettings.findOne({ userId }).lean()
  const recall = await createResponsesHubTurn(
    recallUser, `Use the persisted result reference ${String(storedResult._id)} and retrieve its structured details. What brand name is in it?`,
    stored, recallSettings, false, false, false, [], "", { skipResponsesUsageCharge: true },
  )
  if (!recall.responsesHubResults?.some((row: any) => row.name === "hub_retrieve_persisted_result" && row.result?.ok === true)) {
    throw new Error(`The next turn did not call the conversation-scoped persisted-result capability: ${JSON.stringify(recall.responsesHubResults?.map((row: any) => row.name))}`)
  }

  const exactBio = "I make small-batch ceramic mugs and share practical pottery tutorials."
  const write = await send(`Update my profile bio to exactly this text: ${exactBio}`)
  const writtenUser: any = await User.findById(userId).lean()
  if (!String(writtenUser?.creatorProfile?.bio || "").includes(exactBio)) throw new Error(`Safe isolated profile write did not persist: ${JSON.stringify({ action: write.execution?.routedAction, error: write.execution?.errorCode })}`)

  const proposal = await send("Create a reusable initial email template named Smoke Draft, with subject 'A pottery collaboration idea' and body 'I make practical pottery tutorials and would love to discuss a thoughtful collaboration. Would you be open to a short conversation?' Prepare the review preview and ask me for confirmation before saving it.")
  const proposalConversation: any = await AiTeamConversation.findOne({ _id: conversationId, userId }).lean()
  const pending = [...(proposalConversation?.pendingActions || [])].reverse().find((item: any) => item.status === "pending" && item.type === "template_change")
  if (!pending) throw new Error(`Protected template operation did not stop for confirmation: ${JSON.stringify({ action: proposal.execution?.routedAction, error: proposal.execution?.errorCode, response: proposal.message?.content })}`)
  await send("Cancel")
  const afterCancel: any = await User.findById(userId).lean()
  const finalConversation: any = await AiTeamConversation.findOne({ _id: conversationId, userId }).lean()
  const cancelled = (finalConversation?.pendingActions || []).find((item: any) => String(item.actionId) === String(pending.actionId))
  if (cancelled?.status !== "cancelled" || afterCancel?.templates?.some((template: any) => template.name === "Smoke Draft")) throw new Error("Protected operation cancellation did not preserve the account")
  if (finalConversation?.messages?.some((message: any) => message.metadata?.kind === "brand_email_sent" || message.metadata?.kind === "brand_email_batch_sent")) {
    throw new Error("A real email send occurred during a no-send smoke test")
  }

  reportAssertions.checksPassed = 6
  reportAssertions.noEmailSend = true
  reportStatus = "passed"
  process.stdout.write(`${JSON.stringify({ ok: true, model: model.model, reasoning: model.reasoningEffort, database: databaseName, isolated: true, emailSendingEnabled: false, checks: ["natural conversation and topic return", "real brand directory handler", "persisted structured result across controller reload", "isolated profile write", "confirmation-gated template proposal and cancellation", "no email send"], calls: sequence }, null, 2)}\n`)
} catch (error) {
  reportError ||= error
  throw error
} finally {
  try {
    // Persist diagnostics first. This runs on both pass and assertion failure,
    // while the isolated executions and credit ledger are still queryable.
    const [executions, creditEvents] = smokeUserId && smokeConversationId ? await Promise.all([
      AiTeamExecution.find({ userId: smokeUserId, conversationId: smokeConversationId }).sort({ createdAt: 1 }).lean(),
      AiCreditEvent.find({ userId: smokeUserId }).sort({ createdAt: 1 }).lean(),
    ]) : [[], []]
    const modelCalls = executions.flatMap((execution: any) => execution.modelCalls || [])
    const capabilities = executions.flatMap((execution: any) => execution.capabilityEvents || [])
      .map((event: any) => ({ ...event, name: event.capability || event.name || "unknown" }))
    reportAssertions.executionCount = executions.length
    reportAssertions.providerCallCount = modelCalls.filter((call: any) => call.providerRequestAttempted !== false).length
    reportAssertions.creditEventCount = creditEvents.length
    reportAssertions.pendingCreditEvents = creditEvents.filter((event: any) => ["pending", "reserved"].includes(String(event.status))).length
    reportAssertions.estimatedCostUsd = Number((creditEvents.reduce((sum: number, event: any) => sum + Number(event.actualCostMicroUsd || 0), 0) / 1_000_000).toFixed(8))
    const destination = process.env.HUB_SMOKE_REPORT_PATH || join(process.cwd(), "evals", "reports", `hub-smoke-${Date.now()}.json`)
    await persistSmokeReport(destination, { status: reportStatus, model: model.model, reasoningEffort: model.reasoningEffort, error: reportError, capabilities, modelCalls, creditEvents, assertions: reportAssertions })
    process.stdout.write(`Smoke report persisted: ${destination}\n`)
  } finally {
    await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  }
}
