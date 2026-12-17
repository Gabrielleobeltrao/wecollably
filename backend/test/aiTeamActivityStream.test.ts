import assert from "node:assert/strict"
import { test } from "node:test"
import express from "express"
import mongoose from "mongoose"
import { streamCreatorManagerActivity } from "../src/controllers/aiTeam.controller.js"
import { AiTeamActivityEvent } from "../src/models/aiTeamActivityEvent.js"
import { AiTeamPlatformControl } from "../src/models/aiTeamPlatformControl.js"
import { AiTeamSettings } from "../src/models/aiTeamSettings.js"

const userId = "507f1f77bcf86cd799439011"
const eventRows = Array.from({ length: 4 }, (_, index) => ({
  _id: new mongoose.Types.ObjectId(`507f1f77bcf86cd7994390${20 + index}`),
  userId: new mongoose.Types.ObjectId(userId),
  executionId: new mongoose.Types.ObjectId("507f1f77bcf86cd799439030"),
  sequence: index + 1,
  streamSequence: index + 1,
  eventType: "step",
  collabId: "inbox-classifier",
  collabName: "Bia",
  collabRole: "SPECIALIST",
  executionStatus: "running",
  createdAt: new Date(Date.UTC(2026, 11, 15, 12, index)),
}))

function fakeResponse(disconnectAfterActivityCount?: number) {
  const chunks: string[] = []
  const handlers: Record<string, Array<() => void>> = {}
  let activityCount = 0
  const response: any = {
    writableEnded: false,
    status() { return this },
    set() { return this },
    flushHeaders() {},
    on(event: string, callback: () => void) { (handlers[event] ||= []).push(callback); return this },
    write(chunk: string) {
      chunks.push(chunk)
      if (chunk.includes("\ndata: ")) {
        activityCount += 1
        if (activityCount === disconnectAfterActivityCount) this.writableEnded = true
      }
      return !this.writableEnded
    },
    emit(event: string) { for (const callback of handlers[event] || []) callback() },
    chunks,
  }
  return response
}

function fakeRequest(lastEventId = "") {
  const handlers: Record<string, Array<() => void>> = {}
  return {
    user: { _id: userId, role: "Creator", plan: "max" },
    get(name: string) { return name.toLowerCase() === "last-event-id" ? lastEventId : "" },
    on(event: string, callback: () => void) { (handlers[event] ||= []).push(callback); return this },
  } as any
}

test("activity SSE resumes an interrupted initial replay at the next event", async () => {
  const originals = {
    findOneAndUpdate: AiTeamPlatformControl.findOneAndUpdate,
    settingsFindOne: AiTeamSettings.findOne,
    eventFind: AiTeamActivityEvent.find,
  }

  try {
    ;(AiTeamPlatformControl as any).findOneAndUpdate = () => ({ lean: async () => ({ managerChatEnabled: true }) })
    ;(AiTeamSettings as any).findOne = () => ({
      select() { return this },
      lean: async () => ({ collabsActivitySequence: eventRows.length }),
    })
    ;(AiTeamActivityEvent as any).find = (filter: any) => {
      let rows = eventRows.filter((row) => String(row.userId) === String(filter.userId))
      if (filter.streamSequence?.$gt !== undefined) rows = rows.filter((row) => row.streamSequence > filter.streamSequence.$gt)
      return {
        sort(sort: Record<string, 1 | -1>) {
          rows = [...rows].sort((left, right) => {
            const [field, direction] = Object.entries(sort)[0]
            const leftValue = left[field as keyof typeof left] as any
            const rightValue = right[field as keyof typeof right] as any
            return (leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0) * direction
          })
          return this
        },
        limit(limit: number) { rows = rows.slice(0, limit); return this },
        lean: async () => rows,
      }
    }

    const firstResponse = fakeResponse(2)
    await streamCreatorManagerActivity(fakeRequest(), firstResponse)
    const firstEvents = firstResponse.chunks.filter((chunk: string) => chunk.includes("\ndata: "))
    assert.equal(firstEvents.length, 2)
    assert.match(firstResponse.chunks.join(""), /id: history:4:1:[a-f\d]{24}/i)
    const lastEventId = [...firstResponse.chunks.join("").matchAll(/^id: (.+)$/gm)].at(-1)?.[1]
    assert.ok(lastEventId)

    const resumedResponse = fakeResponse()
    await streamCreatorManagerActivity(fakeRequest(lastEventId), resumedResponse)
    resumedResponse.emit("close")
    const resumedEvents = resumedResponse.chunks.filter((chunk: string) => chunk.includes("\ndata: "))
    assert.equal(resumedEvents.length, 2)
    assert.match(resumedEvents[0], /"streamSequence":3/)
    assert.match(resumedEvents[1], /"streamSequence":4/)
    assert.ok(resumedResponse.chunks.includes("id: 4\n\n"))
  } finally {
    ;(AiTeamPlatformControl as any).findOneAndUpdate = originals.findOneAndUpdate
    ;(AiTeamSettings as any).findOne = originals.settingsFindOne
    ;(AiTeamActivityEvent as any).find = originals.eventFind
  }
})
test("activity SSE replays recent history when a valid-looking cursor is ahead of the account high-water mark", async () => {
  const originals = {
    findOneAndUpdate: AiTeamPlatformControl.findOneAndUpdate,
    settingsFindOne: AiTeamSettings.findOne,
    eventFind: AiTeamActivityEvent.find,
  }

  try {
    ;(AiTeamPlatformControl as any).findOneAndUpdate = () => ({ lean: async () => ({ managerChatEnabled: true }) })
    ;(AiTeamSettings as any).findOne = () => ({
      select() { return this },
      lean: async () => ({ collabsActivitySequence: eventRows.length }),
    })
    ;(AiTeamActivityEvent as any).find = (filter: any) => {
      let rows = eventRows.filter((row) => String(row.userId) === String(filter.userId))
      if (filter.streamSequence?.$gt !== undefined) rows = rows.filter((row) => row.streamSequence > filter.streamSequence.$gt)
      return {
        sort(sort: Record<string, 1 | -1>) {
          rows = [...rows].sort((left, right) => {
            const [field, direction] = Object.entries(sort)[0]
            const leftValue = left[field as keyof typeof left] as any
            const rightValue = right[field as keyof typeof right] as any
            return (leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0) * direction
          })
          return this
        },
        limit(limit: number) { rows = rows.slice(0, limit); return this },
        lean: async () => rows,
      }
    }

    const response = fakeResponse()
    await streamCreatorManagerActivity(fakeRequest("999"), response)
    response.emit("close")
    const events = response.chunks.filter((chunk: string) => chunk.includes("\ndata: "))
    assert.equal(events.length, eventRows.length)
    assert.match(response.chunks.join(""), /id: 4\n\n/)
  } finally {
    ;(AiTeamPlatformControl as any).findOneAndUpdate = originals.findOneAndUpdate
    ;(AiTeamSettings as any).findOne = originals.settingsFindOne
    ;(AiTeamActivityEvent as any).find = originals.eventFind
  }
})

test("activity SSE streams account-scoped events over HTTP and resumes from Last-Event-ID", async () => {
  const originals = {
    findOneAndUpdate: AiTeamPlatformControl.findOneAndUpdate,
    settingsFindOne: AiTeamSettings.findOne,
    eventFind: AiTeamActivityEvent.find,
  }
  let highWater = eventRows.length
  let managerChatEnabled = true
  let requestUser: any = { _id: userId, role: "Creator", plan: "max" }
  const rows: any[] = [...eventRows]
  const otherAccountId = "507f1f77bcf86cd799439012"
  const app = express()
  app.get("/activity", async (req, res) => {
    ;(req as any).user = requestUser
    await streamCreatorManagerActivity(req, res)
  })
  const server = app.listen(0, "127.0.0.1")

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve)
      server.once("error", reject)
    })
    ;(AiTeamPlatformControl as any).findOneAndUpdate = () => ({ lean: async () => ({ managerChatEnabled }) })
    ;(AiTeamSettings as any).findOne = () => ({
      select() { return this },
      lean: async () => ({ collabsActivitySequence: highWater }),
    })
    ;(AiTeamActivityEvent as any).find = (filter: any) => {
      let matching = rows.filter((row) => String(row.userId) === String(filter.userId))
      if (filter.streamSequence?.$gt !== undefined) matching = matching.filter((row) => row.streamSequence > filter.streamSequence.$gt)
      return {
        sort(sort: Record<string, 1 | -1>) {
          matching = [...matching].sort((left, right) => {
            const [field, direction] = Object.entries(sort)[0]
            const leftValue = left[field as keyof typeof left] as any
            const rightValue = right[field as keyof typeof right] as any
            return (leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0) * direction
          })
          return this
        },
        limit(limit: number) { matching = matching.slice(0, limit); return this },
        lean: async () => matching,
      }
    }

    const address = server.address()
    assert.ok(address && typeof address !== "string")
    const endpoint = `http://127.0.0.1:${address.port}/activity`
    const first = await fetch(endpoint)
    assert.equal(first.status, 200)
    assert.match(first.headers.get("content-type") || "", /text\/event-stream/)
    assert.match(first.headers.get("cache-control") || "", /no-cache/)
    assert.ok(first.body)

    const firstReader = first.body.getReader()
    let initialText = ""
    while (!initialText.includes('"streamSequence":4')) {
      const { value, done } = await firstReader.read()
      assert.equal(done, false, "initial replay should deliver all persisted account events")
      initialText += new TextDecoder().decode(value)
    }
    assert.equal((initialText.match(/data: /g) || []).length, 4)
    assert.match(initialText, /id: 4\n\n/)
    await firstReader.cancel()

    rows.push({
      ...eventRows[0],
      _id: new mongoose.Types.ObjectId("507f1f77bcf86cd799439099"),
      sequence: 5,
      streamSequence: 5,
      createdAt: new Date(Date.UTC(2026, 11, 15, 12, 5)),
    })
    rows.push({
      ...eventRows[0],
      _id: new mongoose.Types.ObjectId("507f1f77bcf86cd799439098"),
      userId: new mongoose.Types.ObjectId(otherAccountId),
      sequence: 1,
      streamSequence: 1,
    })
    highWater = 5

    const resumed = await fetch(endpoint, { headers: { "Last-Event-ID": "4" } })
    assert.equal(resumed.status, 200)
    assert.ok(resumed.body)
    const resumedReader = resumed.body.getReader()
    let resumedText = ""
    while (!resumedText.includes('"streamSequence":5')) {
      const { value, done } = await resumedReader.read()
      assert.equal(done, false, "resumed stream should deliver the next account event")
      resumedText += new TextDecoder().decode(value)
    }
    assert.equal((resumedText.match(/data: /g) || []).length, 1)
    assert.match(resumedText, /"streamSequence":5/)
    assert.doesNotMatch(resumedText, new RegExp(otherAccountId))
    await resumedReader.cancel()

    requestUser = { _id: userId, role: "Business", plan: "max" }
    const nonCreator = await fetch(endpoint)
    assert.equal(nonCreator.status, 403)
    assert.deepEqual(await nonCreator.json(), { error: "creator_manager_only" })

    requestUser = { _id: userId, role: "Creator", plan: "free" }
    const nonMax = await fetch(endpoint)
    assert.equal(nonMax.status, 403)
    assert.deepEqual(await nonMax.json(), { error: "ai_max_plan_required", requiredPlan: "max" })

    requestUser = { _id: userId, role: "Creator", plan: "max", managerChatEnabledByAdmin: false }
    const accountDisabled = await fetch(endpoint)
    assert.equal(accountDisabled.status, 403)
    assert.deepEqual(await accountDisabled.json(), { error: "manager_chat_disabled_for_account" })

    requestUser = { _id: userId, role: "Creator", plan: "max" }
    managerChatEnabled = false
    const platformDisabled = await fetch(endpoint)
    assert.equal(platformDisabled.status, 503)
    assert.deepEqual(await platformDisabled.json(), { error: "manager_chat_temporarily_unavailable" })
  } finally {
    ;(AiTeamPlatformControl as any).findOneAndUpdate = originals.findOneAndUpdate
    ;(AiTeamSettings as any).findOne = originals.settingsFindOne
    ;(AiTeamActivityEvent as any).find = originals.eventFind
    const closing = new Promise<void>((resolve) => server.close(() => resolve()))
    server.closeAllConnections()
    await closing
  }
})
