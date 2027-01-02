import { Router, Request, Response, NextFunction } from "express"
import mongoose from "mongoose"
import { requireAuth } from "../middleware/requireAuth.js"
import { User } from "../models/user.js"
import { Brand } from "../models/brand.js"
import { Conversation } from "../models/conversation.js"
import { CreatorPlannerItem } from "../models/creatorPlannerItem.js"
import { isActiveCreatorPlannerPlan } from "../services/creatorPlanEntitlement.js"

const STATUSES: Record<string, string[]> = {
  task: ["To do", "In progress", "Done"], collaboration: ["Planned", "In progress", "Awaiting approval", "Completed", "Cancelled"],
  pr: ["Awaiting shipment", "In transit", "Received", "Completed", "Cancelled"],
  content: ["Idea", "Planned", "In production", "Awaiting approval", "Scheduled", "Published"],
  payment: ["Pending", "Paid", "Cancelled"], event: ["Planned", "Completed", "Cancelled"],
}
const TYPES = Object.keys(STATUSES)
const FIELDS = new Set(["type", "title", "notes", "status", "priority", "brandId", "brandName", "conversationId", "collaborationId", "dueDate", "startAt", "endAt", "timezone", "eventKind", "checklist", "modality", "amountMinor", "currency", "product", "trackingNumber", "trackingUrl", "platform", "format", "publishedUrl", "publishedAt", "receivedAt", "paidAt"])
const idOf = (req: Request) => String((req as any).user?._id || "")
function bad(message: string): never { throw Object.assign(new Error(message), { status: 400 }) }
function validDate(value: any, field: string) {
  if (value == null || value === "") return null
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) bad(`${field}_invalid`)
  return value
}
function validUrl(value: any, field: string) {
  if (!value) return ""
  try { const parsed = new URL(value); if (!["http:", "https:"].includes(parsed.protocol)) bad(`${field}_invalid`) }
  catch { bad(`${field}_invalid`) }
  return value
}
function normalize(input: any, previous: any = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) bad("body_invalid")
  for (const key of Object.keys(input)) if (!FIELDS.has(key)) bad(`field_not_allowed:${key}`)
  const value: Record<string, any> = {}
  for (const field of FIELDS) if (Object.prototype.hasOwnProperty.call(previous, field)) value[field] = previous[field]
  Object.assign(value, input)
  if (!TYPES.includes(value.type)) bad("type_invalid")
  value.title = String(value.title || "").trim()
  if (!value.title || value.title.length > 160) bad("title_invalid")
  value.notes = String(value.notes || "")
  if (value.notes.length > 5000 || /<\/?[a-z][^>]*>/i.test(value.notes)) bad("notes_invalid")
  if (!STATUSES[value.type].includes(value.status)) bad("status_invalid")
  if (value.dueDate != null) value.dueDate = validDate(value.dueDate, "dueDate")
  for (const f of ["publishedAt", "receivedAt", "paidAt"]) if (value[f] != null) value[f] = validDate(value[f], f)
  if (value.startAt) { const d = new Date(value.startAt); if (!Number.isFinite(d.getTime())) bad("startAt_invalid"); value.startAt = d }
  if (value.endAt) { const d = new Date(value.endAt); if (!Number.isFinite(d.getTime())) bad("endAt_invalid"); value.endAt = d }
  if (value.startAt && value.endAt && value.endAt < value.startAt) bad("date_interval_invalid")
  if (value.priority && !["low", "normal", "high"].includes(value.priority)) bad("priority_invalid")
  if (value.eventKind && !["personal", "professional"].includes(value.eventKind)) bad("eventKind_invalid")
  if (value.checklist != null) {
    if (!Array.isArray(value.checklist) || value.checklist.length > 40) bad("checklist_invalid")
    value.checklist = value.checklist.map((row: any) => {
      const title = String(row?.title || "").trim()
      if (!title || title.length > 160) bad("checklist_item_invalid")
      return { id: String(row.id || new mongoose.Types.ObjectId()), title, dueDate: validDate(row.dueDate, "checklist_dueDate"), completed: Boolean(row.completed) }
    })
  }
  if (value.amountMinor != null && (!Number.isSafeInteger(value.amountMinor) || value.amountMinor <= 0)) bad("amount_invalid")
  if (value.type === "payment" && (value.amountMinor == null || !value.currency)) bad("payment_amount_currency_required")
  if (value.currency && !/^[A-Z]{3}$/.test(value.currency)) bad("currency_invalid")
  if (value.trackingNumber && String(value.trackingNumber).length > 120) bad("trackingNumber_invalid")
  value.trackingUrl = validUrl(value.trackingUrl, "trackingUrl")
  value.publishedUrl = validUrl(value.publishedUrl, "publishedUrl")
  return value
}
async function guard(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await User.findById(idOf(req)).select({ role: 1, plan: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1 }).lean()
    if (!user || !isActiveCreatorPlannerPlan(user)) return res.status(403).json({ error: "creator_planner_plan_required", message: "Creator Planner is available on active Pro, Plus, and Max plans." })
    next()
  } catch (error) { next(error) }
}
async function validateRefs(owner: string, value: any) {
  if (value.brandId) {
    if (!mongoose.isValidObjectId(value.brandId) || !await Brand.exists({ _id: value.brandId, $or: [{ creatorDirectoryVisibilityOverride: true }, { creatorDirectoryVisibilityOverride: { $in: [null] }, sourceWorkspaceVisible: { $ne: false } }] })) bad("brand_reference_invalid")
  }
  if (value.conversationId && (!mongoose.isValidObjectId(value.conversationId) || !await Conversation.exists({ _id: value.conversationId, userId: owner, workspaceType: "creator", talentManagerPrivate: { $ne: true }, deletedAt: null }))) bad("conversation_reference_invalid")
  if (value.collaborationId) {
    if (!mongoose.isValidObjectId(value.collaborationId) || !await CreatorPlannerItem.exists({ _id: value.collaborationId, userId: owner, type: "collaboration" })) bad("collaboration_reference_invalid")
  }
  if (value.type === "collaboration" && value.collaborationId) bad("collaboration_cycle_invalid")
}
export function createCreatorPlannerRouter(authMiddleware = requireAuth) {
const router = Router()
router.use(authMiddleware, guard)
router.get("/summary", async (req, res, next) => {
  try {
    const owner = idOf(req), now = new Date(), end = new Date(now); end.setDate(end.getDate() + 7)
    const rows: any[] = await CreatorPlannerItem.find({ userId: owner }).lean()
    const payments: Record<string, number> = {}
    for (const row of rows) if (row.type === "payment" && row.status === "Pending" && Number.isSafeInteger(row.amountMinor)) payments[row.currency || "USD"] = (payments[row.currency || "USD"] || 0) + row.amountMinor
    res.json({ dueSoon: rows.filter((row) => row.dueDate && row.dueDate >= now.toISOString().slice(0, 10) && row.dueDate <= end.toISOString().slice(0, 10) && !["Done", "Completed", "Cancelled", "Paid", "Published"].includes(row.status)).length, activeCollaborations: rows.filter((row) => row.type === "collaboration" && ["Planned", "In progress", "Awaiting approval"].includes(row.status)).length, awaitingPr: rows.filter((row) => row.type === "pr" && ["Awaiting shipment", "In transit"].includes(row.status)).length, pendingPayments: payments })
  } catch (error) { next(error) }
})
router.get("/items", async (req, res, next) => {
  try {
    const filter: any = { userId: idOf(req) }
    for (const key of ["type", "status", "collaborationId"]) if (typeof req.query[key] === "string" && req.query[key]) filter[key] = req.query[key]
    if (typeof req.query.search === "string" && req.query.search.trim()) filter.title = { $regex: req.query.search.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" }
    if (req.query.from || req.query.to) filter.dueDate = { ...(req.query.from ? { $gte: String(req.query.from) } : {}), ...(req.query.to ? { $lte: String(req.query.to) } : {}) }
    const page = Math.max(1, Number(req.query.page) || 1), limit = Math.min(100, Math.max(1, Number(req.query.limit) || 100))
    const [items, total] = await Promise.all([CreatorPlannerItem.find(filter).sort({ dueDate: 1, createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), CreatorPlannerItem.countDocuments(filter)])
    res.json({ items, total, page, limit })
  } catch (error) { next(error) }
})
router.post("/items", async (req, res, next) => {
  try { const owner = idOf(req), value = normalize(req.body); await validateRefs(owner, value); const item = await CreatorPlannerItem.create({ ...value, userId: owner }); res.status(201).json({ item }) }
  catch (error) { next(error) }
})
router.get("/items/:id", async (req, res, next) => {
  try { if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "not_found" }); const item = await CreatorPlannerItem.findOne({ _id: req.params.id, userId: idOf(req) }).lean(); return item ? res.json({ item }) : res.status(404).json({ error: "not_found" }) }
  catch (error) { next(error) }
})
router.patch("/items/:id", async (req, res, next) => {
  try { const owner = idOf(req), item: any = await CreatorPlannerItem.findOne({ _id: req.params.id, userId: owner }); if (!item) return res.status(404).json({ error: "not_found" }); const value = normalize(req.body, item.toObject()); await validateRefs(owner, value); Object.assign(item, value); await item.save(); return res.json({ item }) }
  catch (error) { next(error) }
})
router.delete("/items/:id", async (req, res, next) => {
  try { const owner = idOf(req); const item: any = await CreatorPlannerItem.findOne({ _id: req.params.id, userId: owner }); if (!item) return res.status(404).json({ error: "not_found" }); if (item.type === "collaboration") await CreatorPlannerItem.updateMany({ userId: owner, collaborationId: item._id }, { $set: { collaborationId: null } }); await item.deleteOne(); return res.json({ ok: true }) }
  catch (error) { next(error) }
})
return router
}

export default createCreatorPlannerRouter()
