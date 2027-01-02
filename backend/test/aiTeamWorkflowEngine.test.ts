import test from "node:test"
import assert from "node:assert/strict"
import { buildAiTeamRegisteredChecklist, resolveAiTeamRegisteredOutcome, runAiTeamRegisteredDomainHandler, runAiTeamRegisteredWorkflow } from "../src/services/aiTeamWorkflowEngine.js"
import { creatorTemplateCreateDisposition, creatorTemplateCreateMatches, mergeRegisteredCapabilityReceipts } from "../src/services/aiTeamManager.js"
import { getAiTeamWorkflowDefinition, getAiTeamWorkflowForManagerAction, listAiTeamCapabilityDefinitions, listAiTeamWorkflowDefinitions, validateAiTeamWorkflowRegistry } from "../src/services/aiTeamWorkflowRegistry.js"
import type { AiTeamToolResult, AiTeamTypedTool } from "../src/services/aiTeamAgentLoop.js"

test("workflow registry declares unique steps and valid deterministic edges", () => {
  assert.deepEqual(validateAiTeamWorkflowRegistry(), [])
  assert.ok(listAiTeamWorkflowDefinitions().length >= 7)
  const bio = getAiTeamWorkflowDefinition("creator.bio.draft")
  assert.deepEqual(bio.steps.map((step) => step.id), ["read_creator_profile_for_bio", "write_profile_bio"])
  assert.deepEqual(bio.steps[0]?.next, ["write_profile_bio"])
  assert.deepEqual(bio.completion, ["user_confirmation"])
  assert.equal(getAiTeamWorkflowForManagerAction("find_brands")?.id, "creator.brand.directory_search")
  assert.equal(getAiTeamWorkflowForManagerAction("recommend_brands")?.id, "creator.brand.recommendations")
  assert.notEqual(getAiTeamWorkflowForManagerAction("find_brands")?.id, getAiTeamWorkflowForManagerAction("recommend_brands")?.id)
})

test("creator capability inventory is complete, classified, and cannot expose manual or pending work", () => {
  assert.deepEqual(validateAiTeamWorkflowRegistry(), [])
  const capabilities = listAiTeamCapabilityDefinitions()
  const byId = new Map(capabilities.map((item) => [item.id, item]))
  assert.equal(capabilities.length, 105, "the registry includes the six currently registered Pulse, Maven, and Radar capabilities, Draft compose, and saved-draft revision")
  for (const id of [
    "creator.brand.search", "creator.brand.recommendations", "creator.brand.campaign_application",
    "creator.email.attachments", "creator.followup.schedule", "creator.inbox.delete",
    "creator.opportunity.negotiate", "creator.signature.insert", "creator.profile.photo",
    "creator.social.connect", "creator.portfolio.reorder", "creator.affiliate.payout",
    "creator.billing.portal", "creator.workflow.handoff", "creator.task.cancel",
    "creator.pitch_writer.compose",
    "creator.brand.pitch_draft.update",
  ]) assert.ok(byId.has(id), `missing capability ${id}`)
  for (const item of capabilities) {
    assert.ok(item.permission.length > 0, `${item.id} must name its permission contract`)
    assert.ok(item.note.length > 0, `${item.id} must state actual support boundaries`)
    if (item.status === "implemented") {
      assert.ok(item.workflowId, `${item.id} is implemented and must resolve to a registered workflow`)
      assert.ok(listAiTeamWorkflowDefinitions().some((workflow) => workflow.id === item.workflowId))
    }
    if (item.status === "manual" || item.status === "pending") {
      assert.equal(item.workflowId, null, `${item.id} must not be exposed as an executable workflow`)
      assert.notEqual(item.confirmation, "none", `${item.id} must state why it is manual/pending`)
    }
  }
})

test("template create and update receipts satisfy their exact registered completion contracts", () => {
  for (const [toolName, operation, templateType] of [
    ["create_creator_template", "create", "initial"],
    ["update_creator_template", "update", "opened_noreply"],
    ["create_creator_signature", "create", "signature"],
    ["update_creator_signature", "update", "signature"],
  ]) {
    const outcome = resolveAiTeamRegisteredOutcome({
      workflowId: "creator.templates", executionStatus: "succeeded",
      metadata: { kind: "creator_template_detail", operation, templateType },
      steps: [{ kind: "tool", status: "succeeded", toolName }],
    })
    assert.deepEqual(outcome, { disposition: "completed" }, `${toolName} receipt must complete the template workflow`)
  }
  assert.equal(resolveAiTeamRegisteredOutcome({
    workflowId: "creator.templates", executionStatus: "succeeded",
    metadata: { kind: "creator_template_detail", operation: "create" },
    steps: [{ kind: "tool", status: "succeeded", toolName: "update_creator_template" }],
  }).disposition, "failed", "a mismatched write receipt must not claim completion")
  assert.equal(resolveAiTeamRegisteredOutcome({
    workflowId: "creator.templates", executionStatus: "succeeded",
    metadata: { kind: "manager_action_clarification", field: "templateName" },
    steps: [{ kind: "tool", status: "succeeded", toolName: "dispatch_registered_route" }],
  }).disposition, "awaiting_input", "same-name conflicts and missing template fields remain actionable guidance")
})

test("Hub to Draft compose uses a registered handler and requires its Pitch Writer receipt", async () => {
  const workflow = getAiTeamWorkflowDefinition("creator.pitch.compose")
  assert.equal(workflow.steps[0]?.id, "creator_pitch_writer_workflow")
  assert.equal(workflow.steps[0]?.permission, "creator.pitch_writer")
  assert.equal(workflow.steps[0]?.kind, "handler")
  const result: any = await runAiTeamRegisteredDomainHandler({
    workflowId: workflow.id, name: workflow.steps[0].id, permission: "creator.pitch_writer", action: "pitch_writer_request",
    execute: async () => ({ text: "Pitch draft", execution: { status: "succeeded", steps: [{ kind: "tool", toolName: "compose_creator_pitch", status: "succeeded" }] }, metadata: { kind: "creator_pitch_draft", subject: "Hello", body: "Validated pitch" } } as any),
  })
  assert.equal(result.metadata.workflowDisposition, "completed")
  assert.equal(result.metadata.workflowId, "creator.pitch.compose")
})

test("creator template create retry is idempotent and name conflicts never overwrite", () => {
  const draft = { name: "Beauty intro", type: "initial", title: "Let's collaborate", body: "<p>Hello {{companyName}}, I create beauty content and would love to talk.</p>" }
  assert.equal(creatorTemplateCreateMatches({ ...draft, name: "  Beauty  intro " }, draft), true)
  assert.equal(creatorTemplateCreateMatches({ ...draft, body: "<p>A different pitch body.</p>" }, draft), false)
  assert.equal(creatorTemplateCreateMatches({ ...draft, type: "followup" }, draft), false)
  assert.equal(creatorTemplateCreateDisposition([], draft), "new")
  assert.equal(creatorTemplateCreateDisposition([{ ...draft, name: "Beauty intro" }], draft), "replay")
  assert.equal(creatorTemplateCreateDisposition([{ ...draft, body: "<p>Other copy.</p>" }], draft), "conflict")
  assert.equal(creatorTemplateCreateDisposition([{ ...draft }, { ...draft }], draft), "conflict")
})

test("registered engine rejects an intermediate success that does not satisfy workflow completion", async () => {
  const calls: string[] = []
  const read: AiTeamTypedTool<{ profile?: string }> = {
    name: "read_creator_profile_for_bio", permission: "creator.profile.read", idempotencyKey: () => null,
    execute: async (state) => { calls.push("read"); state.profile = "facts"; return { disposition: "completed" } },
  }
  const write: AiTeamTypedTool<{ profile?: string }> = {
    name: "write_profile_bio", permission: "creator.profile.bio.draft", idempotencyKey: () => null,
    execute: async () => { calls.push("write"); return { disposition: "awaiting_confirmation", value: { draft: "draft" } } },
  }
  const result = await runAiTeamRegisteredWorkflow({
    workflowId: "creator.bio.draft", initialStep: read.name, state: {},
    tools: new Map([[read.name, read], [write.name, write]]), canRun: () => true, maxSteps: 2,
  })
  assert.equal(result.disposition, "failed")
  assert.equal((result.steps[0]?.value as any).reason, "intermediate_workflow_step_cannot_complete")
  assert.deepEqual(calls, ["read"], "the workflow must not advance after an invalid terminal disposition")
})

test("registered engine requires completion conditions declared by the selected workflow", async () => {
  const writer: AiTeamTypedTool<null> = {
    name: "write_profile_bio", permission: "creator.profile.bio.draft", idempotencyKey: () => null,
    execute: async () => ({ disposition: "completed", value: { draft: "draft" } }),
  }
  const result = await runAiTeamRegisteredWorkflow({
    workflowId: "creator.bio.draft", initialStep: writer.name, state: null,
    tools: new Map([
      ["read_creator_profile_for_bio", {
        name: "read_creator_profile_for_bio", permission: "creator.profile.read", idempotencyKey: () => null,
        execute: async () => ({ disposition: "continue", nextTool: "write_profile_bio" }),
      } as AiTeamTypedTool<null>],
      [writer.name, writer],
    ]), canRun: () => true,
  })
  assert.equal(result.disposition, "failed")
  assert.equal((result.steps[0]?.value as any).reason, "workflow_completion_condition_not_registered")
})

test("tool_result completion requires a structured tool value", async () => {
  const apply: AiTeamTypedTool<null> = {
    name: "creator_account_workflow", permission: "creator.account_request", idempotencyKey: () => null,
    execute: async () => ({ disposition: "completed" }),
  }
  const result = await runAiTeamRegisteredWorkflow({
    workflowId: "creator.bio.apply", initialStep: apply.name, state: null,
    tools: new Map([[apply.name, apply]]), canRun: () => true,
  })
  assert.equal(result.disposition, "failed")
  assert.equal((result.steps[0]?.value as any).reason, "workflow_tool_result_missing")
})

test("generic handler clarification persists the registry domain", async () => {
  const result = await runAiTeamRegisteredDomainHandler({
    workflowId: "creator.brand.outreach",
    name: "creator_brand_outreach_workflow",
    permission: "brand_chat_send",
    action: "send_brand_email",
    execute: async () => ({ text: "Which template should I use?", execution: { status: "succeeded", steps: [] }, metadata: null }),
  })
  assert.equal(result.metadata?.kind, "manager_action_clarification")
  assert.equal(result.metadata?.workflowDomain, "brand_outreach")
  assert.equal(result.metadata?.workflowDisposition, "awaiting_input")
})

test("registered handler exposes localized natural language when completion evidence is missing", async () => {
  const result = await runAiTeamRegisteredDomainHandler({
    workflowId: "creator.bio.apply", name: "creator_account_workflow", permission: "creator.account_request",
    action: "account_request", operation: "update_profile", responseLanguage: "pt",
    execute: async () => ({
      text: "Workflow completionEvidence failed: execution error.",
      execution: { status: "succeeded", steps: [{ kind: "tool", toolName: "read_creator_profile", status: "succeeded" }] },
      metadata: null,
    }),
  })
  assert.equal(result.metadata?.workflowDisposition, "failed")
  assert.equal(result.execution?.status, "failed")
  assert.match(result.text, /Não consegui concluir essa solicitação/i)
  assert.doesNotMatch(result.text, /workflow|handler|routing|execution error|completionEvidence/i)
})

test("bio apply pauses for missing information and does not accept a profile read as a write receipt", async () => {
  const clarification = await runAiTeamRegisteredDomainHandler({
    workflowId: "creator.bio.apply", name: "creator_account_workflow", permission: "creator.account_request",
    action: "account_request", operation: "update_profile",
    // Match the production account handler shape: route dispatch is recorded
    // before the account handler asks for an exact value, but no write tool ran.
    execute: async () => ({ text: "Send the exact value; nothing was changed.", execution: { status: "succeeded", steps: [{ kind: "tool", toolName: "dispatch_registered_route", status: "succeeded" }] }, metadata: { kind: "account_request_clarification", workflowDisposition: "awaiting_input", field: "profile_values" } }),
  })
  assert.equal(clarification.metadata?.workflowId, "creator.bio.apply")
  assert.equal(clarification.metadata?.workflowDomain, "account")
  assert.equal(clarification.metadata?.workflowDisposition, "awaiting_input")
  assert.deepEqual(clarification.metadata?.workflowChecklist, [{ key: "creator_account_workflow", label: "Creator Account Workflow", state: "current" }])

  const routeOnly = await runAiTeamRegisteredDomainHandler({
    workflowId: "creator.bio.apply", name: "creator_account_workflow", permission: "creator.account_request",
    action: "account_request", operation: "update_profile",
    execute: async () => ({ text: "The request was routed.", execution: { status: "succeeded", steps: [{ kind: "tool", toolName: "dispatch_registered_route", status: "succeeded" }] }, metadata: null }),
  })
  assert.equal(routeOnly.metadata?.workflowDisposition, "failed")
  assert.equal(routeOnly.errorCode, "workflow_completion_evidence_missing")

  const readOnly = await runAiTeamRegisteredDomainHandler({
    workflowId: "creator.bio.apply", name: "creator_account_workflow", permission: "creator.account_request",
    action: "account_request", operation: "update_profile",
    execute: async () => ({ text: "Profile loaded", execution: { status: "succeeded", steps: [{ kind: "tool", toolName: "read_creator_profile", status: "succeeded" }] }, metadata: { kind: "account_profile_answer" } }),
  })
  assert.equal(readOnly.workflowDisposition, undefined)
  assert.equal(readOnly.metadata?.workflowDisposition, "failed")
  assert.equal(readOnly.errorCode, "workflow_completion_evidence_missing")
  assert.equal(readOnly.execution?.status, "failed")
})

test("inbox request filter result uses the real filter_creator_inbox receipt and completes the search", async () => {
  const result = await runAiTeamRegisteredDomainHandler({
    workflowId: "creator.inbox", name: "creator_inbox_workflow", permission: "creator.inbox_request",
    action: "inbox_request", operation: "search",
    // Match executeInboxManagerRequest: complete() sets status succeeded,
    // metadata.kind inbox_search, and findInboxConversationMatches records this tool.
    execute: async () => ({
      text: "I found 2 conversations.",
      execution: { status: "succeeded", steps: [{ kind: "tool", toolName: "filter_creator_inbox", status: "succeeded" }] },
      metadata: { kind: "inbox_search", semantic: false, results: [{ conversationId: "c1" }, { conversationId: "c2" }], operation: "search" },
    }),
  })
  assert.equal(result.metadata?.workflowId, "creator.inbox")
  assert.equal(result.metadata?.workflowDisposition, "completed")
  assert.equal(result.execution?.status, "succeeded")
  assert.equal(result.metadata?.kind, "inbox_search")
  assert.equal((result.metadata?.results as unknown[])?.length, 2)
})

test("registered operation evidence requires the exact bio field and successful mutation tool", () => {
  const base = {
    workflowId: "creator.bio.apply", operation: "update_profile", executionStatus: "succeeded",
    metadata: { kind: "profile_updated", fields: ["niche"] },
    steps: [{ kind: "tool", toolName: "update_creator_profile", status: "succeeded" }],
  }
  assert.deepEqual(resolveAiTeamRegisteredOutcome(base), { disposition: "failed", errorCode: "workflow_completion_evidence_missing" })
  assert.deepEqual(resolveAiTeamRegisteredOutcome({ ...base, metadata: { kind: "profile_updated", fields: ["bio"] } }), { disposition: "completed" })
  assert.deepEqual(resolveAiTeamRegisteredOutcome({ ...base, metadata: { kind: "profile_updated", fields: ["bio"] }, steps: [{ ...base.steps[0], status: "failed" }] }), { disposition: "failed", errorCode: "workflow_completion_evidence_missing" })
})

test("registered brand search, recommendation, and individual or batch send require their own operation receipts", () => {
  assert.equal(resolveAiTeamRegisteredOutcome({
    workflowId: "creator.brand.directory_search", executionStatus: "succeeded", metadata: { kind: "brand_search_results" },
    steps: [{ kind: "tool", toolName: "find_brands_by_category", status: "succeeded" }],
  }).disposition, "completed")
  assert.equal(resolveAiTeamRegisteredOutcome({
    workflowId: "creator.brand.recommendations", executionStatus: "succeeded", metadata: { kind: "brand_search_results", recommendationMode: true },
    steps: [{ kind: "tool", toolName: "recommend_profile_matched_brands", status: "succeeded" }],
  }).disposition, "completed")
  for (const [toolName, metadataKind] of [["send_brand_email", "brand_email_sent"], ["send_brand_email_batch", "brand_email_batch_sent"]]) {
    assert.equal(resolveAiTeamRegisteredOutcome({
      workflowId: "creator.brand.outreach", executionStatus: "succeeded", metadata: { kind: metadataKind },
      steps: [{ kind: "tool", toolName, status: "succeeded" }],
    }).disposition, "completed")
  }
  assert.equal(resolveAiTeamRegisteredOutcome({
    workflowId: "creator.brand.outreach", executionStatus: "succeeded", metadata: { kind: "account_profile_answer" },
    steps: [{ kind: "tool", toolName: "read_creator_profile", status: "succeeded" }],
  }).disposition, "failed")
})

test("nested recommendation receipt survives the Hub adapter and still satisfies exact Registry evidence", () => {
  const execution: any = { steps: [] }
  mergeRegisteredCapabilityReceipts(execution, [{ result: {
    workflowId: "creator.brand.recommendations",
    metadata: { kind: "brand_search_results", recommendationMode: true },
    evidenceSteps: [{ kind: "tool", toolName: "recommend_profile_matched_brands", status: "succeeded" }],
  } }])
  assert.deepEqual(resolveAiTeamRegisteredOutcome({
    workflowId: "creator.brand.recommendations", executionStatus: "succeeded",
    metadata: { kind: "brand_search_results", recommendationMode: true }, steps: execution.steps,
  }), { disposition: "completed" })
  mergeRegisteredCapabilityReceipts(execution, [{ result: { evidenceSteps: [{ kind: "tool", toolName: "recommend_profile_matched_brands", status: "succeeded" }] } }])
  assert.equal(execution.steps.length, 1, "receipt replay is deduplicated")
  const unsafe: any = { steps: [] }
  mergeRegisteredCapabilityReceipts(unsafe, [{ result: { evidenceSteps: [{ kind: "tool", toolName: "recommend_profile_matched_brands", status: "failed" }] } }])
  assert.equal(unsafe.steps.length, 0, "failed evidence is never promoted")
})

test("registered checklist labels and task domain come from the selected workflow catalog", () => {
  assert.deepEqual(buildAiTeamRegisteredChecklist({
    workflowId: "creator.brand.recommendations", disposition: "awaiting_input",
  }), [{ key: "recommend_profile_matched_brands", label: "Recommend Profile Matched Brands", state: "current" }])
})

test("registered workflow advances through allowed tool results then pauses at confirmation", async () => {
  const calls: string[] = []
  type State = { profile?: string }
  const read: AiTeamTypedTool<State> = {
    name: "read_creator_profile_for_bio", permission: "creator.profile.read", idempotencyKey: () => null,
    execute: async (state) => { calls.push("read"); state.profile = "allowlisted facts"; return { disposition: "continue", nextTool: "write_profile_bio" } },
  }
  const write: AiTeamTypedTool<State> = {
    name: "write_profile_bio", permission: "creator.profile.bio.draft", idempotencyKey: () => null,
    execute: async (state) => { calls.push(`write:${state.profile}`); return { disposition: "awaiting_confirmation", value: { draft: "A reviewed bio draft" } } },
  }
  const result = await runAiTeamRegisteredWorkflow({
    workflowId: "creator.bio.draft", initialStep: read.name, state: {}, tools: new Map([[read.name, read], [write.name, write]]),
    canRun: () => true, maxSteps: 2,
  })
  assert.equal(result.disposition, "awaiting_confirmation")
  assert.deepEqual(calls, ["read", "write:allowlisted facts"])
  assert.equal((result.steps.at(-1)?.value as any).draft, "A reviewed bio draft")
})

test("registered workflow rejects undeclared transitions and permission substitutions", async () => {
  const invalidTransition: AiTeamTypedTool<null> = {
    name: "recommend_profile_matched_brands", permission: "creator.brand_search", idempotencyKey: () => null,
    execute: async (): Promise<AiTeamToolResult> => ({ disposition: "continue", nextTool: "creator_brand_outreach_workflow" }),
  }
  const transition = await runAiTeamRegisteredWorkflow({
    workflowId: "creator.brand.recommendations", initialStep: invalidTransition.name, state: null,
    tools: new Map([[invalidTransition.name, invalidTransition]]), canRun: () => true,
  })
  assert.equal(transition.disposition, "failed")
  assert.equal((transition.steps[0]?.value as any).reason, "workflow_transition_not_registered")

  const wrongPermission: AiTeamTypedTool<null> = { ...invalidTransition, permission: "brand_chat_send" }
  await assert.rejects(() => runAiTeamRegisteredWorkflow({
    workflowId: "creator.brand.recommendations", initialStep: wrongPermission.name, state: null,
    tools: new Map([[wrongPermission.name, wrongPermission]]), canRun: () => true,
  }), /Permission contract mismatch/)
})

test("new task requests cannot add implementation steps outside the registry", async () => {
  const extra: AiTeamTypedTool<null> = { name: "old_task_send", permission: "brand_chat_send", idempotencyKey: () => null, execute: async () => ({ disposition: "completed" }) }
  await assert.rejects(() => runAiTeamRegisteredWorkflow({
    workflowId: "creator.brand.recommendations", initialStep: "recommend_profile_matched_brands", state: null,
    tools: new Map([["recommend_profile_matched_brands", { ...extra, name: "recommend_profile_matched_brands", permission: "creator.brand_search" }], [extra.name, extra]]),
    canRun: () => true,
  }), /not registered/)
})
