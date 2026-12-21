import { Request, Response } from "express"
import { adminWindowStart } from "../lib/adminDateRange.js"
import mongoose from "mongoose"
import { User } from "../models/user.js"
import { MarketingCampaign, MarketingSend, EmailTrigger, MarketingTemplate } from "../models/marketing.js"
import { countRecipients, dispatchCampaign, dispatchTrigger, validateRecipientFilter } from "../services/marketingMailer.js"
import { getNoReplyAddress, resolveAdminSenderAddress } from "../services/adminEmail.js"
import { AiTeamExecution } from "../models/aiTeamExecution.js"
import { estimateAiModelCostUsd } from "../services/aiModelCosts.js"
import {
  generateMarketingTemplate,
  MKT_TONE_VALUES, MKT_LENGTH_VALUES, MKT_LANGUAGE_VALUES,
  type MktTone, type MktLength, type MktLanguage,
} from "../services/marketingAiGenerator.js"

function getUserId(req: Request): string | null {
  const u = (req as any).user
  return u?._id ? String(u._id) : null
}

function senderErrorResponse(res: Response, error: any) {
  const code = String(error?.message || "")
  if (code === "invalid_sender_address" || code === "sender_address_not_registered") {
    return res.status(400).json({ error: code })
  }
  if (code === "MAIL_FROM_DOMAIN not configured") {
    return res.status(503).json({ error: "MAIL_FROM_DOMAIN_not_configured" })
  }
  return null
}

const MAX_INLINE_TARGETED_CAMPAIGN_SEND = 10

function parseExcludedUserIds(value: unknown): string[] | null {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.some((id) => typeof id !== "string" || !mongoose.isValidObjectId(id))) return null
  return [...new Set(value as string[])]
}

function hasSmallExplicitAudience(filter: any): boolean {
  return Array.isArray(filter?.emails)
    && filter.emails.length > 0
    && filter.emails.length <= MAX_INLINE_TARGETED_CAMPAIGN_SEND
}

function serializeCampaign(c: any) {
  return {
    id:           String(c._id),
    name:         c.name,
    subject:      c.subject,
    html:         c.html,
    senderAddress: c.senderAddress || getNoReplyAddress(),
    filter:       c.filter,
    includeWeCollabInbox: c.includeWeCollabInbox === true,
    excludedUserIds: Array.isArray(c.excludedUserIds) ? c.excludedUserIds.map(String) : [],
    status:       c.status,
    deliveryMode:       c.deliveryMode || "absolute",
    scheduledAt:        c.scheduledAt,
    scheduledLocalDate: c.scheduledLocalDate || null,
    scheduledLocalHour: c.scheduledLocalHour ?? null,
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
    senderAddress: t.senderAddress || getNoReplyAddress(),
    condition: t.condition,
    filter:    t.filter,
    isActive:  t.isActive,
    isSystem:  !!t.isSystem,
    sendAtHour: t.sendAtHour ?? null,
    sendAtMode: t.sendAtMode || "scheduler",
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

    const { name, subject, html, filter, scheduledAt, sendNow, deliveryMode, scheduledLocalDate, scheduledLocalHour, senderAddress, includeWeCollabInbox, excludedUserIds: rawExcludedUserIds } = req.body || {}
    if (!name || !subject || !html) {
      return res.status(400).json({ error: "missing_fields", required: ["name", "subject", "html"] })
    }
    const filterError = validateRecipientFilter(filter || {})
    if (filterError) return res.status(400).json({ error: filterError })
    const excludedUserIds = parseExcludedUserIds(rawExcludedUserIds)
    if (!excludedUserIds) return res.status(400).json({ error: "invalid_excluded_user_ids" })
    const resolvedSender = await resolveAdminSenderAddress(senderAddress)
    const mode = deliveryMode === "user_local" ? "user_local" : "absolute"
    // Decide se está agendado dependendo do modo
    let isScheduled = false
    if (mode === "absolute" && scheduledAt) isScheduled = true
    if (mode === "user_local" && scheduledLocalDate && scheduledLocalHour !== undefined && scheduledLocalHour !== null) isScheduled = true
    const status = sendNow ? "scheduled" : (isScheduled ? "scheduled" : "draft")
    const doc = await MarketingCampaign.create({
      name: String(name).trim(),
      subject: String(subject).trim(),
      html: String(html),
      senderAddress: resolvedSender,
      filter: filter || {},
      includeWeCollabInbox: includeWeCollabInbox === true,
      excludedUserIds: excludedUserIds.map((id) => new mongoose.Types.ObjectId(id)),
      status,
      deliveryMode: mode,
      scheduledAt:        mode === "absolute"   && scheduledAt ? new Date(scheduledAt) : null,
      scheduledLocalDate: mode === "user_local" ? (scheduledLocalDate || null) : null,
      scheduledLocalHour: mode === "user_local" && scheduledLocalHour != null ? Number(scheduledLocalHour) : null,
      createdBy: new mongoose.Types.ObjectId(userId),
    })
    let dispatch: Awaited<ReturnType<typeof dispatchCampaign>> | undefined
    let dispatchError: string | undefined
    const dispatching = !!sendNow && !hasSmallExplicitAudience(filter)
    if (sendNow && hasSmallExplicitAudience(filter)) {
      try {
        dispatch = await dispatchCampaign(doc._id)
      } catch (e: any) {
        dispatchError = String(e?.message || "dispatch_failed")
        console.error("[marketing] targeted dispatch failed:", e)
        await MarketingCampaign.updateOne(
          { _id: doc._id, status: { $in: ["scheduled", "sending"] } },
          { $set: { status: "draft", scheduledAt: null, scheduledLocalDate: null, scheduledLocalHour: null } },
        )
      }
    } else if (sendNow) {
      dispatchCampaign(doc._id).catch((e) => console.error("[marketing] dispatch failed:", e))
    }
    const fresh = await MarketingCampaign.findById(doc._id).lean()
    return res.status(201).json({
      data: serializeCampaign(fresh || doc.toObject()),
      ...(dispatch ? { dispatch } : {}),
      ...(dispatchError ? { dispatchError } : {}),
      ...(dispatching ? { dispatching: true } : {}),
    })
  } catch (e: any) {
    const senderError = senderErrorResponse(res, e)
    if (senderError) return senderError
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
    const { name, subject, html, filter, scheduledAt, deliveryMode, scheduledLocalDate, scheduledLocalHour, senderAddress, includeWeCollabInbox, excludedUserIds: rawExcludedUserIds } = req.body || {}
    if (filter !== undefined) {
      const filterError = validateRecipientFilter(filter)
      if (filterError) return res.status(400).json({ error: filterError })
    }
    if (rawExcludedUserIds !== undefined) {
      const excludedUserIds = parseExcludedUserIds(rawExcludedUserIds)
      if (!excludedUserIds) return res.status(400).json({ error: "invalid_excluded_user_ids" })
      doc.excludedUserIds = excludedUserIds.map((id) => new mongoose.Types.ObjectId(id))
    }
    if (typeof name === "string")    doc.name = name.trim()
    if (typeof subject === "string") doc.subject = subject.trim()
    if (typeof html === "string")    doc.html = html
    if (senderAddress !== undefined) doc.senderAddress = await resolveAdminSenderAddress(senderAddress)
    if (filter && typeof filter === "object") doc.filter = filter
    if (typeof includeWeCollabInbox === "boolean") doc.includeWeCollabInbox = includeWeCollabInbox
    if (deliveryMode === "absolute" || deliveryMode === "user_local") doc.deliveryMode = deliveryMode
    if (scheduledAt !== undefined) {
      doc.scheduledAt = scheduledAt ? new Date(scheduledAt) : null
    }
    if (scheduledLocalDate !== undefined) doc.scheduledLocalDate = scheduledLocalDate || null
    if (scheduledLocalHour !== undefined) doc.scheduledLocalHour = scheduledLocalHour === null ? null : Number(scheduledLocalHour)
    // Status: draft se não tem nada agendado, scheduled se sim (no modo dele)
    const mode = doc.deliveryMode || "absolute"
    const hasSchedule = mode === "absolute"
      ? !!doc.scheduledAt
      : !!(doc.scheduledLocalDate && doc.scheduledLocalHour != null)
    doc.status = hasSchedule ? "scheduled" : "draft"
    await doc.save()
    return res.json({ data: serializeCampaign(doc.toObject()) })
  } catch (e: any) {
    const senderError = senderErrorResponse(res, e)
    if (senderError) return senderError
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
    const retryableFailures = doc.status === "sent"
      ? await MarketingSend.countDocuments({ campaignId: doc._id, providerMsgId: { $in: [null, ""] }, error: { $ne: null } })
      : 0
    if (!["draft", "scheduled"].includes(doc.status) && retryableFailures === 0) {
      return res.status(400).json({ error: `cannot_send_${doc.status}` })
    }
    if (hasSmallExplicitAudience(doc.filter)) {
      try {
        const dispatch = await dispatchCampaign(id)
        return res.json({ ok: true, dispatching: false, dispatch })
      } catch (e: any) {
        const senderError = senderErrorResponse(res, e)
        if (senderError) return senderError
        console.error("[marketing] targeted dispatch failed:", e)
        return res.status(502).json({ error: String(e?.message || "dispatch_failed") })
      }
    }
    dispatchCampaign(id).catch((e) => console.error("[marketing] dispatch failed:", e))
    return res.json({ ok: true, dispatching: true, message: "dispatching" })
  } catch (e: any) {
    console.error("[marketing] send failed:", e)
    return res.status(500).json({ error: String(e?.message || "failed_to_send") })
  }
}

/** DELETE /admin/marketing/campaigns/:id — apaga de verdade. Bloqueado pra
 *  "sending" pra não criar race condition com o dispatcher rodando. Pra qualquer
 *  outro status (draft/scheduled/sent/canceled) deleta o doc + os MarketingSends
 *  associados (senão ficam órfãos sem referência válida). */
export async function deleteCampaign(req: Request, res: Response) {
  try {
    const doc: any = await MarketingCampaign.findById(req.params.id)
    if (!doc) return res.status(404).json({ error: "not_found" })
    if (doc.status === "sending") {
      return res.status(400).json({ error: "cannot_delete_while_sending" })
    }
    await Promise.all([
      MarketingSend.deleteMany({ campaignId: doc._id }),
      MarketingCampaign.deleteOne({ _id: doc._id }),
    ])
    return res.json({ ok: true })
  } catch (e) {
    console.error("[marketing] delete failed:", e)
    return res.status(500).json({ error: "failed_to_delete" })
  }
}

/** POST /admin/marketing/campaigns/:id/cancel — soft-delete: muda pra "canceled".
 *  Só pra "draft"/"scheduled" (sent já saiu; canceled já tá). Preserva o doc
 *  pra trilha de auditoria + bloqueia o scheduler de pegar. */
export async function cancelCampaign(req: Request, res: Response) {
  try {
    const doc: any = await MarketingCampaign.findById(req.params.id)
    if (!doc) return res.status(404).json({ error: "not_found" })
    if (!["draft", "scheduled"].includes(doc.status)) {
      return res.status(400).json({ error: `cannot_cancel_${doc.status}` })
    }
    doc.status = "canceled"
    await doc.save()
    return res.json({ data: serializeCampaign(doc.toObject()) })
  } catch (e) {
    console.error("[marketing] cancel failed:", e)
    return res.status(500).json({ error: "failed_to_cancel" })
  }
}

/** POST /admin/marketing/campaigns/:id/restore — reativa uma "canceled".
 *  Decide o status alvo:
 *    - Schedule no passado ou ausente → "draft" (admin precisa re-agendar).
 *    - Schedule futuro válido        → "scheduled" (scheduler vai pegar de novo).
 *  Stats antigas ficam zeradas (já são zero em canceled — nunca foi enviada). */
export async function restoreCampaign(req: Request, res: Response) {
  try {
    const doc: any = await MarketingCampaign.findById(req.params.id)
    if (!doc) return res.status(404).json({ error: "not_found" })
    if (doc.status !== "canceled") {
      return res.status(400).json({ error: `cannot_restore_${doc.status}` })
    }
    // Reavalia se o schedule ainda faz sentido (não está no passado)
    const now = new Date()
    const mode = doc.deliveryMode || "absolute"
    let hasFutureSchedule = false
    if (mode === "absolute") {
      hasFutureSchedule = !!doc.scheduledAt && new Date(doc.scheduledAt) > now
    } else {
      // user_local: usa scheduledLocalDate como referência mais simples (sem
      // converter TZ — boa o bastante pra decidir "ainda vale ou já passou").
      if (doc.scheduledLocalDate && doc.scheduledLocalHour != null) {
        const [y, m, d] = String(doc.scheduledLocalDate).split("-").map(Number)
        const ref = new Date(y, (m || 1) - 1, d || 1, doc.scheduledLocalHour, 0, 0)
        hasFutureSchedule = ref > now
      }
    }
    doc.status = hasFutureSchedule ? "scheduled" : "draft"
    // Se o schedule já passou, limpa pra evitar campos contraditórios no draft
    if (!hasFutureSchedule) {
      doc.scheduledAt = null
      doc.scheduledLocalDate = null
      doc.scheduledLocalHour = null
    }
    await doc.save()
    return res.json({ data: serializeCampaign(doc.toObject()) })
  } catch (e) {
    console.error("[marketing] restore failed:", e)
    return res.status(500).json({ error: "failed_to_restore" })
  }
}

/** POST /admin/marketing/campaigns/preview — count recipients pro filter */
export async function previewRecipients(req: Request, res: Response) {
  try {
    const filter = req.body?.filter || {}
    const filterError = validateRecipientFilter(filter)
    if (filterError) return res.status(400).json({ error: filterError })
    const excludedUserIds = parseExcludedUserIds(req.body?.excludedUserIds)
    if (!excludedUserIds) return res.status(400).json({ error: "invalid_excluded_user_ids" })
    const counts = await countRecipients(filter, {
      includeWeCollabInbox: req.body?.includeWeCollabInbox === true,
      excludedUserIds,
      page: Number(req.body?.page) || 1,
      search: typeof req.body?.search === "string" ? req.body.search : "",
    })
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

    const { name, subject, html, condition, filter, isActive, sendAtHour, sendAtMode, senderAddress } = req.body || {}
    if (!name || !subject || !html || !condition?.type) {
      return res.status(400).json({ error: "missing_fields", required: ["name", "subject", "html", "condition.type"] })
    }
    const filterError = validateRecipientFilter(filter || {})
    if (filterError) return res.status(400).json({ error: filterError })
    const resolvedSender = await resolveAdminSenderAddress(senderAddress)
    let hour: number | null = null
    if (sendAtHour !== null && sendAtHour !== undefined && sendAtHour !== "") {
      const h = Number(sendAtHour)
      if (!Number.isFinite(h) || h < 0 || h > 23) {
        return res.status(400).json({ error: "invalid_send_hour" })
      }
      hour = Math.floor(h)
    }
    const mode = sendAtMode === "user_local" ? "user_local" : "scheduler"
    const doc = await EmailTrigger.create({
      name: String(name).trim(),
      subject: String(subject).trim(),
      html: String(html),
      senderAddress: resolvedSender,
      condition,
      filter: filter || {},
      isActive: !!isActive,
      sendAtHour: hour,
      sendAtMode: mode,
      createdBy: new mongoose.Types.ObjectId(userId),
    })
    return res.status(201).json({ data: serializeTrigger(doc.toObject()) })
  } catch (e: any) {
    const senderError = senderErrorResponse(res, e)
    if (senderError) return senderError
    console.error("[marketing] trigger create failed:", e)
    return res.status(500).json({ error: "failed_to_create" })
  }
}

export async function updateTrigger(req: Request, res: Response) {
  try {
    const doc: any = await EmailTrigger.findById(req.params.id)
    if (!doc) return res.status(404).json({ error: "not_found" })
    const { name, subject, html, condition, filter, isActive, sendAtHour, sendAtMode, senderAddress } = req.body || {}
    if (filter !== undefined) {
      const filterError = validateRecipientFilter(filter)
      if (filterError) return res.status(400).json({ error: filterError })
    }
    if (typeof name === "string")    doc.name = name.trim()
    if (typeof subject === "string") doc.subject = subject.trim()
    if (typeof html === "string")    doc.html = html
    if (senderAddress !== undefined) {
      if (doc.isSystem) return res.status(400).json({ error: "cannot_change_system_sender" })
      doc.senderAddress = await resolveAdminSenderAddress(senderAddress)
    }
    // System triggers: condição é parte do contrato com o app (auth.ts referencia
    // por type). Bloquear edição evita alguém quebrar verify/reset acidentalmente.
    if (!doc.isSystem && condition && typeof condition === "object") doc.condition = { ...doc.condition, ...condition }
    if (!doc.isSystem && filter && typeof filter === "object") doc.filter = filter
    if (typeof isActive === "boolean") doc.isActive = isActive
    if (sendAtHour !== undefined) {
      if (sendAtHour === null || sendAtHour === "") {
        doc.sendAtHour = null
      } else {
        const h = Number(sendAtHour)
        if (!Number.isFinite(h) || h < 0 || h > 23) return res.status(400).json({ error: "invalid_send_hour" })
        doc.sendAtHour = Math.floor(h)
      }
    }
    if (sendAtMode === "scheduler" || sendAtMode === "user_local") doc.sendAtMode = sendAtMode
    await doc.save()
    return res.json({ data: serializeTrigger(doc.toObject()) })
  } catch (e: any) {
    const senderError = senderErrorResponse(res, e)
    if (senderError) return senderError
    return res.status(500).json({ error: "failed_to_update" })
  }
}

export async function deleteTrigger(req: Request, res: Response) {
  try {
    const id = req.params.id
    // System triggers nunca podem ser apagados — auth.ts depende de existirem.
    const doc: any = await EmailTrigger.findById(id).select("isSystem").lean()
    if (!doc) return res.status(404).json({ error: "not_found" })
    if (doc.isSystem) return res.status(400).json({ error: "cannot_delete_system_trigger" })
    // Apaga junto os MarketingSends do trigger pra não deixar órfão.
    const [sendsRes, trigRes] = await Promise.all([
      MarketingSend.deleteMany({ triggerId: id }),
      EmailTrigger.deleteOne({ _id: id }),
    ])
    return res.json({ ok: true, deletedSends: sendsRes.deletedCount, ...trigRes })
  } catch (e) {
    console.error("[marketing] trigger delete failed:", e)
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
// TEMPLATES (reusable bodies for broadcasts/triggers)
// =============================================================================
function serializeTemplate(t: any) {
  return {
    id:        String(t._id),
    name:      t.name,
    subject:   t.subject,
    html:      t.html,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  }
}

export async function listTemplates(_req: Request, res: Response) {
  try {
    const items = await MarketingTemplate.find().sort({ updatedAt: -1 }).limit(200).lean()
    return res.json({ data: items.map(serializeTemplate) })
  } catch {
    return res.status(500).json({ error: "failed_to_list" })
  }
}

export async function createTemplate(req: Request, res: Response) {
  try {
    const userId = getUserId(req)
    if (!userId) return res.status(401).json({ error: "unauthorized" })
    const { name, subject, html } = req.body || {}
    if (!name || !subject || !html) {
      return res.status(400).json({ error: "missing_fields", required: ["name", "subject", "html"] })
    }
    const doc = await MarketingTemplate.create({
      name: String(name).trim(),
      subject: String(subject).trim(),
      html: String(html),
      createdBy: new mongoose.Types.ObjectId(userId),
    })
    return res.status(201).json({ data: serializeTemplate(doc.toObject()) })
  } catch (e: any) {
    console.error("[marketing] template create failed:", e)
    return res.status(500).json({ error: "failed_to_create" })
  }
}

export async function updateTemplate(req: Request, res: Response) {
  try {
    const doc: any = await MarketingTemplate.findById(req.params.id)
    if (!doc) return res.status(404).json({ error: "not_found" })
    const { name, subject, html } = req.body || {}
    if (typeof name === "string")    doc.name = name.trim()
    if (typeof subject === "string") doc.subject = subject.trim()
    if (typeof html === "string")    doc.html = html
    await doc.save()
    return res.json({ data: serializeTemplate(doc.toObject()) })
  } catch {
    return res.status(500).json({ error: "failed_to_update" })
  }
}

/** POST /admin/marketing/templates/ai-generate
 *  Body: { prompt, tone?, length?, language? }
 *  Não persiste — devolve { name, subject, html } pra UI popular.
 *  Não cobra créditos do user (admin tooling). */
export async function aiGenerateMarketingTemplate(req: Request, res: Response) {
  try {
    const apiKey = process.env.OPENAI_API_KEY
    if (!apiKey) return res.status(503).json({ error: "ai_not_configured" })
    const body = req.body || {}
    const prompt = String(body.prompt || "").trim()
    if (prompt.length < 5)  return res.status(400).json({ error: "prompt_too_short", min: 5 })
    if (prompt.length > 800) return res.status(400).json({ error: "prompt_too_long",  max: 800 })
    const tone     = MKT_TONE_VALUES.includes(body.tone)         ? body.tone     as MktTone     : undefined
    const length   = MKT_LENGTH_VALUES.includes(body.length)     ? body.length   as MktLength   : undefined
    const language = MKT_LANGUAGE_VALUES.includes(body.language) ? body.language as MktLanguage : undefined
    const generationStartedAt = Date.now()
    const { template, agentId, model, usage } = await generateMarketingTemplate({ prompt, tone, length, language, apiKey })
    const adminUserId = getUserId(req)
    if (adminUserId && mongoose.isValidObjectId(adminUserId)) {
      const durationMs = Math.max(0, Date.now() - generationStartedAt)
      const estimatedCostUsd = estimateAiModelCostUsd(model, usage.promptTokens, usage.completionTokens)
      const now = new Date()
      AiTeamExecution.create({
        userId: new mongoose.Types.ObjectId(adminUserId),
        trigger: "event",
        status: "succeeded",
        intent: "platform_marketing_template_draft",
        requestSummary: "Admin requested a platform-to-creator marketing email draft.",
        resultSummary: "Returned an editable marketing email draft; no template or campaign was saved or sent.",
        planSnapshot: "admin",
        model,
        inputTokens: usage.promptTokens,
        outputTokens: usage.completionTokens,
        creditsCharged: 0,
        estimatedCostUsd,
        durationMs,
        steps: [{
          agentId,
          agentName: "Platform Marketing Writer",
          kind: "specialist",
          status: "succeeded",
          model,
          promptSummary: "Draft a platform-to-creator email from the admin's campaign goal and selected style options.",
          outputSummary: "Generated a reviewable subject and email-safe HTML draft. The admin remains responsible for saving and sending it.",
          durationMs,
          inputTokens: usage.promptTokens,
          outputTokens: usage.completionTokens,
          creditsCharged: 0,
          estimatedCostUsd,
        }],
        startedAt: new Date(now.getTime() - durationMs),
        createdAt: now,
        completedAt: now,
      }).catch((error) => console.error("[marketing.ai] execution log failed:", error?.name || "database_error"))
    }
    return res.json({ data: template })
  } catch (e: any) {
    const code = e?.message || "ai_failed"
    console.error("[marketing.ai] failed:", code, e?.detail || "")
    return res.status(500).json({ error: code })
  }
}

export async function deleteTemplate(req: Request, res: Response) {
  try {
    const r = await MarketingTemplate.deleteOne({ _id: req.params.id })
    if (r.deletedCount === 0) return res.status(404).json({ error: "not_found" })
    return res.json({ ok: true })
  } catch {
    return res.status(500).json({ error: "failed_to_delete" })
  }
}

// =============================================================================
// CAMPAIGN / TRIGGER DETAIL (com sends list pro dashboard)
// =============================================================================

/** Serializa um MarketingSend com info populada do user — usado em campaign
 *  detail E trigger detail. Mantém shapes idênticos pra UI reutilizar componente. */
function serializeSend(s: any) {
  const u = s.userId && typeof s.userId === "object" ? s.userId : null
  return {
    id:             String(s._id),
    email:          s.email,
    recipientType:  s.recipientType || "account_email",
    deliveryMethod: s.deliveryMethod || (String(s.providerMsgId || "").startsWith("internal:") ? "internal" : "resend"),
    userId:         u ? String(u._id) : (s.userId ? String(s.userId) : null),
    userName:       u ? `${u.firstName || ""} ${u.lastName || ""}`.trim() || null : null,
    userPlan:       u ? u.plan || null : null,
    userTimezone:   u ? u.timezone || null : null,
    userEmailVerified: u ? !!u.emailVerified : null,
    sentAt:         s.sentAt,
    firstOpenAt:    s.firstOpenAt,
    firstClickAt:   s.firstClickAt,
    clickCount:     s.clickCount || 0,
    clicks:         Array.isArray(s.clicks) ? s.clicks.map((c: any) => ({
      at:  c.at,
      url: c.url,
      ip:  c.ip || null,
      ua:  c.ua || null,
    })) : [],
    bouncedAt:      s.bouncedAt,
    unsubscribedAt: s.unsubscribedAt,
    providerMsgId:  s.providerMsgId || null,
    error:          s.error || null,
  }
}

/** GET /admin/marketing/campaigns/:id — detalhe + stats. NÃO retorna sends.
 *  Frontend carrega sends paginados via /campaigns/:id/sends. */
export async function getCampaignDetail(req: Request, res: Response) {
  try {
    const c: any = await MarketingCampaign.findById(req.params.id).lean()
    if (!c) return res.status(404).json({ error: "not_found" })

    // Recompute ao vivo dos counts (em caso de webhooks chegarem depois do envio)
    const sentFilter = { campaignId: c._id, providerMsgId: { $exists: true, $nin: [null, ""] } }
    const [opens, bounces, unsubs, clicks, resendSent, internalSent, wecollabInboxSent] = await Promise.all([
      MarketingSend.countDocuments({ campaignId: c._id, firstOpenAt: { $ne: null } }),
      MarketingSend.countDocuments({ campaignId: c._id, bouncedAt: { $ne: null } }),
      MarketingSend.countDocuments({ campaignId: c._id, unsubscribedAt: { $ne: null } }),
      MarketingSend.countDocuments({ campaignId: c._id, firstClickAt: { $ne: null } }),
      MarketingSend.countDocuments({ ...sentFilter, deliveryMethod: "resend" }),
      MarketingSend.countDocuments({ ...sentFilter, deliveryMethod: "internal" }),
      MarketingSend.countDocuments({ ...sentFilter, recipientType: "wecollab_inbox" }),
    ])

    return res.json({
      data: {
        ...serializeCampaign(c),
        // Sobrescreve stats com counts vivos (mais fresh que o snapshot ao final do send)
        stats: {
          ...c.stats,
          sent: resendSent + internalSent,
          opened: opens,
          bounced: bounces,
          unsubscribed: unsubs,
          clicked: clicks,
          resendSent,
          internalSent,
          wecollabInboxSent,
        },
      },
    })
  } catch (e) {
    console.error("[marketing] getCampaignDetail failed:", e)
    return res.status(500).json({ error: "failed_to_load" })
  }
}

/** GET /admin/marketing/campaigns/:id/sends — paginado + filtrável por status.
 *  Usado pelo SendsList do popup de detalhes. */
export async function listCampaignSends(req: Request, res: Response) {
  return listSendsByOwner(req, res, { campaignId: req.params.id })
}

/** GET /admin/marketing/triggers/:id/sends — paginado + filtrável por status. */
export async function listTriggerSends(req: Request, res: Response) {
  return listSendsByOwner(req, res, { triggerId: req.params.id })
}

/** Helper compartilhado: paginação + filtro por status pra sends de uma
 *  campanha ou trigger específico. */
async function listSendsByOwner(req: Request, res: Response, owner: { campaignId?: string; triggerId?: string }) {
  try {
    const limit  = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200)
    const skip   = Math.max(Number(req.query.skip) || 0, 0)
    const status = String(req.query.status || "")
    const q: any = { ...owner }
    if (status === "opened")  q.firstOpenAt    = { $ne: null }
    if (status === "clicked") q.firstClickAt   = { $ne: null }
    if (status === "bounced") q.bouncedAt      = { $ne: null }
    if (status === "unsub")   q.unsubscribedAt = { $ne: null }
    if (status === "error")   q.error          = { $ne: null }
    const [items, total] = await Promise.all([
      MarketingSend.find(q)
        .sort({ sentAt: -1 })
        .skip(skip)
        .limit(limit + 1)
        .populate({ path: "userId", select: "firstName lastName plan timezone emailVerified" })
        .lean(),
      skip === 0 ? MarketingSend.countDocuments(q) : Promise.resolve(undefined),
    ])
    const hasMore = items.length > limit
    const trimmed = hasMore ? items.slice(0, limit) : items
    return res.json({ data: trimmed.map(serializeSend), total, hasMore })
  } catch (e) {
    console.error("[marketing] listSendsByOwner failed:", e)
    return res.status(500).json({ error: "failed_to_load" })
  }
}

/** GET /admin/marketing/stats — agregados pro dashboard com filtro de tempo.
 *
 *  Query params (em ordem de prioridade):
 *    since  — ISO date (incluído na janela)
 *    until  — ISO date (incluído na janela). Default = now.
 *    days   — fallback se since/until ausentes. Default 30, max 365.
 *    source — campaign | trigger | all (default all)
 *
 *  Retorna:
 *    range:        { since, until, days }
 *    totals:       { sent, opened, clicked, bounced, unsub, openRate, clickRate }
 *    timeseries:   [{ date "YYYY-MM-DD", sent, opened, clicked, bounced }]
 *    bySource:     { campaign: { sent, opened, clicked }, trigger: { … } }
 *    byHour:       [{ hour 0-23, sent, opened }]
 *    byPlan:       [{ plan, sent, opened, clicked }]
 *    topUrls:      [{ url, clicks }]
 */
export async function getMarketingStats(req: Request, res: Response) {
  try {
    const source = String(req.query.source || "all")
    // Resolve range: since/until têm prioridade. Limita janela a ~5 anos pra
    // evitar query catastrófica em coleções grandes. Conta com leap years
    // (366d/ano) + 1d de slack pra não rejeitar "5 anos atrás → hoje" do
    // botão "All time" do front.
    const MAX_WINDOW_MS = (5 * 366 + 2) * 86_400_000
    let since: Date, until: Date
    const sinceParam = String(req.query.since || "")
    const untilParam = String(req.query.until || "")
    const requestedWindow = String(req.query.window || "")
    const windowStart = adminWindowStart(requestedWindow)
    if (windowStart) {
      since = windowStart
      until = new Date()
    } else if (sinceParam) {
      const s = new Date(sinceParam)
      if (isNaN(s.getTime())) return res.status(400).json({ error: "invalid_since" })
      since = s
      until = untilParam ? new Date(untilParam) : new Date()
      if (isNaN(until.getTime())) return res.status(400).json({ error: "invalid_until" })
      if (until.getTime() - since.getTime() > MAX_WINDOW_MS) {
        return res.status(400).json({ error: "window_too_large", maxYears: 5 })
      }
      if (until < since) [since, until] = [until, since] // troca se vier invertido
    } else {
      const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365)
      until = new Date()
      since = new Date(until.getTime() - days * 86_400_000)
    }
    const days = Math.max(1, Math.ceil((until.getTime() - since.getTime()) / 86_400_000))

    const sourceFilter: any = {}
    if (source === "campaign") sourceFilter.campaignId = { $ne: null }
    if (source === "trigger")  sourceFilter.triggerId  = { $ne: null }

    const baseFilter: any = { ...sourceFilter, sentAt: { $gte: since, $lte: until } }

    // ===== Agregação principal: timeseries + totals =====
    const seriesAgg = await MarketingSend.aggregate([
      { $match: baseFilter },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$sentAt" } },
          sent:    { $sum: 1 },
          resendSent: { $sum: { $cond: [{ $and: [{ $eq: ["$deliveryMethod", "resend"] }, { $ne: ["$providerMsgId", null] }, { $ne: ["$providerMsgId", ""] }] }, 1, 0] } },
          internalSent: { $sum: { $cond: [{ $and: [{ $eq: ["$deliveryMethod", "internal"] }, { $ne: ["$providerMsgId", null] }, { $ne: ["$providerMsgId", ""] }] }, 1, 0] } },
          opened:  { $sum: { $cond: [{ $ne: ["$firstOpenAt", null] }, 1, 0] } },
          clicked: { $sum: { $cond: [{ $ne: ["$firstClickAt", null] }, 1, 0] } },
          bounced: { $sum: { $cond: [{ $ne: ["$bouncedAt", null] }, 1, 0] } },
          unsub:   { $sum: { $cond: [{ $ne: ["$unsubscribedAt", null] }, 1, 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ])
    // Preenche dias faltantes com zeros pra series ficar continua
    const seriesMap = new Map<string, any>()
    for (const row of seriesAgg) seriesMap.set(row._id, row)
    const timeseries: any[] = []
    const dayMs = 86_400_000
    for (let t = since.getTime(); t <= until.getTime(); t += dayMs) {
      const d = new Date(t).toISOString().slice(0, 10)
      const r = seriesMap.get(d)
      timeseries.push({ date: d, sent: r?.sent || 0, resendSent: r?.resendSent || 0, internalSent: r?.internalSent || 0, opened: r?.opened || 0, clicked: r?.clicked || 0, bounced: r?.bounced || 0 })
    }

    // ===== Totals (derivados do series pra evitar 2ª query) =====
    const totals = timeseries.reduce(
      (a, r) => ({ sent: a.sent + r.sent, resendSent: a.resendSent + r.resendSent, internalSent: a.internalSent + r.internalSent, opened: a.opened + r.opened, clicked: a.clicked + r.clicked, bounced: a.bounced + r.bounced }),
      { sent: 0, resendSent: 0, internalSent: 0, opened: 0, clicked: 0, bounced: 0 },
    )
    const unsubCount = await MarketingSend.countDocuments({ ...baseFilter, unsubscribedAt: { $ne: null } })
    const totalsFull = {
      ...totals,
      unsub: unsubCount,
      openRate:  totals.resendSent ? Math.round((totals.opened  / totals.resendSent) * 100) : 0,
      clickRate: totals.sent ? Math.round((totals.clicked / totals.sent) * 100) : 0,
    }

    // ===== bySource: campaign vs trigger =====
    const bySourceAgg = await MarketingSend.aggregate([
      { $match: { sentAt: { $gte: since, $lte: until } } },
      {
        $group: {
          _id: { $cond: [{ $ne: ["$campaignId", null] }, "campaign", "trigger"] },
          sent:    { $sum: 1 },
          resendSent: { $sum: { $cond: [{ $and: [{ $eq: ["$deliveryMethod", "resend"] }, { $ne: ["$providerMsgId", null] }, { $ne: ["$providerMsgId", ""] }] }, 1, 0] } },
          internalSent: { $sum: { $cond: [{ $and: [{ $eq: ["$deliveryMethod", "internal"] }, { $ne: ["$providerMsgId", null] }, { $ne: ["$providerMsgId", ""] }] }, 1, 0] } },
          opened:  { $sum: { $cond: [{ $ne: ["$firstOpenAt", null] }, 1, 0] } },
          clicked: { $sum: { $cond: [{ $ne: ["$firstClickAt", null] }, 1, 0] } },
        },
      },
    ])
    const bySource = {
      campaign: { sent: 0, resendSent: 0, internalSent: 0, opened: 0, clicked: 0 },
      trigger:  { sent: 0, resendSent: 0, internalSent: 0, opened: 0, clicked: 0 },
    } as any
    for (const r of bySourceAgg) bySource[r._id] = { sent: r.sent, resendSent: r.resendSent, internalSent: r.internalSent, opened: r.opened, clicked: r.clicked }

    // ===== byHour: distribuição de envio por hora do dia (UTC pra simplicidade) =====
    const byHourAgg = await MarketingSend.aggregate([
      { $match: baseFilter },
      {
        $group: {
          _id: { $hour: "$sentAt" },
          sent:   { $sum: 1 },
          resendSent: { $sum: { $cond: [{ $and: [{ $eq: ["$deliveryMethod", "resend"] }, { $ne: ["$providerMsgId", null] }, { $ne: ["$providerMsgId", ""] }] }, 1, 0] } },
          internalSent: { $sum: { $cond: [{ $and: [{ $eq: ["$deliveryMethod", "internal"] }, { $ne: ["$providerMsgId", null] }, { $ne: ["$providerMsgId", ""] }] }, 1, 0] } },
          opened: { $sum: { $cond: [{ $ne: ["$firstOpenAt", null] }, 1, 0] } },
        },
      },
    ])
    const byHour = Array.from({ length: 24 }, (_, h) => {
      const r = byHourAgg.find((x: any) => x._id === h)
      return { hour: h, sent: r?.sent || 0, resendSent: r?.resendSent || 0, internalSent: r?.internalSent || 0, opened: r?.opened || 0 }
    })

    // ===== byPlan: precisa de join com User =====
    const byPlanAgg = await MarketingSend.aggregate([
      { $match: baseFilter },
      {
        $lookup: {
          from: "users",
          localField: "userId",
          foreignField: "_id",
          as: "user",
        },
      },
      { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: { $ifNull: ["$user.plan", "unknown"] },
          sent:    { $sum: 1 },
          resendSent: { $sum: { $cond: [{ $and: [{ $eq: ["$deliveryMethod", "resend"] }, { $ne: ["$providerMsgId", null] }, { $ne: ["$providerMsgId", ""] }] }, 1, 0] } },
          internalSent: { $sum: { $cond: [{ $and: [{ $eq: ["$deliveryMethod", "internal"] }, { $ne: ["$providerMsgId", null] }, { $ne: ["$providerMsgId", ""] }] }, 1, 0] } },
          opened:  { $sum: { $cond: [{ $ne: ["$firstOpenAt", null] }, 1, 0] } },
          clicked: { $sum: { $cond: [{ $ne: ["$firstClickAt", null] }, 1, 0] } },
        },
      },
      { $sort: { sent: -1 } },
    ])
    const byPlan = byPlanAgg.map((r: any) => ({ plan: r._id, sent: r.sent, resendSent: r.resendSent, internalSent: r.internalSent, opened: r.opened, clicked: r.clicked }))

    // ===== Top URLs clicadas (unwind do array clicks[]) =====
    const topUrlsAgg = await MarketingSend.aggregate([
      { $match: { ...baseFilter, "clicks.0": { $exists: true } } },
      { $unwind: "$clicks" },
      { $match: { "clicks.at": { $gte: since, $lte: until } } },
      { $group: { _id: "$clicks.url", clicks: { $sum: 1 } } },
      { $sort: { clicks: -1 } },
      { $limit: 10 },
    ])
    const topUrls = topUrlsAgg.map((r: any) => ({ url: r._id, clicks: r.clicks }))

    return res.json({
      data: {
        range:      { since, until, days },
        totals:     totalsFull,
        timeseries,
        bySource,
        byHour,
        byPlan,
        topUrls,
      },
    })
  } catch (e) {
    console.error("[marketing] getStats failed:", e)
    return res.status(500).json({ error: "failed_to_load_stats" })
  }
}

/** GET /admin/marketing/sends — log agregado de TODOS os sends (broadcasts + triggers).
 *  Suporta paginação (limit/skip) e filtro por status (opened/clicked/bounced/etc).
 *  Usado pelo dashboard Overview pra "Latest activity" + log completo.
 *
 *  Query params:
 *    limit  — máx 200, default 50
 *    skip   — offset pra pagination
 *    status — opened | clicked | bounced | unsub | error  (filtra MarketingSends que satisfazem)
 *    source — campaign | trigger  (filtra por origem)
 */
export async function listAllMarketingSends(req: Request, res: Response) {
  try {
    const limit  = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200)
    const skip   = Math.max(Number(req.query.skip) || 0, 0)
    const status = String(req.query.status || "")
    const source = String(req.query.source || "")

    const q: any = {}
    if (status === "opened")  q.firstOpenAt    = { $ne: null }
    if (status === "clicked") q.firstClickAt   = { $ne: null }
    if (status === "bounced") q.bouncedAt      = { $ne: null }
    if (status === "unsub")   q.unsubscribedAt = { $ne: null }
    if (status === "error")   q.error          = { $ne: null }
    if (source === "campaign") q.campaignId = { $ne: null }
    if (source === "trigger")  q.triggerId  = { $ne: null }

    // +1 pra detectar hasMore sem countDocs adicional
    const itemsP = MarketingSend.find(q)
      .sort({ sentAt: -1 })
      .skip(skip)
      .limit(limit + 1)
      .populate({ path: "userId",     select: "firstName lastName plan timezone emailVerified" })
      .populate({ path: "campaignId", select: "name" })
      .populate({ path: "triggerId",  select: "name" })
      .lean()
    // countDocs só na primeira página (caro em coleções grandes)
    const totalP = skip === 0 ? MarketingSend.countDocuments(q) : Promise.resolve(undefined)

    const [itemsRaw, total] = await Promise.all([itemsP, totalP])
    const hasMore = itemsRaw.length > limit
    const items = hasMore ? itemsRaw.slice(0, limit) : itemsRaw

    return res.json({
      data: items.map((s: any) => {
        const u = s.userId && typeof s.userId === "object" ? s.userId : null
        const camp = s.campaignId && typeof s.campaignId === "object" ? s.campaignId : null
        const trig = s.triggerId  && typeof s.triggerId  === "object" ? s.triggerId  : null
        return {
          id:    String(s._id),
          email: s.email,
          recipientType: s.recipientType || "account_email",
          userId:   u ? String(u._id) : null,
          userName: u ? `${u.firstName || ""} ${u.lastName || ""}`.trim() || null : null,
          userPlan: u ? u.plan || null : null,
          source: camp ? { type: "campaign", id: String(camp._id), name: camp.name }
                : trig ? { type: "trigger",  id: String(trig._id), name: trig.name }
                : null,
          sentAt:         s.sentAt,
          firstOpenAt:    s.firstOpenAt,
          firstClickAt:   s.firstClickAt,
          clickCount:     s.clickCount || 0,
          bouncedAt:      s.bouncedAt,
          unsubscribedAt: s.unsubscribedAt,
          error:          s.error || null,
        }
      }),
      total,
      hasMore,
    })
  } catch (e) {
    console.error("[marketing] listAllSends failed:", e)
    return res.status(500).json({ error: "failed_to_list" })
  }
}

/** GET /admin/marketing/triggers/:id — detalhe + stats. NÃO retorna sends.
 *  Frontend carrega sends paginados via /triggers/:id/sends. */
export async function getTriggerDetail(req: Request, res: Response) {
  try {
    const t: any = await EmailTrigger.findById(req.params.id).lean()
    if (!t) return res.status(404).json({ error: "not_found" })

    const [opens, bounces, unsubs, clicks] = await Promise.all([
      MarketingSend.countDocuments({ triggerId: t._id, firstOpenAt: { $ne: null } }),
      MarketingSend.countDocuments({ triggerId: t._id, bouncedAt: { $ne: null } }),
      MarketingSend.countDocuments({ triggerId: t._id, unsubscribedAt: { $ne: null } }),
      MarketingSend.countDocuments({ triggerId: t._id, firstClickAt: { $ne: null } }),
    ])

    return res.json({
      data: {
        ...serializeTrigger(t),
        stats: {
          ...t.stats,
          totalOpened:  opens,
          totalClicked: clicks,
          totalBounced: bounces,
          totalUnsub:   unsubs,
        },
      },
    })
  } catch (e) {
    console.error("[marketing] getTriggerDetail failed:", e)
    return res.status(500).json({ error: "failed_to_load" })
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
