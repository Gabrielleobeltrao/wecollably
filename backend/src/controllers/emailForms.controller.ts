import mongoose from "mongoose"
import type { Request, Response } from "express"
import { EmailForm, EmailFormResponse, type EmailFormField } from "../models/emailForm.js"
import { BusinessCampaign } from "../models/businessCampaign.js"
import { BusinessCampaignApplication } from "../models/businessCampaignApplication.js"
import { User } from "../models/user.js"
import { BusinessWorkspace } from "../models/businessWorkspace.js"
import { hashEmailFormToken, issueEmailFormLink } from "../services/emailForms.js"

type Scope = "admin" | "business"

async function resolveAdminBusinessFormScope(req: Request, res: Response) {
  const workspaceId = String(req.params.workspaceId || "")
  if (!mongoose.isValidObjectId(workspaceId)) {
    res.status(400).json({ error: "invalid_workspace_id" })
    return false
  }
  const workspace = await BusinessWorkspace.findById(workspaceId).select("_id").lean()
  if (!workspace) {
    res.status(404).json({ error: "business_workspace_not_found" })
    return false
  }
  ;(req as any).businessWorkspace = workspace
  return true
}

export async function listAdminBusinessEmailForms(req: Request, res: Response) {
  if (await resolveAdminBusinessFormScope(req, res)) return listEmailForms(req, res, "business")
}
export async function createAdminBusinessEmailForm(req: Request, res: Response) {
  if (await resolveAdminBusinessFormScope(req, res)) return createEmailForm(req, res, "business")
}
export async function updateAdminBusinessEmailForm(req: Request, res: Response) {
  if (await resolveAdminBusinessFormScope(req, res)) return updateEmailForm(req, res, "business")
}
const serializeForm = (form: any) => ({ id: String(form._id), scope: form.scope, name: form.name, description: form.description || "", fields: form.fields || [], isActive: form.isActive !== false, isDeleted: form.isDeleted === true, metrics: form.metrics || { sent: 0, viewed: 0, visits: 0, submitted: 0 }, createdAt: form.createdAt, updatedAt: form.updatedAt })

function ownerFilter(req: Request, scope: Scope) {
  return scope === "admin" ? { scope: "admin", workspaceId: null } : { scope: "business", workspaceId: req.businessWorkspace?._id }
}

function cleanFields(value: unknown): EmailFormField[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 30) return null
  const fields: EmailFormField[] = []
  for (const raw of value) {
    const id = String(raw?.id || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48)
    const label = String(raw?.label || "").trim().slice(0, 120)
    const type = String(raw?.type || "")
    if (!id || !label || !["text", "email", "number", "textarea", "select", "checkbox"].includes(type)) return null
    const options = type === "select" && Array.isArray(raw.options) ? raw.options.map((item: unknown) => String(item).trim().slice(0, 100)).filter(Boolean).slice(0, 30) : []
    if (type === "select" && !options.length) return null
    fields.push({ id, label, type: type as EmailFormField["type"], required: raw.required === true, options })
  }
  if (new Set(fields.map((field) => field.id)).size !== fields.length) return null
  return fields
}

export async function listEmailForms(req: Request, res: Response, scope: Scope) {
  const filter: any = ownerFilter(req, scope)
  if (req.query.includeDeleted !== "true") filter.isDeleted = { $ne: true }
  const [forms, stats] = await Promise.all([
    EmailForm.find(filter).sort({ updatedAt: -1 }).lean(),
    EmailFormResponse.aggregate([
      { $match: ownerFilter(req, scope) },
      { $group: { _id: "$formId", sent: { $sum: { $cond: [{ $eq: ["$deliveryStatus", "sent"] }, 1, 0] } }, viewed: { $sum: { $cond: [{ $and: [{ $eq: ["$deliveryStatus", "sent"] }, { $ne: ["$firstViewedAt", null] }] }, 1, 0] } }, visits: { $sum: { $cond: [{ $eq: ["$deliveryStatus", "sent"] }, "$viewCount", 0] } }, submitted: { $sum: { $cond: [{ $and: [{ $eq: ["$deliveryStatus", "sent"] }, { $ne: ["$submittedAt", null] }] }, 1, 0] } } } },
    ]),
  ])
  const metrics = new Map(stats.map((item: any) => [String(item._id), { sent: item.sent, viewed: item.viewed, visits: item.visits, submitted: item.submitted }]))
  return res.json({ forms: forms.map((form: any) => serializeForm({ ...form, metrics: metrics.get(String(form._id)) })) })
}

export async function createEmailForm(req: Request, res: Response, scope: Scope) {
  const name = String(req.body?.name || "").trim().slice(0, 120)
  const fields = cleanFields(req.body?.fields)
  if (!name || !fields) return res.status(400).json({ error: "email_form_invalid" })
  const form = await EmailForm.create({ ...ownerFilter(req, scope), name, description: String(req.body?.description || "").trim().slice(0, 500), fields, createdBy: String(req.user?._id || req.user?.id || "") || null })
  return res.status(201).json({ form: serializeForm(form) })
}

export async function updateEmailForm(req: Request, res: Response, scope: Scope) {
  if (!mongoose.isValidObjectId(req.params.formId)) return res.status(404).json({ error: "email_form_not_found" })
  const form: any = await EmailForm.findOne({ _id: req.params.formId, ...ownerFilter(req, scope), isDeleted: { $ne: true } })
  if (!form) return res.status(404).json({ error: "email_form_not_found" })
  if (req.body?.name !== undefined) form.name = String(req.body.name || "").trim().slice(0, 120)
  if (req.body?.description !== undefined) form.description = String(req.body.description || "").trim().slice(0, 500)
  if (req.body?.fields !== undefined) {
    const fields = cleanFields(req.body.fields)
    if (!fields) return res.status(400).json({ error: "email_form_fields_invalid" })
    form.fields = fields
  }
  if (req.body?.isActive !== undefined) form.isActive = req.body.isActive === true
  if (!form.name) return res.status(400).json({ error: "email_form_name_required" })
  await form.save()
  return res.json({ form: serializeForm(form) })
}

export async function deleteEmailForm(req: Request, res: Response, scope: Scope) {
  if (!mongoose.isValidObjectId(req.params.formId)) return res.status(404).json({ error: "email_form_not_found" })
  const result = await EmailForm.updateOne({ _id: req.params.formId, ...ownerFilter(req, scope), isDeleted: { $ne: true } }, { $set: { isDeleted: true, isActive: false } })
  if (!result.matchedCount) return res.status(404).json({ error: "email_form_not_found" })
  return res.json({ ok: true })
}

export async function createEmailFormLink(req: Request, res: Response, scope: Scope) {
  const formId = req.params.formId
  if (!mongoose.isValidObjectId(formId)) return res.status(404).json({ error: "email_form_not_found" })
  const form: any = await EmailForm.findOne({ _id: formId, ...ownerFilter(req, scope), isActive: true, isDeleted: { $ne: true } }).lean()
  if (!form) return res.status(404).json({ error: "email_form_not_found" })
  const recipientEmail = String(req.body?.recipientEmail || "").trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) return res.status(400).json({ error: "email_form_recipient_invalid" })
  const result = await issueEmailFormLink({ formId: form._id, scope, workspaceId: form.workspaceId, recipientEmail, recipientName: String(req.body?.recipientName || "").trim().slice(0, 120), subject: String(req.body?.subject || "").trim().slice(0, 250), conversationId: scope === "business" && mongoose.isValidObjectId(req.body?.conversationId) ? req.body.conversationId : undefined, formName: form.name, fields: form.fields })
  return res.status(201).json({ responseId: String(result.response._id), url: result.url, expiresAt: result.expiresAt })
}

export async function listEmailFormResponses(req: Request, res: Response, scope: Scope) {
  const filter: any = ownerFilter(req, scope)
  const formId = String(req.query.formId || "")
  if (formId) {
    if (!mongoose.isValidObjectId(formId)) return res.status(400).json({ error: "email_form_id_invalid" })
    filter.formId = formId
  }
  const status = String(req.query.status || "")
  if (status === "submitted") { filter.submittedAt = { $ne: null }; filter.deliveryStatus = "sent" }
  if (status === "pending") { filter.submittedAt = null; filter.deliveryStatus = "sent" }
  if (status === "viewed") { filter.firstViewedAt = { $ne: null }; filter.deliveryStatus = "sent" }
  if (status === "not_viewed") { filter.firstViewedAt = null; filter.deliveryStatus = "sent" }
  if (status === "delivery_failed") filter.deliveryStatus = "failed"
  if (status === "delivery_pending") filter.deliveryStatus = "pending"
  const dateFrom = String(req.query.dateFrom || "")
  const dateTo = String(req.query.dateTo || "")
  if (dateFrom || dateTo) {
    filter.createdAt = {}
    if (dateFrom && Number.isFinite(Date.parse(dateFrom))) filter.createdAt.$gte = new Date(`${dateFrom}T00:00:00.000Z`)
    if (dateTo && Number.isFinite(Date.parse(dateTo))) filter.createdAt.$lte = new Date(`${dateTo}T23:59:59.999Z`)
  }
  const search = String(req.query.search || "").trim().slice(0, 100)
  const requestedSource = String(req.query.source || "all")
  const source = scope === "business" && ["all", "email", "campaign"].includes(requestedSource) ? requestedSource : "email"
  const page = Math.max(1, Math.min(10000, Number(req.query.page) || 1))
  const limit = Math.max(10, Math.min(100, Number(req.query.limit) || 25))
  const offset = (page - 1) * limit
  const campaignFilter: any = { workspaceId: req.businessWorkspace?._id, applicationFormId: { $exists: true, $ne: null } }
  if (formId) campaignFilter.applicationFormId = formId
  if (["pending", "accepted", "declined", "withdrawn"].includes(status)) campaignFilter.status = status
  if (dateFrom || dateTo) {
    campaignFilter.createdAt = {}
    if (dateFrom && Number.isFinite(Date.parse(dateFrom))) campaignFilter.createdAt.$gte = new Date(`${dateFrom}T00:00:00.000Z`)
    if (dateTo && Number.isFinite(Date.parse(dateTo))) campaignFilter.createdAt.$lte = new Date(`${dateTo}T23:59:59.999Z`)
  }
  if (search && scope === "business" && source !== "email") {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
    const [matchingCampaigns, matchingCreators] = await Promise.all([
      BusinessCampaign.find({ workspaceId: req.businessWorkspace?._id, title: regex }).select("_id").lean(),
      User.find({ role: { $regex: /^(creator|influencer|adm|admin)$/i }, $or: [{ username: regex }, { firstName: regex }, { lastName: regex }] }).select("_id").lean(),
    ])
    campaignFilter.$or = [
      ...(matchingCampaigns.length ? [{ campaignId: { $in: matchingCampaigns.map((item: any) => item._id) } }] : []),
      ...(matchingCreators.length ? [{ creatorUserId: { $in: matchingCreators.map((item: any) => String(item._id)) } }] : []),
    ]
    if (!campaignFilter.$or.length) campaignFilter._id = null
  }
  if (search && source !== "campaign") {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
    filter.$or = [{ recipientEmail: regex }, { recipientName: regex }, { subject: regex }]
  }
  const emailFilter = { ...filter }
  const [emailItems, emailTotal, summary, campaignStatusCounts] = await Promise.all([
    source === "campaign" ? Promise.resolve([]) : EmailFormResponse.find(emailFilter).sort({ createdAt: -1 }).limit(offset + limit).populate("formId", "name").lean(),
    source === "campaign" ? Promise.resolve(0) : EmailFormResponse.countDocuments(emailFilter),
    EmailFormResponse.aggregate([
      { $match: ownerFilter(req, scope) },
      { $group: { _id: null, sent: { $sum: { $cond: [{ $eq: ["$deliveryStatus", "sent"] }, 1, 0] } }, viewed: { $sum: { $cond: [{ $and: [{ $eq: ["$deliveryStatus", "sent"] }, { $ne: ["$firstViewedAt", null] }] }, 1, 0] } }, visits: { $sum: { $cond: [{ $eq: ["$deliveryStatus", "sent"] }, "$viewCount", 0] } }, submitted: { $sum: { $cond: [{ $and: [{ $eq: ["$deliveryStatus", "sent"] }, { $ne: ["$submittedAt", null] }] }, 1, 0] } } } },
    ]),
    scope === "business" && source !== "email" ? BusinessCampaignApplication.aggregate([
      { $match: { workspaceId: req.businessWorkspace?._id, applicationFormId: { $exists: true, $ne: null } } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]) : Promise.resolve([]),
  ])
  const stats = summary[0] || { sent: 0, viewed: 0, visits: 0, submitted: 0 }
  const campaignStats = (campaignStatusCounts as any[]).reduce((result: any, row: any) => { result[row._id] = row.count; result.total += row.count; return result }, { total: 0, pending: 0, accepted: 0, declined: 0, withdrawn: 0 })
  const emailRows = (emailItems as any[]).map((item: any) => ({ id: String(item._id), source: "email", formId: String(item.formId?._id || item.formId), formName: item.formName || item.formId?.name || "Form", fields: item.fieldsSnapshot?.length ? item.fieldsSnapshot : item.formId?.fields || [], recipientEmail: item.recipientEmail, recipientName: item.recipientName, creatorUsername: "", subject: item.subject, conversationId: item.conversationId ? String(item.conversationId) : null, deliveryStatus: item.deliveryStatus || "sent", submittedAt: item.submittedAt, firstViewedAt: item.firstViewedAt, viewCount: item.viewCount || 0, createdAt: item.createdAt, expiresAt: item.expiresAt, answers: item.answers || null, campaignId: null, campaignTitle: "", applicationStatus: "" }))
  let campaignRows: any[] = []
  let campaignTotal = 0
  if (scope === "business" && source !== "email") {
    const [applications, count] = await Promise.all([
      BusinessCampaignApplication.find(campaignFilter).sort({ createdAt: -1 }).limit(offset + limit).lean(),
      BusinessCampaignApplication.countDocuments(campaignFilter),
    ])
    campaignTotal = count
    const campaignIds = [...new Set((applications as any[]).map((item) => String(item.campaignId)))]
    const creatorIds = [...new Set((applications as any[]).map((item) => String(item.creatorUserId)))]
    const [campaigns, creators] = await Promise.all([
      campaignIds.length ? BusinessCampaign.find({ _id: { $in: campaignIds }, workspaceId: req.businessWorkspace?._id }).select("_id title").lean() : [],
      creatorIds.length ? User.find({ _id: { $in: creatorIds } }).select("_id firstName lastName username").lean() : [],
    ])
    const campaignMap = new Map((campaigns as any[]).map((item) => [String(item._id), item]))
    const creatorMap = new Map((creators as any[]).map((item) => [String(item._id), item]))
    campaignRows = (applications as any[]).map((item) => {
      const creator: any = creatorMap.get(String(item.creatorUserId))
      const campaign: any = campaignMap.get(String(item.campaignId))
      return { id: `campaign:${String(item._id)}`, applicationId: String(item._id), source: "campaign", formId: String(item.applicationFormId || ""), formName: item.formName || "Campaign application form", fields: item.fieldsSnapshot || [], recipientEmail: "", recipientName: [creator?.firstName, creator?.lastName].filter(Boolean).join(" ").trim() || creator?.username || "Creator", creatorUsername: creator?.username || "", subject: campaign?.title || "Campaign application", conversationId: null, deliveryStatus: "campaign", submittedAt: item.createdAt, firstViewedAt: null, viewCount: 0, createdAt: item.createdAt, expiresAt: null, answers: item.answers || null, campaignId: String(item.campaignId), campaignTitle: campaign?.title || "Campaign", applicationStatus: item.status || "pending" }
    })
  }
  const responses = [...emailRows, ...campaignRows].sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(offset, offset + limit)
  return res.json({ responses, total: Number(emailTotal) + campaignTotal, page, limit, stats, campaignStats })
}

export async function recordPublicEmailFormView(req: Request, res: Response) {
  const filter = { tokenHash: hashEmailFormToken(String(req.params.token || "")), expiresAt: { $gt: new Date() }, submittedAt: null, deliveryStatus: "sent" }
  const firstVisit = await EmailFormResponse.updateOne({ ...filter, firstViewedAt: null }, { $set: { firstViewedAt: new Date() }, $inc: { viewCount: 1 } })
  if (!firstVisit.matchedCount) {
    const repeatVisit = await EmailFormResponse.updateOne(filter, { $inc: { viewCount: 1 } })
    if (!repeatVisit.matchedCount) return res.status(404).json({ error: "email_form_link_expired_or_submitted" })
  }
  return res.json({ ok: true })
}

export async function getPublicEmailForm(req: Request, res: Response) {
  const response: any = await EmailFormResponse.findOne({ tokenHash: hashEmailFormToken(String(req.params.token || "")), expiresAt: { $gt: new Date() } }).lean()
  if (!response) return res.status(404).json({ error: "email_form_link_expired" })
  if (response.submittedAt) return res.status(410).json({ error: "email_form_already_submitted" })
  const form: any = response.fieldsSnapshot?.length ? { name: response.formName, fields: response.fieldsSnapshot } : await EmailForm.findOne({ _id: response.formId, isActive: true, isDeleted: { $ne: true } }).lean()
  if (!form) return res.status(404).json({ error: "email_form_unavailable" })
  return res.json({ form: { name: form.name, description: form.description || "", fields: form.fields }, recipientName: response.recipientName, expiresAt: response.expiresAt })
}

export async function submitPublicEmailForm(req: Request, res: Response) {
  const response: any = await EmailFormResponse.findOne({ tokenHash: hashEmailFormToken(String(req.params.token || "")), expiresAt: { $gt: new Date() }, submittedAt: null })
  if (!response) return res.status(404).json({ error: "email_form_link_expired_or_submitted" })
  const form: any = response.fieldsSnapshot?.length ? { name: response.formName, fields: response.fieldsSnapshot } : await EmailForm.findOne({ _id: response.formId, isActive: true, isDeleted: { $ne: true } }).lean()
  if (!form) return res.status(404).json({ error: "email_form_unavailable" })
  const answers = req.body?.answers
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return res.status(400).json({ error: "email_form_answers_invalid" })
  const clean: Record<string, string | boolean> = {}
  for (const field of form.fields as EmailFormField[]) {
    const raw = answers[field.id]
    const value = field.type === "checkbox" ? raw === true : String(raw ?? "").trim().slice(0, 4000)
    if (field.required && (value === "" || value === false)) return res.status(400).json({ error: "email_form_required_field_missing", fieldId: field.id })
    if (typeof value === "string" && field.type === "email" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return res.status(400).json({ error: "email_form_email_invalid", fieldId: field.id })
    if (typeof value === "string" && field.type === "select" && value && !field.options.includes(value)) return res.status(400).json({ error: "email_form_option_invalid", fieldId: field.id })
    clean[field.id] = value
  }
  response.answers = clean
  response.submittedAt = new Date()
  await response.save()
  return res.json({ ok: true, submittedAt: response.submittedAt })
}
