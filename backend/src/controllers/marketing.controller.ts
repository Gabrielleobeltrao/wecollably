import { Request, Response } from "express"
import mongoose from "mongoose"
import { User } from "../models/user.js"
import { MarketingCampaign, MarketingSend, EmailTrigger } from "../models/marketing.js"
import { countRecipients, dispatchCampaign, dispatchTrigger } from "../services/marketingMailer.js"

function getUserId(req: Request): string | null {
  const u = (req as any).user
  return u?._id ? String(u._id) : null
}

function serializeCampaign(c: any) {
  return {
    id:           String(c._id),
    name:         c.name,
    subject:      c.subject,
    html:         c.html,
    filter:       c.filter,
    status:       c.status,
    scheduledAt:  c.scheduledAt,
    sentAt:       c.sentAt,
    stats:        c.stats,
    createdAt:    c.createdAt,
    updatedAt:    c.updatedAt,
  }
}

function serializeTrigger(t: any) {
  return {
    id:        String(t._id),
    name:      t.name,
    subject:   t.subject,
    html:      t.html,
    condition: t.condition,
    filter:    t.filter,
    isActive:  t.isActive,
    stats:     t.stats,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  }
}

// =============================================================================
// CAMPAIGNS
// =============================================================================

/** GET /admin/marketing/campaigns — lista todas, ordem desc por updatedAt */
export async function listCampaigns(_req: Request, res: Response) {
  try {
    const items = await MarketingCampaign.find().sort({ updatedAt: -1 }).limit(200).lean()
    return res.json({ data: items.map(serializeCampaign) })
  } catch {
    return res.status(500).json({ error: "failed_to_list" })
  }
}

/** POST /admin/marketing/campaigns — cria draft ou agendada */
export async function createCampaign(req: Request, res: Response) {
  try {
    const userId = getUserId(req)
    if (!userId) return res.status(401).json({ error: "unauthorized" })

    const { name, subject, html, filter, scheduledAt, sendNow } = req.body || {}
    if (!name || !subject || !html) {
      return res.status(400).json({ error: "missing_fields", required: ["name", "subject", "html"] })
    }
    const status = sendNow ? "scheduled" : (scheduledAt ? "scheduled" : "draft")
    const doc = await MarketingCampaign.create({
      name: String(name).trim(),
      subject: String(subject).trim(),
      html: String(html),
      filter: filter || {},
      status,
      scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
      createdBy: new mongoose.Types.ObjectId(userId),
    })
    // sendNow=true → dispatch imediato em background (não bloqueia response)
    if (sendNow) {
      dispatchCampaign(doc._id).catch((e) => console.error("[marketing] dispatch failed:", e))
    }
    return res.status(201).json({ data: serializeCampaign(doc.toObject()) })
  } catch (e: any) {
    console.error("[marketing] create failed:", e)
    return res.status(500).json({ error: "failed_to_create" })
  }
}

/** PATCH /admin/marketing/campaigns/:id — edita draft ou scheduled */
export async function updateCampaign(req: Request, res: Response) {
  try {
    const doc: any = await MarketingCampaign.findById(req.params.id)
    if (!doc) return res.status(404).json({ error: "not_found" })
    if (!["draft", "scheduled"].includes(doc.status)) {
      return res.status(400).json({ error: `cannot_edit_${doc.status}` })
    }
    const { name, subject, html, filter, scheduledAt } = req.body || {}
    if (typeof name === "string")    doc.name = name.trim()
    if (typeof subject === "string") doc.subject = subject.trim()
    if (typeof html === "string")    doc.html = html
    if (filter && typeof filter === "object") doc.filter = filter
    if (scheduledAt !== undefined) {
      doc.scheduledAt = scheduledAt ? new Date(scheduledAt) : null
      doc.status = scheduledAt ? "scheduled" : "draft"
    }
    await doc.save()
    return res.json({ data: serializeCampaign(doc.toObject()) })
  } catch (e: any) {
    console.error("[marketing] update failed:", e)
    return res.status(500).json({ error: "failed_to_update" })
  }
}

/** POST /admin/marketing/campaigns/:id/send — dispara imediato */
export async function sendCampaign(req: Request, res: Response) {
  try {
    const id = req.params.id
    const doc: any = await MarketingCampaign.findById(id).lean()
    if (!doc) return res.status(404).json({ error: "not_found" })
    if (!["draft", "scheduled"].includes(doc.status)) {
      return res.status(400).json({ error: `cannot_send_${doc.status}` })
    }
    // Dispatch em background
    dispatchCampaign(id).catch((e) => console.error("[marketing] dispatch failed:", e))
    return res.json({ ok: true, message: "dispatching" })
  } catch {
    return res.status(500).json({ error: "failed_to_send" })
  }
}

/** DELETE /admin/marketing/campaigns/:id — cancela (só draft/scheduled) */
export async function deleteCampaign(req: Request, res: Response) {
  try {
    const doc: any = await MarketingCampaign.findById(req.params.id)
    if (!doc) return res.status(404).json({ error: "not_found" })
    if (!["draft", "scheduled"].includes(doc.status)) {
      // Sent campaigns ficam preservadas pro histórico, só marca cancelado
      // se ainda estiver não enviado.
      return res.status(400).json({ error: `cannot_delete_${doc.status}` })
    }
    doc.status = "canceled"
    await doc.save()
    return res.json({ ok: true })
  } catch {
    return res.status(500).json({ error: "failed_to_delete" })
  }
}

/** POST /admin/marketing/campaigns/preview — count recipients pro filter */
export async function previewRecipients(req: Request, res: Response) {
  try {
    const filter = req.body?.filter || {}
    const counts = await countRecipients(filter)
    return res.json({ data: counts })
  } catch {
    return res.status(500).json({ error: "failed_to_preview" })
  }
}

// =============================================================================
// TRIGGERS
// =============================================================================

export async function listTriggers(_req: Request, res: Response) {
  try {
    const items = await EmailTrigger.find().sort({ updatedAt: -1 }).limit(200).lean()
    return res.json({ data: items.map(serializeTrigger) })
  } catch {
    return res.status(500).json({ error: "failed_to_list" })
  }
}

export async function createTrigger(req: Request, res: Response) {
  try {
    const userId = getUserId(req)
    if (!userId) return res.status(401).json({ error: "unauthorized" })

    const { name, subject, html, condition, filter, isActive } = req.body || {}
    if (!name || !subject || !html || !condition?.type) {
      return res.status(400).json({ error: "missing_fields", required: ["name", "subject", "html", "condition.type"] })
    }
    const doc = await EmailTrigger.create({
      name: String(name).trim(),
      subject: String(subject).trim(),
      html: String(html),
      condition,
      filter: filter || {},
      isActive: !!isActive,
      createdBy: new mongoose.Types.ObjectId(userId),
    })
    return res.status(201).json({ data: serializeTrigger(doc.toObject()) })
  } catch (e: any) {
    console.error("[marketing] trigger create failed:", e)
    return res.status(500).json({ error: "failed_to_create" })
  }
}

export async function updateTrigger(req: Request, res: Response) {
  try {
    const doc: any = await EmailTrigger.findById(req.params.id)
    if (!doc) return res.status(404).json({ error: "not_found" })
    const { name, subject, html, condition, filter, isActive } = req.body || {}
    if (typeof name === "string")    doc.name = name.trim()
    if (typeof subject === "string") doc.subject = subject.trim()
    if (typeof html === "string")    doc.html = html
    if (condition && typeof condition === "object") doc.condition = { ...doc.condition, ...condition }
    if (filter && typeof filter === "object") doc.filter = filter
    if (typeof isActive === "boolean") doc.isActive = isActive
    await doc.save()
    return res.json({ data: serializeTrigger(doc.toObject()) })
  } catch {
    return res.status(500).json({ error: "failed_to_update" })
  }
}

export async function deleteTrigger(req: Request, res: Response) {
  try {
    const r = await EmailTrigger.deleteOne({ _id: req.params.id })
    if (r.deletedCount === 0) return res.status(404).json({ error: "not_found" })
    return res.json({ ok: true })
  } catch {
    return res.status(500).json({ error: "failed_to_delete" })
  }
}

export async function runTrigger(req: Request, res: Response) {
  try {
    const r = await dispatchTrigger(req.params.id)
    return res.json({ ok: true, ...r })
  } catch (e: any) {
    return res.status(400).json({ error: e?.message || "failed_to_run" })
  }
}

// =============================================================================
// PUBLIC UNSUBSCRIBE
// =============================================================================

/**
 * GET /unsub?token=<token>
 * Public endpoint — sem auth, identificado pelo unsubscribeToken do user.
 * Sets marketingEmailsOptOut=true + retorna landing page HTML simples.
 */
export async function unsubscribe(req: Request, res: Response) {
  const token = String(req.query.token || "").trim()
  if (!token) return res.status(400).send(landingHtml({ ok: false, message: "Missing token" }))
  try {
    const u: any = await User.findOne({ unsubscribeToken: token }).select("email marketingEmailsOptOut").lean()
    if (!u) return res.status(404).send(landingHtml({ ok: false, message: "Unknown token" }))
    if (!u.marketingEmailsOptOut) {
      await User.updateOne({ _id: u._id }, { $set: { marketingEmailsOptOut: true } })
      // Conta o unsubscribe na campanha mais recente desse user (best-effort)
      await MarketingSend.updateMany(
        { userId: u._id, unsubscribedAt: null },
        { $set: { unsubscribedAt: new Date() } },
      )
    }
    return res.status(200).send(landingHtml({ ok: true, email: u.email }))
  } catch (e: any) {
    console.error("[unsub] failed:", e)
    return res.status(500).send(landingHtml({ ok: false, message: "Server error" }))
  }
}

function landingHtml({ ok, email, message }: { ok: boolean; email?: string; message?: string }) {
  return `<!doctype html>
<html lang="en"><head>
  <meta charset="utf-8" />
  <title>Unsubscribed — WeCollably</title>
  <meta name="viewport" content="width=device-width,initial-scale=1" />
</head>
<body style="margin:0;padding:40px 16px;background:#f8f9fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:480px;margin:0 auto;background:#fff;border:1px solid #e6e8ec;border-radius:24px;padding:32px;text-align:center;">
    <h1 style="font-size:28px;font-weight:800;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);background-clip:text;-webkit-background-clip:text;color:transparent;-webkit-text-fill-color:transparent;margin:0 0 12px;">WeCollably</h1>
    ${ok ? `
      <h2 style="font-size:18px;color:#2f2b54;margin:16px 0 8px;">You're unsubscribed</h2>
      <p style="font-size:14px;color:#64748b;line-height:1.6;margin:0;">
        ${email ? `<strong style="color:#2f2b54;">${email}</strong> won't receive marketing emails anymore. ` : ""}
        Transactional emails (verification, password resets, brand replies) keep working.
      </p>
    ` : `
      <h2 style="font-size:18px;color:#bf2d99;margin:16px 0 8px;">Something went wrong</h2>
      <p style="font-size:14px;color:#64748b;line-height:1.6;margin:0;">${message || "Try the unsubscribe link from your most recent email."}</p>
    `}
  </div>
</body></html>`
}
