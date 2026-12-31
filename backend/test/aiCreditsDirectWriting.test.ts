import test from "node:test"
import assert from "node:assert/strict"
import mongoose from "mongoose"
import { User } from "../src/models/user.js"
import { AiCreditEvent } from "../src/models/aiCreditEvent.js"
import { AiTeamExecution } from "../src/models/aiTeamExecution.js"
import { AiUsageLog } from "../src/models/aiUsageLog.js"
import { getQuotaPeriodKey } from "../src/lib/quotaPeriod.js"
import { aiGenerateTemplateHandler } from "../src/controllers/template.controller.js"
import { setAiCreditUsageAlertDispatcherForTests } from "../src/services/aiCredits.js"
import { AI_TEAM_AUTOMATIONS, AI_TEAM_TOOLS } from "../src/services/aiTeamCatalog.js"

test("AI workflow catalog describes shared credits and discovered vector readiness accurately", () => {
  for (const id of ["signature-draft", "pitch-draft", "follow-up-draft"]) {
    const automation: any = AI_TEAM_AUTOMATIONS.find((item: any) => item.id === id)
    assert.ok(automation, `${id} should exist in the central catalog`)
    assert.doesNotMatch(automation.sequence.join(" "), /credits? on Plus only/i)
    assert.match(automation.sequence.join(" "), /cost-based AI credit/i)
  }
  const inboxIndex = AI_TEAM_AUTOMATIONS.find((item: any) => item.id === "max-inbox-auto-index")
  assert.match(inboxIndex?.description || "", /reserve and reconcile the creator's shared AI credits/i)
  const semanticSearch = AI_TEAM_TOOLS.find((item: any) => item.name === "semantic_search_creator_inbox")
  assert.match(semanticSearch?.purpose || "", /compatible vector index is available/i)
  assert.doesNotMatch(semanticSearch?.purpose || "", /semantic indexing is enabled/i)
})

test("Plus and Max direct writing calls charge one specialist call without routing through Hub", async (t) => {
  const userId = new mongoose.Types.ObjectId()
  let activeUser: any
  let events = new Map<string, any>()
  const executions: any[] = []
  let providerCalls = 0
  let lastProviderRequest: any = null
  const chain = (value: any) => ({
    select() { return this },
    lean: async () => value,
    then(resolve: (value: any) => unknown) { return Promise.resolve({ toJSON: () => value }).then(resolve) },
  })

  t.mock.method(User, "findById", () => chain(activeUser) as any)
  t.mock.method(User, "findOne", () => chain(activeUser) as any)
  t.mock.method(User, "findOneAndUpdate", (filter: any, pipeline: any[]) => {
    const incoming = Number(filter?.$expr?.$lte?.[0]?.$add?.at(-1) || 0)
    const reservedId = pipeline[0].$set["aiCreditsUsage.reservationIds"].$concatArrays[1][0]
    const currentUsed = activeUser.aiCreditsUsage.used || 0
    const currentReserved = (activeUser.aiCreditsUsage.reservedMicroUsd || 0) / 10_000
    if (currentUsed + currentReserved + incoming > (activeUser.plan === "plus" ? 450 : 900)) return chain(null) as any
    activeUser.aiCreditsUsage.schemeVersion = 2
    activeUser.aiCreditsUsage.reservedMicroUsd = (activeUser.aiCreditsUsage.reservedMicroUsd || 0) + Math.round(incoming * 10_000)
    activeUser.aiCreditsUsage.reservationIds.push(reservedId)
    return chain(activeUser) as any
  })
  t.mock.method(User, "updateOne", async (filter: any, update: any) => {
    if (Array.isArray(update)) {
      const reservationId = String(filter?.["aiCreditsUsage.settledReservationIds"]?.$ne || "")
      const event = events.get(reservationId)
      if (event) {
        activeUser.aiCreditsUsage.used += Number(update[0].$set["aiCreditsUsage.used"].$add[1] || 0)
        activeUser.aiCreditsUsage.reservedMicroUsd -= Number(event.reservedMicroUsd || 0)
        activeUser.aiCreditsUsage.reservationIds = activeUser.aiCreditsUsage.reservationIds.filter((id: any) => String(id) !== reservationId)
        activeUser.aiCreditsUsage.settledReservationIds.push(event._id)
      }
    }
    return { modifiedCount: 1 }
  })
  t.mock.method(AiCreditEvent, "create", async (document: any) => {
    const event = { ...document, _id: new mongoose.Types.ObjectId() }
    events.set(String(event._id), event)
    return event
  })
  t.mock.method(AiCreditEvent, "findById", (id: any) => chain(events.get(String(id)) || null) as any)
  t.mock.method(AiCreditEvent, "updateOne", async (filter: any, update: any) => {
    const event = events.get(String(filter._id))
    if (event) Object.assign(event, update.$set || {})
    return { modifiedCount: event ? 1 : 0 }
  })
  t.mock.method(AiUsageLog, "create", async () => ({} as any))
  t.mock.method(AiTeamExecution, "create", async (document: any) => { executions.push(document); return document as any })

  const oldFetch = globalThis.fetch
  const oldKey = process.env.OPENAI_API_KEY
  setAiCreditUsageAlertDispatcherForTests(async () => undefined)
  process.env.OPENAI_API_KEY = "test-key"
  globalThis.fetch = (async (_url: any, init?: any) => {
    providerCalls += 1
    lastProviderRequest = JSON.parse(String(init?.body || "{}"))
    return {
      ok: true,
      json: async () => ({
        model: "gpt-6-luna",
        choices: [{ message: { content: JSON.stringify({ name: "Outreach", subject: "Hello", body: String(lastProviderRequest.messages?.[1]?.content || "").includes("Type: signature") ? "<p>Creator Name</p>" : "<p>Hello {{firstName}}</p>" }) } }],
        usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100, prompt_tokens_details: { cached_tokens: 100 } },
      }),
    } as Response
  }) as typeof fetch

  try {
    for (const plan of ["plus", "max"] as const) {
      const monthKey = getQuotaPeriodKey({ plan })
      activeUser = {
        _id: userId, plan, firstName: "Creator", creatorProfile: { niche: "Beauty" }, socialAccounts: {},
        aiCreditsUsage: { monthKey, schemeVersion: 2, used: 0, reservedMicroUsd: 0, reservationIds: [], settledReservationIds: [] },
      }
      events = new Map()
      for (const operation of [
        { type: "initial", prompt: "Write a detailed brand pitch", length: "long", agentId: "pitch-writer", automationId: "pitch-draft" },
        { type: "followup", prompt: "Write a concise follow-up", agentId: "follow-up-writer", automationId: "follow-up-draft" },
        { type: "opened_noreply", prompt: "Write an opened email follow-up", agentId: "follow-up-writer", automationId: "follow-up-draft" },
        { type: "signature", prompt: "Create a clean signature", agentId: "email-signature-designer", automationId: "signature-draft" },
      ]) {
        const response: any = {
          statusCode: 200, body: null,
          status(code: number) { this.statusCode = code; return this },
          json(body: any) { this.body = body; return this },
        }
        const previousUsed = Number(activeUser.aiCreditsUsage.used || 0)
        const priorReconciledEvents = [...events.values()].filter((event) => event.status === "reconciled" && event.kind === "reservation_reconcile").length
        await aiGenerateTemplateHandler({ userId: String(userId), body: operation } as any, response)
        assert.equal(response.statusCode, 200, `${plan}/${operation.type}: ${JSON.stringify(response.body)}`)
        assert.equal(response.body.ok, true)
        assert.equal(providerCalls, (plan === "plus" ? 0 : 4) + (operation.type === "initial" ? 1 : operation.type === "followup" ? 2 : operation.type === "opened_noreply" ? 3 : 4))
        assert.equal(activeUser.aiCreditsUsage.reservationIds.length, 0)
        assert.ok(activeUser.aiCreditsUsage.used > previousUsed)
        assert.equal(executions.at(-1).planSnapshot, plan)
        assert.equal(executions.at(-1).automationId, operation.automationId)
        assert.equal(executions.at(-1).steps.filter((step: any) => step.kind === "specialist").length, 1)
        assert.equal(executions.at(-1).steps.some((step: any) => step.agentId === "general-manager"), false)
        assert.equal(executions.at(-1).steps.at(-1).agentId, operation.agentId)
        if (operation.type === "initial") {
          assert.match(lastProviderRequest.messages[1].content, /Length: long — longer and more detailed/)
          assert.doesNotMatch(lastProviderRequest.messages[0].content, /Keep the pitch concise/)
        }
        assert.equal([...events.values()].filter((event) => event.status === "reconciled" && event.kind === "reservation_reconcile").length, priorReconciledEvents + 1)
        assert.equal(Number((activeUser.aiCreditsUsage.used - previousUsed).toFixed(6)), Number(executions.at(-1).creditsCharged.toFixed(6)))
      }
    }
  } finally {
    globalThis.fetch = oldFetch
    if (oldKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = oldKey
  }
})
