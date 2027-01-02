import assert from "node:assert/strict"
import { test } from "node:test"
import { webcrypto } from "node:crypto"
import express from "express"
import mongoose from "mongoose"
import { betterAuth } from "better-auth"
import { MongoMemoryServer } from "mongodb-memory-server"
import { Brand } from "../src/models/brand.js"
import { Conversation } from "../src/models/conversation.js"
import { CreatorPlannerItem } from "../src/models/creatorPlannerItem.js"
import { User } from "../src/models/user.js"
import { createCreatorPlannerRouter } from "../src/routes/creatorPlanner.routes.js"
import { createRequireAuth } from "../src/middleware/requireAuth.js"
import { creatorPlannerCompletionStatus, serializeCreatorPlannerPayload } from "../../frontend/src/lib/creatorPlannerContract.ts"

if (typeof globalThis.crypto === "undefined") Object.defineProperty(globalThis, "crypto", { configurable: true, value: webcrypto })

test("authenticated Planner routes persist CRUD, reject cross-owner access/references, and safely unlink collaboration children", async () => {
  const mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri(), { dbName: "wecollably_planner_routes" })
  const auth = betterAuth({
    secret: "creator-planner-auth-test-secret-with-more-than-32-characters",
    baseURL: "http://127.0.0.1:8181",
    emailAndPassword: { enabled: true, requireEmailVerification: false },
    advanced: { cookies: { session_token: { name: "planner_session" } }, defaultCookieAttributes: { sameSite: "lax", secure: false, httpOnly: true } },
  })
  const signup = await auth.handler(new Request("http://127.0.0.1:8181/api/auth/sign-up/email", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Planner Test", email: "planner-session@example.invalid", password: "Planner-route-test-password-123" }),
  }))
  assert.equal(signup.status, 200)
  const cookie = (signup.headers.get("set-cookie") || "").match(/(?:^|,\s*)(planner_session=[^;,]+)/)?.[1]
  assert.ok(cookie)
  const otherSignup = await auth.handler(new Request("http://127.0.0.1:8181/api/auth/sign-up/email", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Other Creator", email: "planner-other@example.invalid", password: "Planner-route-test-password-456" }),
  }))
  assert.equal(otherSignup.status, 200)
  const otherCookie = (otherSignup.headers.get("set-cookie") || "").match(/(?:^|,\s*)(planner_session=[^;,]+)/)?.[1]
  assert.ok(otherCookie)

  const owner = await User.create({ name: "Planner Test", email: "planner-session@example.invalid", role: "Creator", plan: "pro", username: "planner-session", unsubscribeToken: "planner-owner-unsubscribe", publicProfile: { slug: "planner-session" } })
  const other = await User.create({ name: "Other Creator", email: "planner-other@example.invalid", role: "Creator", plan: "pro", username: "planner-other", unsubscribeToken: "planner-other-unsubscribe", publicProfile: { slug: "planner-other" } })
  const otherCollaboration = await CreatorPlannerItem.create({ userId: other._id, type: "collaboration", title: "Private campaign", status: "Planned" })
  const brand = await Brand.create({ name: "Visible Planner Brand", description: "A visible brand", tags: ["Lifestyle"], emailList: [] })
  const conversation = await Conversation.create({ userId: owner._id, brandId: brand._id, brandEmail: "brand@example.invalid", replyAddress: "planner-session@wecollably.com", subject: "Campaign thread" })

  const app = express()
  app.use(express.json())
  app.use("/creator/planner", createCreatorPlannerRouter(createRequireAuth((headers) => auth.api.getSession({ headers }) as any)))
  const server = app.listen(0, "127.0.0.1")
  try {
    await new Promise<void>((resolve, reject) => { server.once("listening", resolve); server.once("error", reject) })
    const address = server.address()
    assert.ok(address && typeof address !== "string")
    const base = `http://127.0.0.1:${address.port}/creator/planner`
    const request = async (path: string, init: RequestInit = {}, identity: "owner"|"other"="owner") => {
      const original = User.findOne
      ;(User as any).findOne = () => ({ catch: async () => { (User as any).findOne = original; return identity === "owner" ? owner : other } })
      return fetch(`${base}${path}`, { ...init, headers: { cookie: identity === "owner" ? cookie! : otherCookie!, "content-type": "application/json", ...(init.headers || {}) } })
    }
    assert.equal((await fetch(`${base}/items`)).status, 401)

    const collabResponse = await request("/items", { method: "POST", body: JSON.stringify({ type: "collaboration", title: "My campaign", status: "Planned", brandId: String(brand._id), brandName: brand.name, conversationId: String(conversation._id), amountMinor: 12500, currency: "USD", checklist: [{ id: "deliverable-1", title: "Video", dueDate: "2027-03-04", completed: false }] }) })
    assert.equal(collabResponse.status, 201)
    const collaboration = (await collabResponse.json() as any).item
    assert.equal(String(collaboration.userId), String(owner._id))

    const childResponse = await request("/items", { method: "POST", body: JSON.stringify({ type: "task", title: "Film campaign video", status: "To do", dueDate: "2027-03-04", collaborationId: collaboration._id, brandId: String(brand._id) }) })
    assert.equal(childResponse.status, 201)
    const child = (await childResponse.json() as any).item
    assert.equal(String(child.collaborationId), collaboration._id)

    const unpricedPayload = serializeCreatorPlannerPayload({ type: "collaboration", title: "Unpriced collaboration", status: "Planned", amount: "" })
    assert.equal(unpricedPayload.amountMinor, null)
    const unpriced = await request("/items", { method: "POST", body: JSON.stringify(unpricedPayload) })
    assert.equal(unpriced.status, 201)
    assert.equal((await unpriced.json() as any).item.amountMinor, null)

    const emptyPaymentPayload = serializeCreatorPlannerPayload({ type: "payment", title: "Missing amount", status: "Pending", amount: "", currency: "USD" })
    assert.equal((await request("/items", { method: "POST", body: JSON.stringify(emptyPaymentPayload) })).status, 400)
    const validPaymentPayload = serializeCreatorPlannerPayload({ type: "payment", title: "Valid payment", status: "Pending", amount: "12.34", currency: "USD" })
    assert.equal(validPaymentPayload.amountMinor, 1234)
    assert.equal((await request("/items", { method: "POST", body: JSON.stringify(validPaymentPayload) })).status, 201)
    const invalidCurrencyPayload = serializeCreatorPlannerPayload({ type: "payment", title: "Invalid currency", status: "Pending", amount: "12.34", currency: "US" })
    assert.equal((await request("/items", { method: "POST", body: JSON.stringify(invalidCurrencyPayload) })).status, 400)

    const completedStatuses: Array<[string, string]> = [["task", "Done"], ["collaboration", "Completed"], ["pr", "Received"], ["content", "Published"], ["payment", "Paid"], ["event", "Completed"]]
    for (const [type, completedStatus] of completedStatuses) {
      const input: Record<string, unknown> = { type, title: `Reopen ${type}`, status: completedStatus }
      if (type === "payment") Object.assign(input, { amount: "1.00", currency: "USD" })
      const created = await request("/items", { method: "POST", body: JSON.stringify(serializeCreatorPlannerPayload(input)) })
      assert.equal(created.status, 201, `${type} completion payload should be accepted`)
      const item = (await created.json() as any).item
      const nextStatus = creatorPlannerCompletionStatus(type, completedStatus)
      const patched = await request(`/items/${item._id}`, { method: "PATCH", body: JSON.stringify(serializeCreatorPlannerPayload({ status: nextStatus })) })
      assert.equal(patched.status, 200, `${type} reopen status ${nextStatus} should be accepted`)
      assert.equal((await patched.json() as any).item.status, nextStatus)
    }

    const updated = await request(`/items/${child._id}`, { method: "PATCH", body: JSON.stringify({ title: "Edit persisted task", status: "In progress" }) })
    assert.equal(updated.status, 200)
    const saved = (await updated.json() as any).item
    assert.equal(saved.title, "Edit persisted task")
    assert.equal(String(saved.userId), String(owner._id))
    assert.equal((await request(`/items/${child._id}`, { method: "PATCH", body: JSON.stringify({ _id: String(other._id), userId: String(other._id), createdAt: new Date().toISOString() }) })).status, 400)
    assert.equal((await request("/items", { method: "POST", body: JSON.stringify({ type: "task", title: "Wrong owner ref", status: "To do", collaborationId: String(otherCollaboration._id) }) })).status, 400)
    assert.equal((await request("/items", { method: "POST", body: JSON.stringify({ type: "task", title: "Wrong conversation ref", status: "To do", conversationId: String((await Conversation.create({ userId: other._id, brandEmail: "other@example.invalid", replyAddress: "other@wecollably.com" }))._id) }) })).status, 400)

    const otherRead = await request(`/items/${child._id}`, {}, "other")
    assert.equal(otherRead.status, 404)
    assert.equal((await request(`/items/${child._id}`, { method: "PATCH", body: JSON.stringify({ title: "Cross-account edit" }) }, "other")).status, 404)
    assert.equal((await request(`/items/${child._id}`, { method: "DELETE" }, "other")).status, 404)
    const deletedCollab = await request(`/items/${collaboration._id}`, { method: "DELETE" })
    assert.equal(deletedCollab.status, 200)
    const survivingChild = await CreatorPlannerItem.findOne({ _id: child._id, userId: owner._id }).lean() as any
    assert.ok(survivingChild)
    assert.equal(survivingChild.collaborationId, null)
    assert.equal((await request(`/items/${child._id}`, { method: "DELETE" })).status, 200)
    assert.equal((await request(`/items/${child._id}`)).status, 404)

    await User.updateOne({ _id: owner._id }, { $set: { plan: "free" } })
    assert.equal((await request("/items")).status, 403)
  } finally {
    await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections() })
    await mongoose.disconnect()
    await mongod.stop()
  }
})
