import { Request, Response } from "express"
import mongoose from "mongoose"
import { TalentManager } from "../models/talentManager.js"
import { TalentTemplate } from "../models/talentTemplate.js"
import { isCreatorWorkspaceAccount } from "../services/creatorPlanEntitlement.js"
import { TALENT_TEMPLATE_VARIABLES } from "../lib/talentTemplateVars.js"

const currentUserId = (req: Request) => String((req.user as any)?._id || "")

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
    body: String(template.body || ""), createdAt: template.createdAt, updatedAt: template.updatedAt,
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
    if (id && !mongoose.isValidObjectId(id)) return res.status(400).json({ error: "invalid_template_id" })
    if (name.length < 2 || name.length > 80) return res.status(400).json({ error: "invalid_template_name" })
    if (type === "initial" && !subject || subject.length > 500) return res.status(400).json({ error: "invalid_template_subject" })
    if (!body || body.length > 50000) return res.status(400).json({ error: "invalid_template_body" })

    const signatureKeyBase = name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48) || "signature"
    let signatureKey = ""
    if (type === "signature") {
      signatureKey = signatureKeyBase
      let suffix = 2
      while (await TalentTemplate.exists({ managerUserId, type: "signature", signatureKey, ...(id ? { _id: { $ne: id } } : {}) })) signatureKey = `${signatureKeyBase.slice(0, 44)}_${suffix++}`
    }

    if (id) {
      const updated = await TalentTemplate.findOneAndUpdate(
        { _id: id, managerUserId }, { $set: { name, type, signatureKey, subject: type === "initial" ? subject : "", body } }, { new: true, runValidators: true },
      ).lean()
      if (!updated) return res.status(404).json({ error: "talent_template_not_found" })
      return res.json({ ok: true, template: serialize(updated) })
    }
    const created = await TalentTemplate.create({ managerUserId, name, type, signatureKey, subject: type === "initial" ? subject : "", body })
    return res.status(201).json({ ok: true, template: serialize(created) })
  } catch (error) {
    console.error("[talent/templates] save failed:", error)
    return res.status(500).json({ error: "could_not_save_talent_template" })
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
