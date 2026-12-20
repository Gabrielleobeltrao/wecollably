import { Request, Response } from "express"
import mongoose from "mongoose"
import { TalentManager } from "../models/talentManager.js"
import { TalentTemplate } from "../models/talentTemplate.js"
import { TalentRelationship } from "../models/talentRelationship.js"
import { isCreatorWorkspaceAccount } from "../services/creatorPlanEntitlement.js"
import { TALENT_TEMPLATE_VARIABLES } from "../lib/talentTemplateVars.js"

const currentUserId = (req: Request) => String((req.user as any)?._id || "")
const MAX_TEMPLATE_ATTACHMENTS = 5
const MAX_TEMPLATE_ATTACHMENT_BYTES = 10 * 1024 * 1024

function sanitizeTemplateAttachments(raw: unknown) {
  if (!Array.isArray(raw)) return { attachments: [] as Array<{ filename: string; contentType: string; content: string; size: number }> }
  if (raw.length > MAX_TEMPLATE_ATTACHMENTS) return { attachments: [] as Array<{ filename: string; contentType: string; content: string; size: number }>, error: "too_many_attachments" }
  const attachments: Array<{ filename: string; contentType: string; content: string; size: number }> = []
  let totalBytes = 0
  for (const item of raw) {
    if (!item || typeof item !== "object") return { attachments: [], error: "invalid_template_attachment" }
    const filename = String((item as any).filename || "").trim().slice(0, 200)
    const content = String((item as any).content || "").replace(/^data:[^;]+;base64,/i, "")
    const contentType = String((item as any).contentType || "application/octet-stream").slice(0, 120)
    if (!filename || !content || !/^[A-Za-z0-9+/]*={0,2}$/.test(content)) return { attachments: [], error: "invalid_template_attachment" }
    const size = Math.floor(content.length * 0.75)
    totalBytes += size
    if (totalBytes > MAX_TEMPLATE_ATTACHMENT_BYTES) return { attachments: [], error: "attachments_too_large" }
    attachments.push({ filename, contentType, content, size })
  }
  return { attachments }
}

async function requireActiveManager(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) {
    res.status(403).json({ error: "creator_account_required" })
    return false
  }
  const manager = await TalentManager.exists({ managerUserId: currentUserId(req), status: "active" })
  if (!manager) {
    res.status(403).json({ error: "active_talent_manager_required" })
    return false
  }
  return true
}

function serialize(template: any) {
  return {
    id: String(template._id), name: String(template.name || ""), type: template.type || "initial", signatureKey: String(template.signatureKey || ""), subject: String(template.subject || ""),
    creatorIds: Array.isArray(template.creatorUserIds) ? template.creatorUserIds.map((id: any) => String(id?._id || id)) : [],
    defaultCreatorIds: Array.isArray(template.defaultCreatorUserIds) ? template.defaultCreatorUserIds.map((id: any) => String(id?._id || id)) : [],
    availableToAll: template.availableToAll !== false,
    body: String(template.body || ""), attachments: Array.isArray(template.attachments) ? template.attachments : [], createdAt: template.createdAt, updatedAt: template.updatedAt,
  }
}

export async function listTalentTemplates(req: Request, res: Response) {
  try {
    if (!await requireActiveManager(req, res)) return
    const templates = await TalentTemplate.find({ managerUserId: currentUserId(req) }).sort({ updatedAt: -1, _id: -1 }).limit(300).lean()
    return res.json({ ok: true, templates: templates.map(serialize) })
  } catch (error) {
    console.error("[talent/templates] list failed:", error)
    return res.status(500).json({ error: "could_not_list_talent_templates" })
  }
}

export async function getTalentTemplateVariables(req: Request, res: Response) {
  if (!await requireActiveManager(req, res)) return
  return res.json({ ok: true, variables: TALENT_TEMPLATE_VARIABLES })
}

export async function saveTalentTemplate(req: Request, res: Response) {
  try {
    if (!await requireActiveManager(req, res)) return
    const managerUserId = currentUserId(req)
    const id = String(req.body?.id || "").trim()
    const name = String(req.body?.name || "").trim()
    const type = ["initial", "followup", "opened_noreply", "signature"].includes(String(req.body?.type)) ? String(req.body.type) : "initial"
    const subject = String(req.body?.subject || "").trim()
    const body = String(req.body?.body || "").trim()
    const cleanAttachments = type === "signature" ? { attachments: [] as Array<{ filename: string; contentType: string; content: string; size: number }> } : sanitizeTemplateAttachments(req.body?.attachments)
    const rawCreatorIds: string[] = Array.isArray(req.body?.creatorIds) ? req.body.creatorIds.map((value: unknown) => String(value || "").trim()) : []
    const creatorIds = [...new Set(rawCreatorIds.filter(Boolean))]
    const availableToAll = typeof req.body?.availableToAll === "boolean" ? req.body.availableToAll : true
    if (id && !mongoose.isValidObjectId(id)) return res.status(400).json({ error: "invalid_template_id" })
    if (name.length < 2 || name.length > 80) return res.status(400).json({ error: "invalid_template_name" })
    if (type === "initial" && !subject || subject.length > 500) return res.status(400).json({ error: "invalid_template_subject" })
    if (!body || body.length > 50000) return res.status(400).json({ error: "invalid_template_body" })
    if ("error" in cleanAttachments) return res.status(400).json({ error: cleanAttachments.error })
    if (creatorIds.some((creatorId: string) => !mongoose.isValidObjectId(creatorId))) return res.status(400).json({ error: "invalid_template_creator" })
    if (creatorIds.length > 100) return res.status(400).json({ error: "too_many_template_creators" })
    if (!availableToAll && !creatorIds.length) return res.status(400).json({ error: "template_needs_creator_or_all_scope" })
    if (creatorIds.length) {
      const activeLinks = await TalentRelationship.countDocuments({ managerUserId, status: "active", creatorUserId: { $in: creatorIds } })
      if (activeLinks !== creatorIds.length) return res.status(403).json({ error: "template_creator_not_managed" })
    }

    const signatureKeyBase = name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48) || "signature"
    let signatureKey = ""
    if (type === "signature") {
      signatureKey = signatureKeyBase
      let suffix = 2
      while (await TalentTemplate.exists({ managerUserId, type: "signature", signatureKey, ...(id ? { _id: { $ne: id } } : {}) })) signatureKey = `${signatureKeyBase.slice(0, 44)}_${suffix++}`
    }

    if (id) {
      const existing: any = await TalentTemplate.findOne({ _id: id, managerUserId }).select({ type: 1, defaultCreatorUserIds: 1 }).lean()
      if (!existing) return res.status(404).json({ error: "talent_template_not_found" })
      const priorDefaults = existing.type === type ? (existing.defaultCreatorUserIds || []).map((value: any) => String(value)) : []
      const validDefaults = priorDefaults.filter((creatorId: string) => availableToAll || creatorIds.includes(creatorId))
      const updated = await TalentTemplate.findOneAndUpdate(
        { _id: id, managerUserId }, { $set: { name, type, signatureKey, subject: type === "initial" ? subject : "", body, attachments: cleanAttachments.attachments, creatorUserIds: creatorIds, defaultCreatorUserIds: validDefaults, availableToAll } }, { new: true, runValidators: true },
      ).lean()
      if (!updated) return res.status(404).json({ error: "talent_template_not_found" })
      return res.json({ ok: true, template: serialize(updated) })
    }
    const created = await TalentTemplate.create({ managerUserId, name, type, signatureKey, subject: type === "initial" ? subject : "", body, attachments: cleanAttachments.attachments, creatorUserIds: creatorIds, defaultCreatorUserIds: [], availableToAll })
    return res.status(201).json({ ok: true, template: serialize(created) })
  } catch (error) {
    console.error("[talent/templates] save failed:", error)
    return res.status(500).json({ error: "could_not_save_talent_template" })
  }
}

export async function setTalentTemplateDefault(req: Request, res: Response) {
  if (!await requireActiveManager(req, res)) return
  const managerUserId = currentUserId(req)
  const templateId = String(req.params.templateId || "")
  const creatorId = String(req.body?.creatorId || "")
  if (!mongoose.isValidObjectId(templateId)) return res.status(400).json({ error: "invalid_template_id" })
  if (!mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "invalid_template_creator" })
  try {
    const linked = await TalentRelationship.exists({ managerUserId, creatorUserId: creatorId, status: "active" })
    if (!linked) return res.status(403).json({ error: "template_creator_not_managed" })
    const template: any = await TalentTemplate.findOne({ _id: templateId, managerUserId })
    if (!template) return res.status(404).json({ error: "talent_template_not_found" })
    const templateCreatorIds = (template.creatorUserIds || []).map((value: any) => String(value))
    if (template.availableToAll === false && !templateCreatorIds.includes(creatorId)) return res.status(403).json({ error: "template_not_available_for_creator" })
    await TalentTemplate.updateMany({ managerUserId, type: template.type }, { $pull: { defaultCreatorUserIds: new mongoose.Types.ObjectId(creatorId) } })
    const updated: any = await TalentTemplate.findOneAndUpdate(
      { _id: templateId, managerUserId },
      { $addToSet: { defaultCreatorUserIds: new mongoose.Types.ObjectId(creatorId) } },
      { new: true },
    ).lean()
    return res.json({ ok: true, template: serialize(updated) })
  } catch (error) {
    console.error("[talent/templates] set default failed:", error)
    return res.status(500).json({ error: "could_not_set_talent_template_default" })
  }
}

export async function deleteTalentTemplate(req: Request, res: Response) {
  if (!await requireActiveManager(req, res)) return
  const id = String(req.params.templateId || "")
  if (!mongoose.isValidObjectId(id)) return res.status(400).json({ error: "invalid_template_id" })
  try {
    const deleted = await TalentTemplate.findOneAndDelete({ _id: id, managerUserId: currentUserId(req) })
    if (!deleted) return res.status(404).json({ error: "talent_template_not_found" })
    return res.json({ ok: true })
  } catch (error) {
    console.error("[talent/templates] delete failed:", error)
    return res.status(500).json({ error: "could_not_delete_talent_template" })
  }
}
