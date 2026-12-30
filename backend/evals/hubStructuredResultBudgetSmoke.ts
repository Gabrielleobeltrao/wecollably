import "dotenv/config"
import mongoose from "mongoose"

if (process.env.HUB_SMOKE_USE_ISOLATED_DATABASE !== "true") throw new Error("Set HUB_SMOKE_USE_ISOLATED_DATABASE=true to create and drop a temporary database")
if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is required")
if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required for isolated persistence smoke tests")

const databaseName = `wc_hub_ref_${Date.now()}`
const mongoUrl = new URL(process.env.MONGO_URI)
mongoUrl.pathname = `/${databaseName}`
process.env.MONGO_URI = mongoUrl.toString()

const [{ User }, { AiTeamConversation }, { AiTeamSettings }, { createResponsesHubTurn }] = await Promise.all([
  import("../src/models/user.js"),
  import("../src/models/aiTeamConversation.js"),
  import("../src/models/aiTeamSettings.js"),
  import("../src/services/aiTeamManager.js"),
])

const model = "gpt-6-luna"
await mongoose.connect(process.env.MONGO_URI)
try {
  const userId = new mongoose.Types.ObjectId()
  const conversationId = new mongoose.Types.ObjectId()
  const resultMessageId = new mongoose.Types.ObjectId()
  const user = await User.create({
    _id: userId, email: `hub-budget-${userId}@example.invalid`, role: "Creator", plan: "max",
    username: `hbr-${userId.toString().slice(-12)}`, planGrantedAt: new Date(),
  })
  const brands = Array.from({ length: 30 }, (_, index) => ({
    id: new mongoose.Types.ObjectId().toString(), name: `Synthetic Ceramics Brand ${index + 1}`,
    summary: `Synthetic result detail ${index + 1}. `.repeat(6),
  }))
  const messages = Array.from({ length: 6 }, (_, index) => ({
    _id: index === 5 ? resultMessageId : new mongoose.Types.ObjectId(),
    role: index % 2 ? "assistant" : "user",
    content: index === 5
      ? "I saved the structured result from the previous brand search for reference."
      : `${index % 2 ? "Earlier assistant context" : "Earlier user context"}: ${"synthetic pottery and creator context ".repeat(35)}`,
    ...(index === 5 ? { metadata: { kind: "brand_search_results", brands } } : {}),
  }))
  const conversation = await AiTeamConversation.create({
    _id: conversationId, userId, collabId: null, title: "Structured result budget smoke",
    messages, pendingActions: [], workflowTasks: [], unreadCount: 0,
  })
  const settings = await AiTeamSettings.findOneAndUpdate({ userId }, { $set: {
    brandSearchEnabled: false, brandPitchDraftEnabled: false, brandChatSendEnabled: false,
    inboxReadEnabled: false, inboxReplyEnabled: false, inboxComposeEnabled: false,
  } }, { upsert: true, new: true, setDefaultsOnInsert: true })
  const calls: any[] = []
  const result = await createResponsesHubTurn(
    user,
    `Retrieve the exact structured result ${String(resultMessageId)} using selection result. Tell me only the name of the first saved brand. Do not guess.`,
    conversation.toObject(), settings.toObject(), false, false, false, [], "", {
      modelOverride: model,
      reasoningEffortOverride: "low",
      onModelCall: (event: any) => calls.push({
        model: event.model, reasoningEffort: event.reasoningEffort,
        inputTokens: event.inputTokens, outputTokens: event.outputTokens,
        cachedInputTokens: event.cachedInputTokens || 0, cacheWriteTokens: event.cacheWriteTokens || 0,
        estimatedInputTokens: event.estimatedInputTokens, budgetRemainingTokens: event.budgetRemainingTokens,
        finalizationReserveTokens: event.finalizationReserveTokens, status: event.status, errorCode: event.errorCode || null,
      }),
    },
  )
  const retrieved = result.responsesHubResults?.find((row: any) => row.name === "hub_retrieve_persisted_result" && row.result?.ok === true)
  if (!retrieved) throw new Error("Persisted result tool was not successfully called")
  const persistedSource: any = (await AiTeamConversation.findOne({ _id: conversationId, userId }).lean() as any)?.messages?.find((message: any) => String(message._id) === String(resultMessageId))
  const sourceItemCount = Array.isArray(persistedSource?.metadata?.brands) ? persistedSource.metadata.brands.length : 0
  const selectedItems = Array.isArray(retrieved.result.items) ? retrieved.result.items
    : Array.isArray(retrieved.result.metadata?.brands) ? retrieved.result.metadata.brands : []
  if (sourceItemCount !== 30 || !selectedItems.some((item: any) => item?.name === brands[0]!.name)) {
    throw new Error(`Resolved selection or persisted source receipt was inconsistent: ${JSON.stringify({ sourceItemCount, selectedItemCount: selectedItems.length, selectedNamePresent: selectedItems.some((item: any) => item?.name === brands[0]!.name) })}`)
  }
  if (!String(result.value?.response || "").includes(brands[0]!.name)) throw new Error("Final answer did not use the exact persisted first brand")
  if (calls.length < 2) throw new Error("Smoke did not exercise model finalization after result retrieval")
  if (result.inputTokens + result.outputTokens > 12_000) throw new Error("Internal per-turn token budget was exceeded")
  if (result.credits?.used <= 0) throw new Error("Synthetic user's AI Credits ledger did not record actual model usage")

  process.stdout.write(`${JSON.stringify({
    ok: true, model, reasoning: "low", database: databaseName, isolated: true, externalActions: false,
    scenario: "retrieve persisted structured result and finalize answer",
    expected: brands[0]!.name, response: String(result.value.response).slice(0, 240),
    persistedSourceItemCount: sourceItemCount,
    resolvedSelectionCount: selectedItems.length,
    fullReceiptRetained: sourceItemCount === brands.length,
    internalTokenBudget: 12_000, inputTokens: result.inputTokens, outputTokens: result.outputTokens,
    credits: result.credits, modelCalls: calls,
  }, null, 2)}\n`)
} finally {
  await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
}
