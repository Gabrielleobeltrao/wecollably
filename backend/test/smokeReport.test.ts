import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { persistSmokeReport } from "../evals/smokeReport.js"

test("smoke report persists sanitized capability, provider, error, and credit evidence before cleanup", async () => {
  const directory = await mkdtemp(join(tmpdir(), "wecollably-smoke-report-"))
  const destination = join(directory, "failed.json")
  try {
    await persistSmokeReport(destination, {
      status: "failed",
      model: "gpt-6.1-sol",
      reasoningEffort: "medium",
      error: Object.assign(new Error("Provider rejected creator@example.test; Bearer secret-value"), { code: "ai_turn_token_budget_exceeded" }),
      capabilities: [{
        name: "hub_capability_account_request", status: "succeeded", disposition: "completed",
        args: { accountOperation: "read_profile", accountFields: ["niche", "contentStyle"] },
        result: { ok: true, disposition: "completed", metadata: { kind: "account_profile_answer" }, evidenceSteps: [{ kind: "tool", toolName: "read_creator_profile", status: "succeeded" }] },
      }],
      modelCalls: [{ callIndex: 2, model: "gpt-6.1-sol", reasoningEffort: "medium", status: "failed", inputTokens: 6174, cachedInputTokens: 512, outputTokens: 0, finalizationCall: true, errorCode: "ai_turn_token_budget_exceeded" }],
      providerRequests: [{ callIndex: 2, model: "gpt-6.1-sol", reasoningEffort: "medium", status: "succeeded", inputTokens: 6174, actualCostUsd: 0.0128 }],
      turns: [{ turn: 2, checks: { profileReadReceipt: true, groundedInNiche: false, noTaskState: true }, failedChecks: ["groundedInNiche"], response: "I saw creator@example.test and profile niche: sustainable desk organization. API key: hidden-value." }],
      creditEvents: [{ kind: "reservation_reconcile", status: "reconciled", model: "gpt-6.1-sol", actualCostMicroUsd: 12800, inputTokens: 6174, cachedInputTokens: 512 }],
      assertions: { pendingCreditEvents: 0 },
    })
    const report = await readFile(destination, "utf8")
    const parsed = JSON.parse(report)
    assert.equal(parsed.status, "failed")
    assert.equal(parsed.capabilities[0].receipt.metadataKind, "account_profile_answer")
    assert.deepEqual(parsed.capabilities[0].arguments.providedKeys, ["accountFields", "accountOperation"])
    assert.equal(parsed.modelCalls[0].inputTokens, 6174)
    assert.deepEqual(parsed.turns[0].failedChecks, ["groundedInNiche"])
    assert.match(parsed.turns[0].response, /sustainable desk organization/)
    assert.doesNotMatch(parsed.turns[0].response, /creator@example\.test|hidden-value/)
    assert.equal(parsed.providerRequests[0].actualCostUsd, 0.0128)
    assert.equal(parsed.creditEvents[0].actualCostMicroUsd, 12800)
    assert.match(report, /\[email redacted\]/)
    assert.doesNotMatch(report, /creator@example\.test|secret-value/)
    assert.equal((await stat(destination)).mode & 0o777, 0o600)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
