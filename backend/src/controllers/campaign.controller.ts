import type { Request, Response } from "express"
import mongoose from "mongoose"
import { Brand } from "../models/brand.js"
import { BusinessCampaign, type CampaignDeliverable, type BusinessCampaignCompensationType, type BusinessCampaignStatus } from "../models/businessCampaign.js"
import { BusinessCampaignApplication } from "../models/businessCampaignApplication.js"
import { BusinessCampaignView } from "../models/businessCampaignView.js"
import { EmailForm } from "../models/emailForm.js"
import { BusinessConversation } from "../models/businessConversation.js"
import { BusinessMailbox } from "../models/businessMailbox.js"
import { BusinessWorkspace } from "../models/businessWorkspace.js"
import { User } from "../models/user.js"
import { getMailDomain } from "../services/adminEmail.js"
import { deliverInternalEmail, isPlatformEmailAddress } from "../services/internalEmail.js"
import { syncWorkspaceBrand } from "../services/businessBrandSync.js"
import { creatorVisibleBrandFilter } from "../lib/brandVisibility.js"
import { isBusinessCampaignOpen, openBusinessCampaignFilter } from "../lib/businessCampaigns.js"
import { ensurePlatformEmailUsername } from "../lib/username.js"
import { businessCanAccessMailbox } from "../middleware/requireBusiness.js"

const DELIVERABLES = new Set<CampaignDeliverable>(["video", "stories", "reels", "post", "in_person", "event", "other"])
const STATUSES = new Set<BusinessCampaignStatus>(["draft", "open", "closed", "archived"])
const COMPENSATION_TYPES = new Set<BusinessCampaignCompensationType>(["paid", "gift", "unpaid"])
const CAMPAIGN_APPLICANT_ROLE_PATTERN = /^(creator|influencer|adm|admin)$/i
function isCampaignApplicantRole(role: unknown) {
  return CAMPAIGN_APPLICANT_ROLE_PATTERN.test(String(role || "").trim())
}

const currentUserId = (req: Request) => String(req.user?._id || "")
const currentWorkspaceId = (req: Request) => req.businessWorkspace?._id
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] || char))

function serializeCampaign(campaign: any, applicationCount = 0, viewCount = 0, pendingApplicationCount = 0) {
  return {
    id: String(campaign._id), brandId: String(campaign.brandId), title: campaign.title,
    description: campaign.description, compensation: campaign.compensation,
    deliverables: Array.isArray(campaign.deliverables) ? campaign.deliverables : [],
    deliverableNotes: campaign.deliverableNotes || "", creatorSlots: campaign.creatorSlots ?? null,
    applicationForm: campaign.applicationFormSnapshot ? {
      id: String(campaign.applicationFormSnapshot.id || campaign.applicationFormId || ""),
      name: campaign.applicationFormSnapshot.name || "", description: campaign.applicationFormSnapshot.description || "",
      fields: campaign.applicationFormSnapshot.fields || [],
    } : null,
    acceptedCount: Number(campaign.acceptedCount || 0),
    remainingSlots: campaign.creatorSlots == null ? null : Math.max(0, Number(campaign.creatorSlots) - Number(campaign.acceptedCount || 0)),
    applicationDeadline: campaign.applicationDeadline || null,
    status: isBusinessCampaignOpen(campaign) ? "open" : campaign.status === "open" ? "closed" : campaign.status,
    applicationCount, pendingApplicationCount, viewCount, createdAt: campaign.createdAt, updatedAt: campaign.updatedAt,
  }
}

function parseCampaignPayload(raw: any) {
  const title = String(raw?.title || "").trim().slice(0, 120)
  const description = String(raw?.description || "").trim().slice(0, 2000)
  if (title.length < 3) throw new Error("campaign_title_required")
  if (description.length < 20) throw new Error("campaign_description_too_short")
  const compensationType = String(raw?.compensation?.type || "") as BusinessCampaignCompensationType
  if (!COMPENSATION_TYPES.has(compensationType)) throw new Error("campaign_compensation_invalid")
  const minUsd = raw?.compensation?.minUsd == null || raw.compensation.minUsd === "" ? null : Number(raw.compensation.minUsd)
  const maxUsd = raw?.compensation?.maxUsd == null || raw.compensation.maxUsd === "" ? null : Number(raw.compensation.maxUsd)
  const details = String(raw?.compensation?.details || "").trim().slice(0, 1200)
  if (compensationType === "paid" && (minUsd == null || maxUsd == null || !Number.isFinite(minUsd) || !Number.isFinite(maxUsd) || minUsd < 0 || maxUsd < minUsd || maxUsd > 1_000_000)) throw new Error("campaign_paid_range_invalid")
  if (compensationType !== "paid" && details.length < 3) throw new Error("campaign_compensation_details_required")
  const deliverables = [...new Set((Array.isArray(raw?.deliverables) ? raw.deliverables : []).map((item: unknown) => String(item) as CampaignDeliverable).filter((item: CampaignDeliverable) => DELIVERABLES.has(item)))].slice(0, DELIVERABLES.size)
  if (!deliverables.length) throw new Error("campaign_deliverables_required")
  const creatorSlots = raw?.creatorSlots == null || raw.creatorSlots === "" ? null : Number(raw.creatorSlots)
  if (creatorSlots !== null && (!Number.isInteger(creatorSlots) || creatorSlots < 1 || creatorSlots > 1000)) throw new Error("campaign_creator_slots_invalid")
  let applicationDeadline: Date | null = null
  if (raw?.applicationDeadline) {
    applicationDeadline = new Date(String(raw.applicationDeadline))
    if (!Number.isFinite(applicationDeadline.getTime())) throw new Error("campaign_deadline_invalid")
  }
  const status = String(raw?.status || "draft") as BusinessCampaignStatus
  if (!STATUSES.has(status)) throw new Error("campaign_status_invalid")
  if (status === "open" && applicationDeadline && applicationDeadline.getTime() <= Date.now()) throw new Error("campaign_deadline_must_be_future")
  const applicationFormId = raw?.applicationFormId ? String(raw.applicationFormId) : ""
  if (applicationFormId && !mongoose.isValidObjectId(applicationFormId)) throw new Error("campaign_application_form_invalid")
  return { title, description, compensation: { type: compensationType, minUsd: compensationType === "paid" ? minUsd : null, maxUsd: compensationType === "paid" ? maxUsd : null, details }, deliverables, deliverableNotes: String(raw?.deliverableNotes || "").trim().slice(0, 1200), creatorSlots, applicationDeadline, status, applicationFormId: applicationFormId || null }
}

async function resolveApplicationForm(workspaceId: unknown, formId: unknown) {
  if (!formId) return { applicationFormId: null, applicationFormSnapshot: null }
  const form: any = await EmailForm.findOne({ _id: formId, scope: "business", workspaceId, isActive: true, isDeleted: false }).lean()
  if (!form) throw new Error("campaign_application_form_not_found")
  const fields = Array.isArray(form.fields) ? form.fields.map((field: any) => ({
    id: String(field.id), label: String(field.label || "").slice(0, 120), type: field.type,
    required: field.required === true, options: Array.isArray(field.options) ? field.options.map(String).slice(0, 50) : [],
  })) : []
  if (!fields.length) throw new Error("campaign_application_form_empty")
  return { applicationFormId: form._id, applicationFormSnapshot: { id: form._id, name: String(form.name || "Application form"), description: String(form.description || "").slice(0, 500), fields } }
}

function validateCampaignAnswers(fields: any[], rawAnswers: any) {
  const answers: Record<string, string | boolean> = {}
  if (!rawAnswers || typeof rawAnswers !== "object" || Array.isArray(rawAnswers)) throw new Error("campaign_application_answers_invalid")
  for (const field of fields) {
    const value = rawAnswers[field.id]
    if (field.type === "checkbox") {
      const checked = value === true || value === "true"
      if (field.required && !checked) throw new Error("campaign_application_required_field_missing")
      answers[field.id] = checked
      continue
    }
    const text = value == null ? "" : String(value).trim()
    if (field.required && !text) throw new Error("campaign_application_required_field_missing")
    if (text.length > 5000) throw new Error("campaign_application_answer_too_long")
    if (field.type === "email" && text && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) throw new Error("campaign_application_email_invalid")
    if (field.type === "number" && text && !Number.isFinite(Number(text))) throw new Error("campaign_application_number_invalid")
    if (field.type === "select" && text && !field.options.includes(text)) throw new Error("campaign_application_option_invalid")
    answers[field.id] = text
  }
  return answers
}

async function ensureWorkspaceBrand(workspace: any) {
  let brand: any = await Brand.findOne({ _id: workspace._id, sourceWorkspaceId: workspace._id }).select("_id").lean()
  if (!brand) {
    await syncWorkspaceBrand(workspace)
    brand = await Brand.findOne({ _id: workspace._id, sourceWorkspaceId: workspace._id }).select("_id").lean()
  }
  return brand
}

async function getApplicationCounts(ids: unknown[]) {
  if (!ids.length) return new Map<string, number>()
  const rows = await BusinessCampaignApplication.aggregate([{ $match: { campaignId: { $in: ids } } }, { $group: { _id: "$campaignId", count: { $sum: 1 } } }])
  return new Map(rows.map((row: any) => [String(row._id), Number(row.count || 0)]))
}

async function getPendingApplicationCounts(ids: unknown[]) {
  if (!ids.length) return new Map<string, number>()
  const rows = await BusinessCampaignApplication.aggregate([
    { $match: { campaignId: { $in: ids }, status: "pending" } },
    { $group: { _id: "$campaignId", count: { $sum: 1 } } },
  ])
  return new Map(rows.map((row: any) => [String(row._id), Number(row.count || 0)]))
}

async function getCampaignViewCounts(ids: unknown[]) {
  if (!ids.length) return new Map<string, number>()
  const rows = await BusinessCampaignView.aggregate([
    { $match: { campaignId: { $in: ids } } },
    { $group: { _id: "$campaignId", count: { $sum: 1 } } },
  ])
  return new Map(rows.map((row: any) => [String(row._id), Number(row.count || 0)]))
}

async function recordCreatorCampaignViews(campaigns: any[], workspaceId: unknown, creatorUserId: string) {
  await Promise.all(campaigns.map(async (campaign) => {
    try {
      await BusinessCampaignView.updateOne(
        { campaignId: campaign._id, creatorUserId },
        { $setOnInsert: { workspaceId, brandId: campaign.brandId, campaignId: campaign._id, creatorUserId } },
        { upsert: true },
      )
    } catch (error: any) {
      // Two concurrent requests from the same creator count as one unique view.
      if (error?.code !== 11000) throw error
    }
  }))
}

function fail(res: Response, error: any) {
  const code = String(error?.message || "campaign_request_failed")
  const status = code.endsWith("_not_found") ? 404
    : ["campaign_application_duplicate", "campaign_application_already_decided", "campaign_slots_full", "campaign_not_open", "campaign_application_already_withdrawn"].includes(code) ? 409
      : code.startsWith("campaign_") || code === "creator_platform_email_unavailable" ? 400 : 500
  if (status === 500) console.error("[campaigns]", error)
  return res.status(status).json({ error: status === 500 ? "campaign_request_failed" : code })
}

async function deliverApplicationToBusiness(application: any, campaign: any, creator: any) {
  if (application.businessNotifiedAt) return String(application.businessConversationId || "") || null
  const [workspace, mailbox] = await Promise.all([
    BusinessWorkspace.findOne({ _id: application.workspaceId, status: "active" }).select("name").lean() as any,
    BusinessMailbox.findOne({ workspaceId: application.workspaceId, mailboxType: "workspace", isActive: true }).select("address").lean() as any,
  ])
  if (!workspace || !mailbox) throw new Error("business_mailbox_not_found")
  const domain = getMailDomain()
  const fromAddress = String(creator.username || "").trim().toLowerCase() + (domain ? "@" + domain : "")
  if (!domain || !isPlatformEmailAddress(fromAddress)) throw new Error("creator_platform_email_unavailable")
  const creatorName = [creator.firstName, creator.lastName].filter(Boolean).join(" ").trim() || creator.username
  const title = String(campaign.title || "Creator campaign")
  const note = String(application.message || "").trim()
  const rate = application.proposedRateUsd == null ? "" : "\n\nProposed rate: $" + Number(application.proposedRateUsd).toLocaleString("en-US")
  const formAnswers = Array.isArray(application.fieldsSnapshot) ? application.fieldsSnapshot.map((field: any) => {
    const answer = application.answers?.[field.id]
    if (answer == null || answer === "" || answer === false) return ""
    return String(field.label || field.id) + ": " + (answer === true ? "Yes" : String(answer))
  }).filter(Boolean) : []
  const formText = formAnswers.length ? "\n\nApplication form — " + String(application.formName || "Creator application") + ":\n" + formAnswers.join("\n") : ""
  const text = creatorName + " applied to “" + title + "” from the WeCollab Creator directory.\n\n"
    + (note ? "Why this creator is interested:\n" + note : "The creator did not add an application note.")
    + rate + formText + "\n\nReview this application in Business → Campaigns. Accept or decline it there or from this inbox conversation."
  const deliveryId = "campaign-application:" + String(application._id)
  const result = await deliverInternalEmail({
    deliveryId, fromAddress, fromName: creatorName, toAddress: mailbox.address,
    subject: "Campaign application: " + title, text,
    html: "<p><strong>" + escapeHtml(creatorName) + "</strong> applied to <strong>“" + escapeHtml(title) + "”</strong>.</p>"
      + (note ? "<p><strong>Why this creator is interested:</strong><br>" + escapeHtml(note).replace(/\n/g, "<br>") + "</p>" : "<p>The creator did not add an application note.</p>")
      + (rate ? "<p><strong>Proposed rate:</strong> $" + Number(application.proposedRateUsd).toLocaleString("en-US") + "</p>" : "")
      + (formAnswers.length ? "<h3>Application form — " + escapeHtml(String(application.formName || "Creator application")) + "</h3><ul>" + formAnswers.map((line: string) => "<li>" + escapeHtml(line) + "</li>").join("") + "</ul>" : "")
      + "<p>Review this application in Business → Campaigns. Accept or decline it there or from this inbox conversation.</p>",
  })
  if (!result.handled || !result.delivered || result.destination !== "business") {
    throw new Error(("error" in result ? result.error : "") || "campaign_application_delivery_failed")
  }
  let conversationId = result.conversationId || null
  if (!conversationId) {
    const conversation: any = await BusinessConversation.findOne({ workspaceId: application.workspaceId, mailboxId: mailbox._id, contactEmail: fromAddress, subject: "Campaign application: " + title }).sort({ lastMessageAt: -1 }).select("_id").lean()
    conversationId = conversation ? String(conversation._id) : null
  }
  if (conversationId) await BusinessConversation.updateOne({ _id: conversationId, workspaceId: application.workspaceId }, { $addToSet: { campaignApplicationIds: application._id } })
  await BusinessCampaignApplication.updateOne({ _id: application._id }, { $set: { businessNotifiedAt: new Date(), notificationDeliveryId: deliveryId, ...(conversationId ? { businessConversationId: conversationId } : {}) } })
  return conversationId
}

async function deliverDecisionToCreator(application: any, campaign: any, decision: "accepted" | "declined", note: string, mailbox: any, creator: any) {
  if (application.creatorNotifiedAt) return true
  const domain = getMailDomain()
  const toAddress = String(creator?.username || "").trim().toLowerCase() + (domain ? "@" + domain : "")
  if (!domain || !isPlatformEmailAddress(toAddress) || !isPlatformEmailAddress(mailbox?.address)) return false
  const accepted = decision === "accepted"
  const message = accepted ? "Your campaign application was accepted" : "Your campaign application was declined"
  const title = String(campaign.title || "Creator campaign")
  const senderName = String(mailbox.displayName || mailbox.address)
  const deliveryId = "campaign-decision:" + String(application._id) + ":" + decision
  const result = await deliverInternalEmail({
    deliveryId, fromAddress: mailbox.address, fromName: senderName, toAddress,
    subject: (accepted ? "Accepted: " : "Application update: ") + title,
    text: message + ": “" + title + "” from " + senderName + "." + (note ? "\n\nMessage from the brand:\n" + note : "") + "\n\nOpen WeCollab → Brands to review the campaign status.",
    html: "<p><strong>" + escapeHtml(message) + ": “" + escapeHtml(title) + "”</strong></p>"
      + (note ? "<p>" + escapeHtml(note).replace(/\n/g, "<br>") + "</p>" : "")
      + "<p>Open WeCollab → Brands to review the campaign status.</p>",
  })
  if (!result.handled || !result.delivered || result.destination !== "creator") return false
  await BusinessCampaignApplication.updateOne({ _id: application._id }, { $set: { creatorNotifiedAt: new Date(), decisionNotificationDeliveryId: deliveryId } })
  return true
}

export async function listBusinessCampaigns(req: Request, res: Response) {
  try {
    const status = String(req.query.status || "all")
    if (!["all", "open", "draft", "closed", "archived"].includes(status)) return res.status(400).json({ error: "campaign_status_invalid" })
    const filter: Record<string, any> = { workspaceId: currentWorkspaceId(req) }
    if (status === "open") Object.assign(filter, openBusinessCampaignFilter())
    else if (status !== "all") filter.status = status
    const campaigns: any[] = await BusinessCampaign.find(filter).sort({ updatedAt: -1 }).limit(200).lean()
    const ids = campaigns.map((campaign) => campaign._id)
    const [counts, pendingCounts, views] = await Promise.all([getApplicationCounts(ids), getPendingApplicationCounts(ids), getCampaignViewCounts(ids)])
    return res.json({ campaigns: campaigns.map((campaign) => serializeCampaign(campaign, counts.get(String(campaign._id)) || 0, views.get(String(campaign._id)) || 0, pendingCounts.get(String(campaign._id)) || 0)) })
  } catch (error: any) { return fail(res, error) }
}

export async function createBusinessCampaign(req: Request, res: Response) {
  try {
    const workspace = req.businessWorkspace
    const brand = await ensureWorkspaceBrand(workspace)
    if (!brand) return res.status(409).json({ error: "business_brand_not_ready" })
    const data = parseCampaignPayload(req.body)
    const form = await resolveApplicationForm(workspace._id, data.applicationFormId)
    const campaign = await BusinessCampaign.create({ workspaceId: workspace._id, brandId: brand._id, createdByUserId: currentUserId(req), ...data, ...form })
    return res.status(201).json({ campaign: serializeCampaign(campaign) })
  } catch (error: any) { return fail(res, error) }
}

export async function getBusinessCampaign(req: Request, res: Response) {
  try {
    if (!mongoose.isValidObjectId(req.params.campaignId)) return res.status(404).json({ error: "campaign_not_found" })
    const campaign: any = await BusinessCampaign.findOne({ _id: req.params.campaignId, workspaceId: currentWorkspaceId(req) }).lean()
    if (!campaign) return res.status(404).json({ error: "campaign_not_found" })
    const applications: any[] = await BusinessCampaignApplication.find({ workspaceId: currentWorkspaceId(req), campaignId: campaign._id }).sort({ createdAt: -1 }).lean()
    const linkedConversationIds = [...new Set(applications.flatMap((item) => [item.businessContactConversationId, item.businessConversationId]).filter((id) => id && mongoose.isValidObjectId(id)).map((id) => String(id)))]
    const linkedConversations: any[] = linkedConversationIds.length
      ? await BusinessConversation.find({ _id: { $in: linkedConversationIds }, workspaceId: currentWorkspaceId(req) }).select("_id mailboxId unreadCount").lean() as any[]
      : []
    const conversationById = new Map(linkedConversations.map((conversation) => [String(conversation._id), conversation]))
    const userIds = applications.map((item) => item.creatorUserId).filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id))
    const users: any[] = userIds.length ? await User.find({ _id: { $in: userIds }, role: { $regex: CAMPAIGN_APPLICANT_ROLE_PATTERN } }).select("firstName lastName username publicProfile.slug profilePhotoMime updatedAt").lean() as any[] : []
    const userMap = new Map(users.map((user) => [String(user._id), user]))
    const [countMap, pendingCountMap, viewMap] = await Promise.all([getApplicationCounts([campaign._id]), getPendingApplicationCounts([campaign._id]), getCampaignViewCounts([campaign._id])])
    return res.json({ campaign: serializeCampaign(campaign, countMap.get(String(campaign._id)) || 0, viewMap.get(String(campaign._id)) || 0, pendingCountMap.get(String(campaign._id)) || 0), applications: applications.map((item) => {
      const creator: any = userMap.get(String(item.creatorUserId))
      const slug = String(creator?.publicProfile?.slug || creator?.username || "").trim().toLowerCase()
      const contactConversation: any = item.businessContactConversationId ? conversationById.get(String(item.businessContactConversationId)) : null
      const applicationConversation: any = item.businessConversationId ? conversationById.get(String(item.businessConversationId)) : null
      const canReadContactConversation = contactConversation && businessCanAccessMailbox(req, String(contactConversation.mailboxId))
      const canReadApplicationConversation = applicationConversation && businessCanAccessMailbox(req, String(applicationConversation.mailboxId))
      return {
        id: String(item._id), campaignId: String(item.campaignId), status: item.status,
        message: item.message || "", proposedRateUsd: item.proposedRateUsd ?? null,
        formName: item.formName || "", fieldsSnapshot: item.fieldsSnapshot || [], answers: item.answers || null,
        createdAt: item.createdAt, decidedAt: item.decidedAt || null, decisionNote: item.decisionNote || "",
        businessContactConversationId: canReadContactConversation ? String(contactConversation._id) : null,
        businessContactMailboxId: canReadContactConversation ? String(contactConversation.mailboxId) : null,
        conversationUnreadCount: canReadContactConversation ? Number(contactConversation.unreadCount || 0) : 0,
        applicationConversationId: canReadApplicationConversation ? String(applicationConversation._id) : null,
        applicationMailboxId: canReadApplicationConversation ? String(applicationConversation.mailboxId) : null,
        creator: creator ? { id: String(creator._id), name: [creator.firstName, creator.lastName].filter(Boolean).join(" ").trim() || creator.username, username: creator.username || "", profileSlug: slug || null, profilePhotoUrl: creator.profilePhotoMime && slug ? "/user/public-profile/" + encodeURIComponent(slug) + "/photo?v=" + encodeURIComponent(String(creator.updatedAt?.getTime?.() || Date.now())) : null }
          : { id: String(item.creatorUserId), name: "Creator profile unavailable", username: "", profileSlug: null, profilePhotoUrl: null },
      }
    }) })
  } catch (error: any) { return fail(res, error) }
}

export async function updateBusinessCampaign(req: Request, res: Response) {
  try {
    if (!mongoose.isValidObjectId(req.params.campaignId)) return res.status(404).json({ error: "campaign_not_found" })
    const campaign: any = await BusinessCampaign.findOne({ _id: req.params.campaignId, workspaceId: currentWorkspaceId(req) })
    if (!campaign) return res.status(404).json({ error: "campaign_not_found" })
    const payload = { ...campaign.toObject(), ...req.body, compensation: { ...campaign.compensation?.toObject?.(), ...req.body?.compensation }, status: req.body?.status ?? campaign.status }
    const data = parseCampaignPayload(payload)
    const form = await resolveApplicationForm(currentWorkspaceId(req), data.applicationFormId)
    if (data.status === "open" && data.creatorSlots != null && Number(campaign.acceptedCount || 0) >= data.creatorSlots) throw new Error("campaign_slots_full")
    Object.assign(campaign, data, form)
    await campaign.save()
    const [count, pendingCount, views] = await Promise.all([
      BusinessCampaignApplication.countDocuments({ campaignId: campaign._id }),
      BusinessCampaignApplication.countDocuments({ campaignId: campaign._id, status: "pending" }),
      getCampaignViewCounts([campaign._id]),
    ])
    return res.json({ campaign: serializeCampaign(campaign, count, views.get(String(campaign._id)) || 0, pendingCount) })
  } catch (error: any) { return fail(res, error) }
}

export async function updateBusinessCampaignStatus(req: Request, res: Response) {
  try {
    if (!mongoose.isValidObjectId(req.params.campaignId)) return res.status(404).json({ error: "campaign_not_found" })
    const status = String(req.body?.status || "") as BusinessCampaignStatus
    if (!STATUSES.has(status)) return res.status(400).json({ error: "campaign_status_invalid" })
    const campaign: any = await BusinessCampaign.findOne({ _id: req.params.campaignId, workspaceId: currentWorkspaceId(req) })
    if (!campaign) return res.status(404).json({ error: "campaign_not_found" })
    if (status === "open" && campaign.applicationDeadline && new Date(campaign.applicationDeadline).getTime() <= Date.now()) return res.status(400).json({ error: "campaign_deadline_must_be_future" })
    if (status === "open" && campaign.creatorSlots != null && Number(campaign.acceptedCount || 0) >= Number(campaign.creatorSlots)) return res.status(409).json({ error: "campaign_slots_full" })
    campaign.status = status
    await campaign.save()
    const [count, pendingCount, views] = await Promise.all([
      BusinessCampaignApplication.countDocuments({ campaignId: campaign._id }),
      BusinessCampaignApplication.countDocuments({ campaignId: campaign._id, status: "pending" }),
      getCampaignViewCounts([campaign._id]),
    ])
    return res.json({ campaign: serializeCampaign(campaign, count, views.get(String(campaign._id)) || 0, pendingCount) })
  } catch (error: any) { return fail(res, error) }
}

export async function decideBusinessCampaignApplication(req: Request, res: Response) {
  try {
    if (!mongoose.isValidObjectId(req.params.applicationId)) return res.status(404).json({ error: "campaign_application_not_found" })
    const decision = String(req.body?.status || "") as "accepted" | "declined"
    if (decision !== "accepted" && decision !== "declined") return res.status(400).json({ error: "campaign_application_decision_invalid" })
    const application: any = await BusinessCampaignApplication.findOne({ _id: req.params.applicationId, workspaceId: currentWorkspaceId(req) })
    if (!application) return res.status(404).json({ error: "campaign_application_not_found" })
    const campaign: any = await BusinessCampaign.findOne({ _id: application.campaignId, workspaceId: currentWorkspaceId(req) }).lean()
    if (!campaign) return res.status(404).json({ error: "campaign_not_found" })
    const note = String(req.body?.decisionNote || "").trim().slice(0, 1200)
    if (application.status === "pending") {
      if (decision === "accepted") {
        const slotFilter: Record<string, any> = { _id: campaign._id, workspaceId: currentWorkspaceId(req) }
        if (campaign.creatorSlots != null) slotFilter.$expr = { $lt: [{ $ifNull: ["$acceptedCount", 0] }, "$creatorSlots"] }
        const reserved = await BusinessCampaign.updateOne(slotFilter, { $inc: { acceptedCount: 1 } })
        if (!reserved.modifiedCount) return res.status(409).json({ error: "campaign_slots_full" })
      }
      const changed = await BusinessCampaignApplication.findOneAndUpdate(
        { _id: application._id, workspaceId: currentWorkspaceId(req), status: "pending" },
        { $set: { status: decision, decidedAt: new Date(), decidedByUserId: currentUserId(req), decisionNote: note } }, { new: true },
      )
      if (!changed) {
        if (decision === "accepted") await BusinessCampaign.updateOne({ _id: campaign._id }, { $inc: { acceptedCount: -1 } })
        return res.status(409).json({ error: "campaign_application_already_decided" })
      }
      Object.assign(application, changed.toObject())
    } else if (application.status !== decision) return res.status(409).json({ error: "campaign_application_already_decided" })
    const [creator, mailbox] = await Promise.all([
      User.findById(application.creatorUserId).select("firstName lastName username role").lean() as any,
      BusinessMailbox.findOne({ workspaceId: currentWorkspaceId(req), mailboxType: "workspace", isActive: true }).select("address displayName").lean() as any,
    ])
    let notificationSent = false
    if (creator && mailbox && isCampaignApplicantRole(creator.role)) {
      try { notificationSent = await deliverDecisionToCreator(application, campaign, decision, note, mailbox, creator) }
      catch (error) { console.error("[campaigns] creator notification failed:", error) }
    }
    return res.json({ ok: true, status: application.status, notificationSent })
  } catch (error: any) { return fail(res, error) }
}

async function requireCampaignApplicant(req: Request, res: Response) {
  if (isCampaignApplicantRole(req.user?.role)) return true
  res.status(403).json({ error: "campaign_application_account_required" })
  return false
}

export async function listCreatorBrandCampaigns(req: Request, res: Response) {
  try {
    if (!mongoose.isValidObjectId(req.params.brandId)) return res.status(404).json({ error: "brand_not_found" })
    const canApply = isCampaignApplicantRole(req.user?.role)
    const brand: any = await Brand.findOne({ _id: req.params.brandId, ...creatorVisibleBrandFilter() }).select("name sourceWorkspaceId").lean()
    if (!brand?.sourceWorkspaceId) return res.status(404).json({ error: "brand_campaigns_not_found" })
    const campaigns: any[] = await BusinessCampaign.find({ brandId: brand._id, ...openBusinessCampaignFilter() }).sort({ createdAt: -1 }).limit(50).lean()
    const ids = campaigns.map((item) => item._id)
    // Count Admin views too: admin sessions are also used to preview and test
    // the Creator-side campaign experience. The unique campaign+account key
    // still prevents repeated opens by the same account from inflating views.
    if (canApply) await recordCreatorCampaignViews(campaigns, brand.sourceWorkspaceId, currentUserId(req))
    const [counts, views, applications] = await Promise.all([
      getApplicationCounts(ids),
      getCampaignViewCounts(ids),
      canApply
        ? BusinessCampaignApplication.find({ campaignId: { $in: ids }, creatorUserId: currentUserId(req) }).select("campaignId status message proposedRateUsd createdAt").lean() as any
        : Promise.resolve([]),
    ])
    const byCampaign = new Map(applications.map((item: any) => [String(item.campaignId), item]))
    return res.json({ canApply, campaigns: campaigns.map((campaign) => {
      const application: any = byCampaign.get(String(campaign._id))
      return { ...serializeCampaign(campaign, counts.get(String(campaign._id)) || 0, views.get(String(campaign._id)) || 0), brandName: brand.name, myApplication: application ? { id: String(application._id), status: application.status, message: application.message || "", proposedRateUsd: application.proposedRateUsd ?? null, createdAt: application.createdAt } : null }
    }) })
  } catch (error: any) { return fail(res, error) }
}

export async function applyToBrandCampaign(req: Request, res: Response) {
  try {
    if (!(await requireCampaignApplicant(req, res))) return
    if (!mongoose.isValidObjectId(req.params.brandId) || !mongoose.isValidObjectId(req.params.campaignId)) return res.status(404).json({ error: "campaign_not_found" })
    const brand: any = await Brand.findOne({ _id: req.params.brandId, ...creatorVisibleBrandFilter() }).select("name sourceWorkspaceId").lean()
    if (!brand?.sourceWorkspaceId) return res.status(404).json({ error: "brand_campaigns_not_found" })
    const campaign: any = await BusinessCampaign.findOne({ _id: req.params.campaignId, brandId: brand._id }).lean()
    if (!campaign) return res.status(404).json({ error: "campaign_not_found" })
    if (!isBusinessCampaignOpen(campaign)) return res.status(409).json({ error: "campaign_not_open" })
    const creatorId = currentUserId(req)
    const creator: any = await User.findById(creatorId).select("firstName lastName username role email").lean()
    if (!creator || !isCampaignApplicantRole(creator.role)) return res.status(403).json({ error: "campaign_application_account_required" })
    if (!creator.username) {
      try {
        creator.username = await ensurePlatformEmailUsername(creator)
      } catch (error: any) {
        console.error("[campaigns] could not provision creator platform email:", error?.message || error)
        return res.status(503).json({ error: "platform_email_setup_failed" })
      }
    }
    const rate = req.body?.proposedRateUsd == null || req.body?.proposedRateUsd === "" ? null : Number(req.body.proposedRateUsd)
    if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 1_000_000)) return res.status(400).json({ error: "campaign_proposed_rate_invalid" })
    const message = String(req.body?.message || "").trim().slice(0, 2000)
    const formSnapshot = campaign.applicationFormSnapshot || null
    const answers = formSnapshot ? validateCampaignAnswers(formSnapshot.fields || [], req.body?.answers) : null
    let application: any = await BusinessCampaignApplication.findOne({ campaignId: campaign._id, creatorUserId: creatorId })
    if (!application) {
      try {
        application = await BusinessCampaignApplication.create({ workspaceId: campaign.workspaceId, campaignId: campaign._id, brandId: brand._id, creatorUserId: creatorId, message: formSnapshot ? "" : message, proposedRateUsd: formSnapshot ? null : rate, applicationFormId: formSnapshot?.id || null, formName: formSnapshot?.name || "", fieldsSnapshot: formSnapshot?.fields || [], answers, status: "pending" })
      } catch (error: any) {
        if (error?.code !== 11000) throw error
        application = await BusinessCampaignApplication.findOne({ campaignId: campaign._id, creatorUserId: creatorId })
      }
    }
    if (!application) throw new Error("campaign_application_failed")
    if (application.status === "withdrawn") return res.status(409).json({ error: "campaign_application_already_withdrawn" })
    try { await deliverApplicationToBusiness(application, campaign, creator) }
    catch (error: any) {
      console.error("[campaigns] application delivery failed:", error)
      return res.status(503).json({ error: error?.message || "campaign_application_delivery_failed", applicationId: String(application._id) })
    }
    return res.status(201).json({ ok: true, application: { id: String(application._id), campaignId: String(campaign._id), status: application.status, message: application.message || "", proposedRateUsd: application.proposedRateUsd ?? null, createdAt: application.createdAt } })
  } catch (error: any) { return fail(res, error) }
}

export async function withdrawCreatorCampaignApplication(req: Request, res: Response) {
  try {
    if (!(await requireCampaignApplicant(req, res))) return
    if (!mongoose.isValidObjectId(req.params.applicationId)) return res.status(404).json({ error: "campaign_application_not_found" })
    const application: any = await BusinessCampaignApplication.findOne({ _id: req.params.applicationId, creatorUserId: currentUserId(req) })
    if (!application) return res.status(404).json({ error: "campaign_application_not_found" })
    if (application.status !== "pending") return res.status(409).json({ error: "campaign_application_already_decided" })
    application.status = "withdrawn"
    await application.save()
    return res.json({ ok: true, status: application.status })
  } catch (error: any) { return fail(res, error) }
}
