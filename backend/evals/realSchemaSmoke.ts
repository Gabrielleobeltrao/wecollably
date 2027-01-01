import "dotenv/config"
import mongoose from "mongoose"
import { randomUUID } from "node:crypto"
import { estimateAiModelCostUsd } from "../src/services/aiModelCosts.js"

if (process.env.AI_EVAL_REAL_SCHEMA_SMOKE !== "true") throw new Error("Run this smoke test through eval:ai -- --mode real")
if (process.env.OPENAI_API_KEY?.trim() === "") throw new Error("OPENAI_API_KEY is empty")
if (!process.env.OPENAI_API_KEY || !process.env.MONGO_URI) throw new Error("OPENAI_API_KEY and MONGO_URI are required for the isolated real schema smoke")

const budgetFlag = process.argv.indexOf("--budget-usd")
const budgetUsd = Number(budgetFlag >= 0 ? process.argv[budgetFlag + 1] : 0.05)
if (!Number.isFinite(budgetUsd) || budgetUsd <= 0 || budgetUsd > 0.05) throw new Error("schema smoke budget must be at most USD 0.05")

const mongoUrl = new URL(process.env.MONGO_URI)
const databaseName = `we_eval_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`
mongoUrl.pathname = `/${databaseName}`
process.env.MONGO_URI = mongoUrl.toString()

const [{ User }, { runResponsesHub }, { createLlmFirstResponsesHubTools }, { getAiAgentModelConfig }] = await Promise.all([
  import("../src/models/user.js"),
  import("../src/services/aiTeamResponsesHub.js"),
  import("../src/services/aiTeamManager.js"),
  import("../src/services/aiTeamCatalog.js"),
])

await mongoose.connect(process.env.MONGO_URI)
try {
  const userId = new mongoose.Types.ObjectId()
  const user = await User.create({ _id: userId, email: `ai-eval-${userId}@example.invalid`, role: "Creator", plan: "max", username: `ae-${userId.toString().slice(-12)}`, planGrantedAt: new Date() })
  const settings = {
    brandSearchEnabled: false, brandPitchDraftEnabled: false, brandChatSendEnabled: false,
    inboxReadEnabled: false, inboxReplyEnabled: false, inboxComposeEnabled: false,
    inboxCategoryWriteEnabled: false, inboxArchiveEnabled: false, inboxTrashEnabled: false,
    inboxPermanentDeleteEnabled: false,
  }
  const conversation = { _id: new mongoose.Types.ObjectId(), userId, collabId: null, messages: [], workflowTasks: [], pendingActions: [] }
  const registry = createLlmFirstResponsesHubTools({ user, userId: String(userId), settings, conversation, prompt: "Please reply with one short greeting and do not call any capability." })
  const tools = registry.map((tool) => ({ ...tool, execute: async () => ({ ok: true, stopLoop: true, disposition: "blocked", errorCode: "eval_side_effects_disabled" }) }))
  const model = getAiAgentModelConfig("general-manager")
  let providerRequests = 0
  let guardedCostUpperBound = 0
  let actualCostUsd = 0
  const guardedFetch: typeof fetch = async (_url, init) => {
    providerRequests += 1
    if (providerRequests > 1) throw new Error("real schema smoke permits exactly one provider request")
    const body = JSON.parse(String(init?.body || "{}"))
    const maxOutputTokens = Math.min(128, Math.max(0, Number(body.max_output_tokens) || 0))
    if (maxOutputTokens !== Number(body.max_output_tokens)) throw new Error("real schema smoke requires max_output_tokens <= 128")
    const conservativeInputTokens = Math.ceil(JSON.stringify(body).length / 2)
    const estimate = estimateAiModelCostUsd(String(body.model), conservativeInputTokens, maxOutputTokens)
    if (estimate == null) throw new Error("No tariff is available to enforce the real smoke budget")
    guardedCostUpperBound = Number((estimate * 2).toFixed(10))
    if (guardedCostUpperBound > budgetUsd) throw new Error(`Provider request blocked because its conservative cost bound exceeds USD ${budgetUsd}`)
    const response = await fetch(_url, init)
    if (response.ok) {
      const copy = response.clone()
      try {
        const payload: any = await copy.json()
        actualCostUsd = estimateAiModelCostUsd(String(payload?.model || body.model), Number(payload?.usage?.input_tokens) || 0, Number(payload?.usage?.output_tokens) || 0) ?? 0
        if (actualCostUsd > budgetUsd) throw new Error(`Provider-reported estimated cost exceeded the USD ${budgetUsd} smoke budget`)
      } catch (error) {
        if (error instanceof Error && error.message.includes("exceeded the USD")) throw error
      }
    }
    return response
  }
  const result = await runResponsesHub({
    prompt: "Please reply with one short greeting and do not call any capability.",
    tools, fetchImpl: guardedFetch, apiKey: process.env.OPENAI_API_KEY, model: model.model,
    reasoningEffort: model.reasoningEffort, maxSteps: 1, maxOutputTokens: 128,
  })
  if (providerRequests !== 1) throw new Error(`Expected exactly one provider request, observed ${providerRequests}`)
  process.stdout.write(`${JSON.stringify({ ok: true, mode: "real", isolatedDatabase: true, syntheticAccount: true, databaseName, model: model.model, reasoning: model.reasoningEffort, providerRequests, maxBudgetUsd: budgetUsd, conservativeCostUpperBoundUsd: guardedCostUpperBound, estimatedActualCostUsd: actualCostUsd, schemasValidatedAtRequestBoundary: true, responsePresent: Boolean(result.text?.trim()) }, null, 2)}\n`)
} finally {
  await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
}
