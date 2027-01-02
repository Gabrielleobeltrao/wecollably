import test from "node:test"
import assert from "node:assert/strict"
import mongoose from "mongoose"
import { MongoMemoryServer } from "mongodb-memory-server"
import { Brand } from "../src/models/brand.js"
import { EmailDraft } from "../src/models/emailDraft.js"
import { listCustomEmailDraftsHandler, saveCustomEmailDraftHandler } from "../src/controllers/outreach.controller.js"
import { persistGeneratedBrandDraft, resolveExplicitDraftRecipients } from "../src/services/aiTeamManager.js"
import { resolveBrandDraftSelection } from "../src/services/brandDraftSelection.js"

const userId = "64b000000000000000000001"
let mongod: MongoMemoryServer

test.before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri(), { dbName: "wecollably_draft_integration" })
})

test.after(async () => {
  await mongoose.disconnect()
  await mongod?.stop()
})

test("isolated Mongo integration resolves a multi-brand request, persists one draft per brand, and retrieves them through the drafts API", async () => {
  const [lg, apple] = await Brand.create([
    { name: "LG", description: "Technology and home products", tags: ["Technology"], emailList: [{ email: "partners@lg.test" }] },
    { name: "Apple", description: "Technology products", tags: ["Technology"], emailList: [{ email: "partners@apple.test" }] },
  ])
  const selection = await resolveBrandDraftSelection({ prompt: "lg e apple", requestedNames: ["LG", "LG"] })
  assert.equal(selection.unresolvedNames.length, 0)
  assert.equal(selection.ambiguousNames.length, 0)
  assert.deepEqual(selection.brands.map((brand) => brand.name).sort(), ["Apple", "LG"])
  assert.equal(new Set(selection.brands.map((brand) => String(brand._id))).size, 2)

  for (const brand of selection.brands) {
    await persistGeneratedBrandDraft(userId, brand, `A partnership with ${brand.name}`, `Hello ${brand.name},\n\nI would like to discuss a partnership.`)
  }
  const persisted = await EmailDraft.find({ userId }).sort({ brandName: 1 }).lean()
  assert.equal(persisted.length, 2)
  assert.deepEqual(persisted.map((draft) => String(draft.brandId)).sort(), [String(apple._id), String(lg._id)].sort())
  assert.ok(persisted.every((draft) => String(draft.html).startsWith("<p>Hello ") && String(draft.html).includes("</p><p>I would like")))

  const response = { code: 200, body: undefined as unknown, status(code: number) { this.code = code; return this }, json(body: unknown) { this.body = body; return this } }
  await listCustomEmailDraftsHandler({ user: { _id: userId } } as any, response as any)
  assert.equal(response.code, 200)
  assert.deepEqual((response.body as any).drafts.map((draft: any) => draft.brandName).sort(), ["Apple", "LG"])
  assert.ok((response.body as any).drafts.every((draft: any) => draft.id && draft.kind === "brand" && draft.html.includes("<p>")))

  const unresolved = await resolveBrandDraftSelection({ prompt: "lg e unknown brand", requestedNames: ["LG", "Unknown Brand"] })
  assert.deepEqual(unresolved.unresolvedNames, ["Unknown Brand"])
  assert.equal(unresolved.brands.length, 1, "the caller must reject this incomplete selection before persisting a partial batch")
})

test("manual and generated drafts share normalized HTML; legacy plain-text drafts are normalized on API recovery", async () => {
  const brand = await Brand.create({ name: "Northstar", description: "Creator technology partner", tags: ["Technology"], emailList: [{ email: "hello@northstar.test" }] })
  assert.deepEqual(
    resolveExplicitDraftRecipients(["hello@northstar.test", "other@northstar.test"], ["HELLO@northstar.test", "not-eligible@outside.test"]),
    ["hello@northstar.test"],
  )
  const response = { code: 200, body: undefined as unknown, status(code: number) { this.code = code; return this }, json(body: unknown) { this.body = body; return this } }
  await saveCustomEmailDraftHandler({ user: { _id: userId }, body: { kind: "brand", brandId: String(brand._id), brandName: brand.name, subject: "Manual subject", html: "Hello Northstar\n\nManual body" } } as any, response as any)
  assert.equal(response.code, 200)
  const manualDraft = (response.body as any).draft
  assert.match(manualDraft.html, /^<p>Hello Northstar<\/p><p>Manual body<\/p>$/)

  const generated = await persistGeneratedBrandDraft(userId, brand, "Generated subject", "Hello Northstar\n\nGenerated body", ["HELLO@NORTHSTAR.TEST", "hello@northstar.test"])
  await EmailDraft.create({ userId, kind: "brand", brandId: brand._id, brandName: brand.name, subject: "Legacy", html: "Old body\n\nStill readable", recipients: [], attachments: [] })
  const listResponse = { code: 200, body: undefined as unknown, status(code: number) { this.code = code; return this }, json(body: unknown) { this.body = body; return this } }
  await listCustomEmailDraftsHandler({ user: { _id: userId } } as any, listResponse as any)
  const drafts = (listResponse.body as any).drafts as any[]
  const recoveredGenerated = drafts.find((draft) => draft.id === String(generated._id))
  const recoveredLegacy = drafts.find((draft) => draft.subject === "Legacy")
  assert.match(recoveredGenerated.html, /^<p>Hello Northstar<\/p><p>Generated body<\/p>$/)
  assert.deepEqual(recoveredGenerated.recipients, ["hello@northstar.test"])
  assert.match(recoveredLegacy.html, /^<p>Old body<\/p><p>Still readable<\/p>$/)
})
