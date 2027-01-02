import { spawnSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { resolve, join } from "node:path"

type Case = { id: string; files: string[]; description: string }

const cases: Case[] = [
  { id: "schemas", description: "Responses API tool and structured output schemas", files: ["test/openAiResponsesRequest.test.ts", "test/aiTeamResponsesHub.test.ts", "test/brandAiContext.test.ts"] },
  { id: "pitch-templates", description: "Hub and direct Draft pitch, translation, review, saved-draft update, and template workflows", files: ["test/aiTeamManagerConversation.test.ts", "test/aiTeamWorkflowIntegration.test.ts", "test/aiTeamWorkflowControllerIntegration.test.ts", "test/aiTeamResponsesHub.test.ts", "test/aiTeamTemplateScope.test.ts", "test/aiTeamConversationResultResolver.test.ts"] },
  { id: "brands-batch", description: "Brand relevance, semantic embedding reservations, and multi-pitch workflows", files: ["test/aiTeamManagerConversation.test.ts", "test/aiTeamPendingBrandSearch.test.ts", "test/aiTeamWorkflowControllerIntegration.test.ts", "test/aiTeamResponsesHub.test.ts", "test/aiCredits.test.ts", "test/brandAiContext.test.ts", "test/voyageEmbeddings.test.ts"] },
  { id: "send-lifecycle", description: "Prepare, confirm, cancel, and protect outbound operations", files: ["test/aiTeamActionLifecycleHttp.test.ts", "test/aiTeamPendingBrandSearch.test.ts", "test/aiTeamWorkflowControllerIntegration.test.ts"] },
  { id: "bio", description: "Creator bio creation and updates", files: ["test/aiTeamWorkflowControllerIntegration.test.ts", "test/aiTeamManagerConversation.test.ts", "test/aiTeamWorkflowIntegration.test.ts"] },
  { id: "inbox-results", description: "Inbox search, persisted results, and reuse", files: ["test/aiTeamConversationResultResolver.test.ts", "test/aiTeamWorkflowControllerIntegration.test.ts", "test/aiTeamManagerConversation.test.ts"] },
  { id: "conversation-state", description: "Topic changes, paused workflows, and resumption", files: ["test/aiTeamConversationPolicy.test.ts", "test/aiTeamWorkflowState.test.ts", "test/aiTeamTaskScope.test.ts", "test/aiTeamPendingBrandSearch.test.ts"] },
  { id: "direct-scopes", description: "Direct Collab chats, scopes, and permissions", files: ["test/aiTeamChatScopeHttp.test.ts", "test/aiTeamTaskScope.test.ts", "test/aiTeamTemplateScope.test.ts", "test/aiStudioAccess.test.ts", "test/collabsContracts.test.ts"] },
  { id: "learning-credits", description: "Learning, feedback, consent, personalization, and AI Credits", files: ["test/aiLearningContextIntegration.test.ts", "test/aiLearningConsent.test.ts", "test/aiLearningFeedback.test.ts", "test/aiCredits.test.ts", "test/aiStudioAccess.test.ts"] },
]

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const mode = arg("--mode") || "deterministic"
const selection = arg("--case") || "all"
const outputPath = arg("--report")
if (mode !== "deterministic" && mode !== "real") throw new Error("mode must be deterministic or real")

if (mode === "real") {
  if (!["schemas", "schema-smoke"].includes(selection)) throw new Error("real mode is limited to the single isolated schemas smoke case")
  const budgetUsd = Number(arg("--budget-usd") || "0.05")
  if (!Number.isFinite(budgetUsd) || budgetUsd <= 0 || budgetUsd > 0.05) throw new Error("real schema smoke budget must be greater than 0 and at most USD 0.05")
  const command = spawnSync(process.execPath, ["--import", "tsx", "evals/realSchemaSmoke.ts", "--budget-usd", String(budgetUsd)], { encoding: "utf8", env: { ...process.env, AI_EVAL_REAL_SCHEMA_SMOKE: "true" }, maxBuffer: 8 * 1024 * 1024 })
  process.stdout.write(command.stdout || "")
  process.stderr.write(command.stderr || "")
  const report = { suite: "WeCollably AI Evaluation Suite", mode, selected: selection, maxBudgetUsd: budgetUsd, status: command.status === 0 ? "passed" : "failed", exitCode: command.status, output: (command.stdout || "").slice(-12000), errorOutput: (command.stderr || "").slice(-12000), createdAt: new Date().toISOString() }
  const destination = outputPath || join("evals", "reports", `ai-eval-real-${Date.now()}.json`)
  await mkdir(resolve(destination, ".."), { recursive: true })
  await writeFile(destination, JSON.stringify(report, null, 2), { mode: 0o600 })
  process.stdout.write(`AI Evaluation report: ${destination}\n`)
  process.exitCode = command.status === 0 ? 0 : 1
} else {
  const requested = selection === "all" ? cases : selection.split(",").map((item) => cases.find((entry) => entry.id === item.trim())).filter((item): item is Case => Boolean(item))
  if (!requested.length || (selection !== "all" && requested.length !== selection.split(",").length)) throw new Error(`Unknown evaluation case. Choose all or: ${cases.map((item) => item.id).join(", ")}`)
  const files = [...new Set(requested.flatMap((item) => item.files))]
  const missing = files.filter((file) => !file.startsWith("test/") || !process.cwd() || !file)
  if (missing.length) throw new Error(`Invalid case manifest: ${missing.join(", ")}`)
  const startedAt = Date.now()
  const command = spawnSync(process.execPath, ["--import", "tsx", "--test", ...files], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 })
  process.stdout.write(command.stdout || "")
  process.stderr.write(command.stderr || "")
  const report = {
    suite: "WeCollably AI Evaluation Suite", mode, selected: selection,
    scenarios: requested.map(({ id, description, files: scenarioFiles }) => ({ id, description, files: scenarioFiles, included: true })),
    filesExecuted: files, status: command.status === 0 ? "passed" : "failed", exitCode: command.status,
    durationMs: Date.now() - startedAt, output: (command.stdout || "").slice(-20000), errorOutput: (command.stderr || "").slice(-20000), createdAt: new Date().toISOString(),
  }
  const destination = outputPath || join("evals", "reports", `ai-eval-${Date.now()}.json`)
  await mkdir(resolve(destination, ".."), { recursive: true })
  await writeFile(destination, JSON.stringify(report, null, 2), { mode: 0o600 })
  process.stdout.write(`AI Evaluation report: ${destination}\n`)
  process.exitCode = command.status === 0 ? 0 : 1
}
