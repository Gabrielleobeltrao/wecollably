import { Request, Response } from "express"
import mongoose from "mongoose"
import { Campaign } from "../models/campaign.js"
import { Brand } from "../models/brand.js"
import { User, hasCampaigns } from "../models/user.js"
import { Conversation } from "../models/conversation.js"
import { getAiCreditsStatus } from "../services/aiCredits.js"
import { estimateAiEmailsLeft, AI_EMAIL_ESTIMATED_COST } from "../services/campaignAiEmail.js"

function getUserId(req: Request): string {
  return String((req as any).user?._id || "")
}

// ===== Sanitização do payload =====

const ALLOWED_STATUSES = ["draft", "active", "paused", "completed", "archived"] as const
type CampaignStatus = (typeof ALLOWED_STATUSES)[number]

type TemplateRule = { months: number[]; templateId: string; label: string }
function sanitizeTemplateRules(raw: any, validTemplateIds: Set<string>): TemplateRule[] {
  if (!Array.isArray(raw)) return []
  const out: TemplateRule[] = []
  for (const r of raw.slice(0, 12)) {  // máx 12 regras
    if (!r || typeof r !== "object") continue
    const tplId = String((r as any).templateId || "").trim()
    if (!tplId || !validTemplateIds.has(tplId)) continue
    const months = Array.isArray((r as any).months)
      ? (r as any).months
          .map((m: any) => Number(m))
          .filter((m: number) => Number.isFinite(m) && m >= 1 && m <= 12)
      : []
    out.push({
      months: Array.from(new Set(months)),
      templateId: tplId,
      label: String((r as any).label || "").trim().slice(0, 60),
    })
  }
  return out
}

type ReEngagementRule = { waitDays: number; templateId: string; label: string; onlyIfOpened: boolean }
function sanitizeReEngagementRules(raw: any, validTemplateIds: Set<string>): ReEngagementRule[] {
  if (!Array.isArray(raw)) return []
  const out: ReEngagementRule[] = []
  for (const r of raw.slice(0, 8)) {  // máx 8 steps de re-engagement
    if (!r || typeof r !== "object") continue
    const tplId = String((r as any).templateId || "").trim()
    if (!tplId || !validTemplateIds.has(tplId)) continue
    let wait = Number((r as any).waitDays)
    if (!Number.isFinite(wait)) continue
    wait = Math.max(7, Math.min(365, Math.floor(wait)))
    out.push({
      waitDays:     wait,
      templateId:   tplId,
      label:        String((r as any).label || "").trim().slice(0, 60),
      onlyIfOpened: !!(r as any).onlyIfOpened,
    })
  }
  // Ordena por waitDays asc — scheduler espera ordem ascendente pra processar
  out.sort((a, b) => a.waitDays - b.waitDays)
  return out
}

/**
 * @param aiMode  campanha escreve por IA — nesse caso não há templates de
 *                follow-up, e a quantidade vem de `steps`.
 */
function sanitizeFollowup(
  raw: any,
  aiMode = false,
): { enabled: boolean; delayDays: number; templateIds: string[]; steps: number } {
  if (!raw || typeof raw !== "object") {
    return { enabled: false, delayDays: 7, templateIds: [], steps: 0 }
  }
  const ids = Array.isArray(raw.templateIds)
    ? raw.templateIds.map((x: any) => String(x || "").trim()).filter(Boolean).slice(0, 3)
    : []
  let delay = Number(raw.delayDays)
  if (!Number.isFinite(delay)) delay = 7
  delay = Math.max(3, Math.min(30, Math.floor(delay)))

  // No modo template a quantidade É o número de templates — manter os dois em
  // sincronia evita divergência silenciosa entre o que foi escolhido e o que
  // é enviado.
  const rawSteps = Number(raw.steps)
  const steps = aiMode
    ? Math.max(0, Math.min(3, Number.isFinite(rawSteps) ? Math.floor(rawSteps) : 0))
    : ids.length

  return {
    enabled: !!raw.enabled && steps > 0,
    delayDays: delay,
    templateIds: ids,
    steps,
  }
}

// Sanitize do opened-no-reply: single template + delay 0-14d. Só "enabled"
// se templateId não-vazio (mesmo padrão do followup).
/**
 * aiGeneration — quando ligado, o dispatcher escreve cada email inicial via IA
 * em vez de renderizar a template. O prompt é o mesmo briefing livre do
 * BrandPopup (opcional: brandId + defaults do user já dão contexto).
 */
/**
 * Nome automático pra campanhas criadas sem nome. Só serve pra distinguir
 * campanhas arquivadas no histórico — a campanha ativa é sempre "a sua".
 * Ex: "Campaign · Jul 2026"
 */
function defaultCampaignName(): string {
  const now = new Date()
  const month = now.toLocaleString("en-US", { month: "short" })
  return `Campaign · ${month} ${now.getFullYear()}`
}

const AI_OPTION_FIELDS = ["tone", "length", "goal", "language", "format", "emoji"] as const

function sanitizeAiGeneration(raw: any): Record<string, any> {
  const empty: Record<string, any> = { enabled: false, prompt: "" }
  for (const f of AI_OPTION_FIELDS) empty[f] = ""
  if (!raw || typeof raw !== "object") return empty

  const out: Record<string, any> = {
    enabled: !!raw.enabled,
    prompt: String(raw.prompt || "").trim().slice(0, 800),
  }
  // Valores válidos são validados pelo gerador (que ignora o que não conhece);
  // aqui só limitamos tamanho pra não guardar lixo.
  for (const f of AI_OPTION_FIELDS) out[f] = String(raw[f] || "").trim().slice(0, 40)
  return out
}

/**
 * @param aiMode  campanha escreve por IA — o ONR não precisa de template,
 *                o corpo é gerado no momento do disparo.
 */
function sanitizeOpenedNoreply(
  raw: any,
  aiMode = false,
): { enabled: boolean; templateId: string; delayDays: number } {
  if (!raw || typeof raw !== "object") return { enabled: false, templateId: "", delayDays: 2 }
  const templateId = String(raw.templateId || "").trim()
  let delay = Number(raw.delayDays)
  if (!Number.isFinite(delay)) delay = 2
  delay = Math.max(0, Math.min(14, Math.floor(delay)))
  return {
    enabled: !!raw.enabled && (aiMode || !!templateId),
    templateId,
    delayDays: delay,
  }
}

function sanitizeSchedule(raw: any): {
  contactsPerWeek: number; startDate: Date; sendDays: number[];
  sendHourStart: number; sendHourEnd: number; loopCooldownDays: number;
} {
  const out: any = {
    contactsPerWeek: 5,
    startDate: new Date(),
    sendDays: [1, 2, 3, 4, 5],
    sendHourStart: 9,
    sendHourEnd: 18,
    loopCooldownDays: 30,
  }
  if (!raw || typeof raw !== "object") return out

  const cpw = Number(raw.contactsPerWeek)
  if (Number.isFinite(cpw)) out.contactsPerWeek = Math.max(1, Math.min(100, Math.floor(cpw)))

  if (raw.startDate) {
    const d = new Date(raw.startDate)
    if (!isNaN(+d)) out.startDate = d
  }

  if (Array.isArray(raw.sendDays)) {
    const days = raw.sendDays
      .map((d: any) => Number(d))
      .filter((d: number) => Number.isFinite(d) && d >= 0 && d <= 6)
    if (days.length > 0) out.sendDays = Array.from(new Set(days))
  }

  // Sending window — hard guards: 0-23 start, 1-24 end, end > start
  const hs = Number(raw.sendHourStart)
  if (Number.isFinite(hs)) out.sendHourStart = Math.max(0, Math.min(23, Math.floor(hs)))
  const he = Number(raw.sendHourEnd)
  if (Number.isFinite(he)) out.sendHourEnd = Math.max(1, Math.min(24, Math.floor(he)))
  if (out.sendHourEnd <= out.sendHourStart) out.sendHourEnd = Math.min(24, out.sendHourStart + 1)

  const lc = Number(raw.loopCooldownDays)
  if (Number.isFinite(lc)) out.loopCooldownDays = Math.max(7, Math.min(365, Math.floor(lc)))

  return out
}

/**
 * POST /campaigns
 * Body: { name, brandIds, initialTemplateId, followup, schedule, stops? }
 *
 * Cria como draft por default. Não dispara nada — só persiste.
 */
export async function createCampaign(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const body = req.body || {}
  const name = String(body.name || "").trim().slice(0, 120)
  // Nome é opcional; quando não vem do cliente, usa uma identificação por data.
  const finalName = name || defaultCampaignName()

  // No modo IA não há template: o dispatcher escreve cada email na hora.
  const aiGeneration = sanitizeAiGeneration(body.aiGeneration)
  const initialTemplateId = String(body.initialTemplateId || "").trim()
  if (!initialTemplateId && !aiGeneration.enabled) {
    return res.status(400).json({ error: "missing_initial_template" })
  }

  // Valida templates contra o user + plano libera campanha
  const user = await User.findById(userId).select({ templates: 1, plan: 1 }).lean() as any
  if (!user) return res.status(404).json({ error: "user_not_found" })
  if (!hasCampaigns(user.plan)) {
    return res.status(403).json({ error: "plan_locked", feature: "campaigns", requiredPlan: "max" })
  }

  const userTemplates: any[] = Array.isArray(user.templates) ? user.templates : []
  if (initialTemplateId) {
    const initialTpl = userTemplates.find((t) => String(t._id) === initialTemplateId)
    if (!initialTpl) return res.status(400).json({ error: "invalid_initial_template" })
  }

  const followup = sanitizeFollowup(body.followup, aiGeneration.enabled)
  const openedNoreply = sanitizeOpenedNoreply(body.openedNoreply, aiGeneration.enabled)
  // No modo IA não há templates de follow-up/ONR pra validar — o corpo de cada
  // email é gerado no disparo.
  if (!aiGeneration.enabled) {
    if (openedNoreply.enabled && !userTemplates.some((t) => String(t._id) === openedNoreply.templateId)) {
      return res.status(400).json({ error: "invalid_opened_noreply_template" })
    }
    if (followup.enabled) {
      const invalid = followup.templateIds.filter(
        (id) => !userTemplates.some((t) => String(t._id) === id),
      )
      if (invalid.length > 0) return res.status(400).json({ error: "invalid_followup_templates" })
    }
  }

  // Template rules + re-engagement (ambos opcionais)
  const validTemplateIdSet = new Set<string>(userTemplates.map((t) => String(t._id)))
  const templateRules     = sanitizeTemplateRules(body.templateRules, validTemplateIdSet)
  const reEngagementRules = sanitizeReEngagementRules(body.reEngagementRules, validTemplateIdSet)

  const schedule = sanitizeSchedule(body.schedule)
  const campaignQuotaPct = Number.isFinite(Number(body.campaignQuotaPct))
    ? Math.max(0.1, Math.min(1, Number(body.campaignQuotaPct)))
    : 0.8

  // brandIds — Brand é catálogo global (sem userId), só valida que os IDs
  // existem no DB e são ObjectIds válidos.
  const rawBrandIds = Array.isArray(body.brandIds) ? body.brandIds : []
  const brandObjIds: mongoose.Types.ObjectId[] = []
  for (const id of rawBrandIds.slice(0, 500)) {
    try { brandObjIds.push(new mongoose.Types.ObjectId(String(id))) } catch { /* skip invalid */ }
  }
  const ownedBrands = await Brand.find({ _id: { $in: brandObjIds } })
    .select({ _id: 1, emailList: 1 }).lean() as any[]
  const ownedIds = ownedBrands.map((b) => String(b._id))

  // Per-brand email selection. Default = todos os emails da brand quando
  // o creator não especifica explicitamente. Filtra emails inválidos
  // (não-existentes na emailList da brand) silenciosamente.
  const brandEmailsInput = (body.brandEmails && typeof body.brandEmails === "object")
    ? body.brandEmails as Record<string, unknown>
    : {}

  const brandById = new Map(ownedBrands.map((b) => [String(b._id), b]))
  const queue = ownedIds.map((id) => {
    const brand = brandById.get(id)
    const brandValidEmails = Array.isArray(brand?.emailList)
      ? brand.emailList
          .map((e: any) => typeof e === "string" ? e : (e?.email || ""))
          .map((s: string) => s.trim().toLowerCase())
          .filter(Boolean)
      : []
    const requested = Array.isArray(brandEmailsInput[id])
      ? (brandEmailsInput[id] as any[]).map((s) => String(s || "").trim().toLowerCase()).filter(Boolean)
      : null
    const emails = requested
      ? requested.filter((e) => brandValidEmails.includes(e))
      : brandValidEmails
    return {
      brandId: new mongoose.Types.ObjectId(id),
      emails,
      status:  "pending" as const,
    }
  })

  const stops = body.stops && typeof body.stops === "object" ? {
    onReplyCount: body.stops.onReplyCount != null && Number.isFinite(Number(body.stops.onReplyCount))
      ? Math.max(1, Math.floor(Number(body.stops.onReplyCount))) : null,
    onSentAll: body.stops.onSentAll !== false,
  } : { onReplyCount: null, onSentAll: true }

  const campaign = await Campaign.create({
    userId,
    name: finalName,
    status: "draft",
    brandIds:          ownedIds,
    queue,
    initialTemplateId,
    followup,
    openedNoreply,
    templateRules,
    reEngagementRules,
    aiGeneration,
    schedule,
    campaignQuotaPct,
    stops,
    events: [{ kind: "created", at: new Date(), text: "Campaign created" }],
  })

  return res.status(201).json({ campaign: campaign.toJSON() })
}

/**
 * GET /campaigns
 * Lista todas as campaigns do user, ordenadas por updatedAt desc.
 */
export async function listCampaigns(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const items = await Campaign.find({ userId })
    .sort({ updatedAt: -1 })
    .select({ name: 1, status: 1, brandIds: 1, schedule: 1, stats: 1, createdAt: 1, updatedAt: 1, launchedAt: 1 })
    .lean()

  return res.json({ items })
}

/**
 * GET /campaigns/contact-usage
 * Counts distinct brand emails selected in the user's other campaigns.
 * Only aggregate counts are returned; contact addresses are never exposed.
 */
export async function getCampaignContactUsage(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const rawIds = typeof req.query.brandIds === "string" ? req.query.brandIds.split(",") : []
  const brandIds = rawIds.slice(0, 100).flatMap((id) => {
    if (!mongoose.isValidObjectId(id)) return []
    return [new mongoose.Types.ObjectId(id)]
  })
  if (!brandIds.length) return res.json({ usage: {} })

  const excludeCampaignId = typeof req.query.excludeCampaignId === "string" && mongoose.isValidObjectId(req.query.excludeCampaignId)
    ? new mongoose.Types.ObjectId(req.query.excludeCampaignId)
    : null
  const match: Record<string, unknown> = { userId: new mongoose.Types.ObjectId(userId) }
  if (excludeCampaignId) match._id = { $ne: excludeCampaignId }

  const rows = await Campaign.aggregate([
    { $match: match },
    { $unwind: "$queue" },
    { $match: { "queue.brandId": { $in: brandIds } } },
    { $unwind: "$queue.emails" },
    { $match: { "queue.emails": { $type: "string", $ne: "" } } },
    { $set: { normalizedEmail: { $toLower: { $trim: { input: "$queue.emails" } } } } },
    { $match: { normalizedEmail: { $ne: "" } } },
    { $group: { _id: { brandId: "$queue.brandId", campaignId: "$_id", email: "$normalizedEmail" } } },
    { $group: { _id: { brandId: "$_id.brandId", email: "$_id.email" }, campaignIds: { $addToSet: "$_id.campaignId" } } },
    { $group: { _id: "$_id.brandId", contacts: { $sum: 1 }, campaignSets: { $addToSet: "$campaignIds" } } },
    { $set: { campaignIds: { $reduce: { input: "$campaignSets", initialValue: [], in: { $setUnion: ["$$value", "$$this"] } } } } },
    { $project: { contacts: 1, campaigns: { $size: "$campaignIds" } } },
  ])

  const usage: Record<string, { contacts: number; campaigns: number }> = {}
  for (const row of rows) usage[String(row._id)] = { contacts: row.contacts || 0, campaigns: row.campaigns || 0 }
  return res.json({ usage })
}

/**
 * Helper: anexa estado live (cycle/sent/replied) a um campaign doc, derivado
 * das Conversations associadas. Usado por getCampaign e qualquer endpoint que
 * retorna a campanha completa (pause, resume, etc) pra que o frontend
 * receba sempre os mesmos campos enriquecidos.
 */
async function attachLiveState(campaign: any) {
  // Nome do template inicial resolvido aqui (não no frontend via localStorage,
  // que fica stale e faz a UI mostrar "template not found" com a campanha sã).
  let initialTemplateName: string | null = null
  if (campaign?.initialTemplateId && campaign?.userId) {
    const owner = await User.findById(campaign.userId).select({ templates: 1 }).lean() as any
    const tpl = (owner?.templates || []).find(
      (t: any) => String(t._id) === String(campaign.initialTemplateId),
    )
    initialTemplateName = tpl?.name || null
  }

  const cooldownDays = Number(campaign?.schedule?.loopCooldownDays) || 30
  const COOLDOWN_MS = cooldownDays * 86_400_000
  const REPLY_COOLDOWN_MS = 90 * 86_400_000  // 3 meses

  const convs = await Conversation.find({ $or: [{ campaignId: campaign._id }, { campaignIds: campaign._id }] })
    .select({
      brandId: 1, brandEmail: 1, status: 1, createdAt: 1, repliedAt: 1,
      lastMessageAt: 1, unreadCount: 1,
      followupIndex: 1, followupMax: 1, nextFollowupAt: 1,
      nextOnrFollowupAt: 1, onrSent: 1, stopReason: 1,
    }).lean() as any[]

  const cycleByEmail: Record<string, Record<string, number>> = {}
  const sentEmails: Record<string, string[]> = {}
  const repliedEmails: Record<string, string[]> = {}
  type PairInfo = {
    createdAt: Date
    replied: boolean
    repliedAt: Date | null
    latest: any            // conv mais recente do par — fonte dos timings
  }
  const latestByPair = new Map<string, PairInfo>()

  for (const c of convs) {
    const bid = String(c.brandId)
    const em  = String(c.brandEmail || "").toLowerCase()
    if (!em) continue
    if (!cycleByEmail[bid]) cycleByEmail[bid] = {}
    cycleByEmail[bid][em] = (cycleByEmail[bid][em] || 0) + 1
    const key = `${bid}|${em}`
    const prev = latestByPair.get(key)
    const isReplied = c.status === "replied"
    if (!prev || +new Date(c.createdAt) > +new Date(prev.createdAt)) {
      latestByPair.set(key, {
        createdAt: c.createdAt,
        replied: prev?.replied || isReplied,
        repliedAt: isReplied ? (c.repliedAt || c.createdAt) : (prev?.repliedAt || null),
        latest: c,
      })
    } else if (isReplied) {
      latestByPair.set(key, {
        ...prev, replied: true,
        repliedAt: prev?.repliedAt || c.repliedAt || c.createdAt,
      })
    }
  }

  // Estado detalhado por (brandId, email) — alimenta os cards expansíveis de
  // brand no dashboard. Consolida numa struct só tudo que a UI precisa mostrar:
  // em que ponto do ciclo está, quando sai o próximo follow-up, e se há
  // bloqueio ativo (reply = 3 meses, ou cooldown do loop).
  const contactState: Record<string, Record<string, any>> = {}
  const putState = (bid: string, em: string, s: any) => {
    if (!contactState[bid]) contactState[bid] = {}
    contactState[bid][em] = s
  }

  const now = Date.now()
  for (const [key, info] of latestByPair) {
    const [bid, em] = key.split("|")
    const last = info.latest || {}
    const cycle = cycleByEmail[bid]?.[em] || 0
    // Campos comuns a qualquer estado
    const base = {
      cycle,
      conversationId: last._id ? String(last._id) : null,
      lastMessageAt: last.lastMessageAt ? new Date(last.lastMessageAt).toISOString() : null,
      unreadCount: Number(last.unreadCount) || 0,
    }

    if (info.replied) {
      if (!repliedEmails[bid]) repliedEmails[bid] = []
      repliedEmails[bid].push(em)
      const repliedAt = info.repliedAt || info.createdAt
      const cooldownEndsAt = new Date(+new Date(repliedAt) + REPLY_COOLDOWN_MS).toISOString()
      putState(bid, em, {
        ...base,
        state: "replied",
        repliedAt: new Date(repliedAt).toISOString(),
        // Bloqueio anti-spam: nenhum envio novo pra esse par por 3 meses.
        blockedUntil: cooldownEndsAt,
        blockReason: "replied",
        nextFollowupAt: null,
        followupIndex: Number(last.followupIndex) || 0,
        followupMax: Number(last.followupMax) || 0,
      })
      continue
    }

    // Última conv ainda dentro do cooldown → "Sent · ciclo atual"
    const cycleEndsAt = new Date(+new Date(info.createdAt) + COOLDOWN_MS).toISOString()
    if (now - new Date(info.createdAt).getTime() < COOLDOWN_MS) {
      if (!sentEmails[bid]) sentEmails[bid] = []
      sentEmails[bid].push(em)
      putState(bid, em, {
        ...base,
        state: "sent",
        // ONR (abriu mas não respondeu) tem precedência sobre o follow-up
        // regular — o followupSender cancela o regular quando ONR dispara.
        nextFollowupAt: last.nextOnrFollowupAt
          ? new Date(last.nextOnrFollowupAt).toISOString()
          : last.nextFollowupAt ? new Date(last.nextFollowupAt).toISOString() : null,
        nextFollowupKind: last.nextOnrFollowupAt ? "opened-no-reply" : "followup",
        followupIndex: Number(last.followupIndex) || 0,
        followupMax: Number(last.followupMax) || 0,
        onrSent: !!last.onrSent,
        stopReason: last.stopReason || null,
        // Quando a sequência acaba sem resposta, o par fica em espera até o
        // cooldown do loop expirar e um novo ciclo começar.
        blockedUntil: cycleEndsAt,
        blockReason: "cycle",
        repliedAt: null,
      })
      continue
    }
    // Passou do cooldown e não respondeu → pending do próximo ciclo
    putState(bid, em, {
      ...base,
      state: "pending",
      nextFollowupAt: null,
      followupIndex: 0,
      followupMax: 0,
      blockedUntil: null,
      blockReason: null,
      repliedAt: null,
    })
  }

  // Pausa individual persistida na queue. Aplicar depois da consolidação das
  // conversas também cobre contatos ainda sem thread (envio inicial pendente).
  for (const item of campaign.queue || []) {
    const bid = String(item.brandId)
    for (const rawEmail of item.emails || []) {
      const em = String(rawEmail).toLowerCase()
      if (!(item.pausedEmails || []).some((value: string) => String(value).toLowerCase() === em)) continue
      const prior = contactState[bid]?.[em] || {
        state: "pending", cycle: cycleByEmail[bid]?.[em] || 0,
        conversationId: null, lastMessageAt: null, unreadCount: 0,
        repliedAt: null, nextFollowupAt: null, followupIndex: 0,
        followupMax: 0, blockedUntil: null, blockReason: null,
      }
      putState(bid, em, { ...prior, paused: true, nextFollowupAt: null, stopReason: "campaign_contact_paused" })
    }
  }
  // Status de créditos de IA — só quando a campanha usa geração automática.
  // Alimenta o aviso no dashboard: com a IA ligada, ficar sem crédito PAUSA a
  // campanha, então o usuário precisa ver isso chegando.
  let aiCredits: any = null
  if (campaign?.aiGeneration?.enabled && campaign?.userId) {
    const owner = await User.findById(campaign.userId)
      .select({ plan: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1, aiCreditsUsage: 1 }).lean() as any
    if (owner) {
      const status = getAiCreditsStatus(owner)
      aiCredits = {
        ...status,
        emailsLeft: estimateAiEmailsLeft(status.remaining),
        costPerEmail: AI_EMAIL_ESTIMATED_COST,
      }
    }
  }

  return {
    ...campaign,
    sentEmails, repliedEmails, cycleByEmail, contactState,
    initialTemplateName,
    aiCredits,
  }
}

/**
 * GET /campaigns/:id
 */
export async function getCampaign(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  let oid: mongoose.Types.ObjectId
  try { oid = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  const campaign = await Campaign.findOne({ _id: oid, userId }).lean()
  if (!campaign) return res.status(404).json({ error: "not_found" })

  const enriched = await attachLiveState(campaign)
  return res.json({ campaign: enriched })
}

/**
 * PATCH /campaigns/:id
 * Atualiza campos editáveis. Só permitido enquanto draft (active/paused
 * têm restrições — schedule pode mudar, brands/templates não).
 */
export async function updateCampaign(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  let oid: mongoose.Types.ObjectId
  try { oid = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  const existing = await Campaign.findOne({ _id: oid, userId })
  if (!existing) return res.status(404).json({ error: "not_found" })

  const body = req.body || {}
  const $set: any = {}

  if (typeof body.name === "string") {
    const n = body.name.trim().slice(0, 120)
    if (n) $set.name = n
  }

  // Edição permitida em qualquer status. Pra preservar
  // estado de envio: brands JÁ existentes mantêm sentAt/status; brands novas
  // entram como pending; brands removidas saem do queue.
  if (body.schedule !== undefined) $set.schedule = sanitizeSchedule(body.schedule)
  if (Number.isFinite(Number(body.campaignQuotaPct))) {
    $set.campaignQuotaPct = Math.max(0.1, Math.min(1, Number(body.campaignQuotaPct)))
  }
  if (body.stops !== undefined && typeof body.stops === "object") {
    $set.stops = {
      onReplyCount: body.stops.onReplyCount != null && Number.isFinite(Number(body.stops.onReplyCount))
        ? Math.max(1, Math.floor(Number(body.stops.onReplyCount))) : null,
      onSentAll: body.stops.onSentAll !== false,
    }
  }

  // aiGeneration precisa ser resolvido ANTES do followup: é ele que decide se
  // a quantidade de follow-ups vem de `steps` ou do número de templates.
  const aiUpdate = body.aiGeneration !== undefined ? sanitizeAiGeneration(body.aiGeneration) : null
  if (aiUpdate) $set.aiGeneration = aiUpdate
  if (body.followup !== undefined) {
    const aiMode = aiUpdate ? aiUpdate.enabled : !!existing?.aiGeneration?.enabled
    $set.followup = sanitizeFollowup(body.followup, aiMode)
  }
  if (body.openedNoreply !== undefined) {
    const aiMode = aiUpdate ? aiUpdate.enabled : !!existing?.aiGeneration?.enabled
    $set.openedNoreply = sanitizeOpenedNoreply(body.openedNoreply, aiMode)
  }
  if (typeof body.initialTemplateId === "string" && body.initialTemplateId.trim()) {
    $set.initialTemplateId = body.initialTemplateId.trim()
  }

  // Carrega user.templates pra validar templateRules
  if (body.templateRules !== undefined) {
    const user = await User.findById(userId).select({ templates: 1 }).lean() as any
    const validTemplateIdSet = new Set<string>(
      Array.isArray(user?.templates) ? user.templates.map((t: any) => String(t._id)) : [],
    )
    $set.templateRules = sanitizeTemplateRules(body.templateRules, validTemplateIdSet)
  }

  // BrandIds + per-brand emails. A lista também pode ficar vazia, mantendo
  // a configuração salva enquanto o creator gerencia os contatos no dashboard.
  const removedContacts: Array<{ brandId: mongoose.Types.ObjectId; email: string; brandName?: string }> = []
  const addedContacts: Array<{ brandId: mongoose.Types.ObjectId; email: string; brandName?: string }> = []
  if (Array.isArray(body.brandIds)) {
    const ids: mongoose.Types.ObjectId[] = []
    for (const id of body.brandIds.slice(0, 500)) {
      try { ids.push(new mongoose.Types.ObjectId(String(id))) } catch {}
    }
    const ownedBrands = ids.length
      ? await Brand.find({ _id: { $in: ids } }).select({ _id: 1, name: 1, emailList: 1 }).lean() as any[]
      : []
    const ownedIds = ownedBrands.map((b) => String(b._id))
    $set.brandIds = ownedIds

    const brandEmailsInput = (body.brandEmails && typeof body.brandEmails === "object")
      ? body.brandEmails as Record<string, unknown>
      : {}
    const brandById = new Map(ownedBrands.map((b) => [String(b._id), b]))
    const brandNameById = new Map(ownedBrands.map((b) => [String(b._id), String(b.name || "")]))
    const existingQueueByBrand = new Map<string, any>(
      (existing.queue || []).map((q: any) => [String(q.brandId), q]),
    )
    $set.queue = ownedIds.map((id) => {
      const brand = brandById.get(id)
      const validEmails = Array.isArray(brand?.emailList)
        ? brand.emailList.map((e: any) => typeof e === "string" ? e : (e?.email || ""))
            .map((email: string) => email.trim().toLowerCase()).filter(Boolean)
        : []
      const requested = Array.isArray(brandEmailsInput[id])
        ? (brandEmailsInput[id] as any[]).map((email) => String(email || "").trim().toLowerCase()).filter(Boolean)
        : null
      const emails = requested ? requested.filter((email) => validEmails.includes(email)) : validEmails
      const prev = existingQueueByBrand.get(id)
      const pausedEmails = (prev?.pausedEmails || []).filter((email: string) => emails.includes(String(email).toLowerCase()))
      return {
        brandId: new mongoose.Types.ObjectId(id), emails,
        pausedEmails,
        status: prev?.status || "pending", sentAt: prev?.sentAt || null,
        conversationId: prev?.conversationId || null, skipReason: prev?.skipReason || null,
      }
    })

    const retained = new Set<string>()
    for (const item of $set.queue) {
      for (const email of item.emails || []) retained.add(`${String(item.brandId)}|${String(email).toLowerCase()}`)
    }
    for (const item of existing.queue || []) {
      for (const email of item.emails || []) {
        const key = `${String(item.brandId)}|${String(email).toLowerCase()}`
        if (!retained.has(key)) removedContacts.push({ brandId: item.brandId, email: String(email).toLowerCase() })
      }
    }
    const previous = new Set<string>()
    for (const item of existing.queue || []) {
      for (const email of item.emails || []) previous.add(`${String(item.brandId)}|${String(email).toLowerCase()}`)
    }
    for (const item of $set.queue) {
      const brandId = String(item.brandId)
      for (const email of item.emails || []) {
        if (!previous.has(`${brandId}|${String(email).toLowerCase()}`)) {
          addedContacts.push({ brandId: item.brandId, email: String(email).toLowerCase(), brandName: brandNameById.get(brandId) })
        }
      }
    }
    for (const contact of removedContacts) contact.brandName = brandNameById.get(String(contact.brandId))
    const missingRemovedBrandIds = [...new Set(removedContacts.filter((contact) => !contact.brandName).map((contact) => contact.brandId))]
    if (missingRemovedBrandIds.length) {
      const removedBrands = await Brand.find({ _id: { $in: missingRemovedBrandIds } }).select({ _id: 1, name: 1 }).lean() as any[]
      const removedBrandNames = new Map(removedBrands.map((brand) => [String(brand._id), String(brand.name || "")]))
      for (const contact of removedContacts) contact.brandName = removedBrandNames.get(String(contact.brandId))
    }
  }

  if (Object.keys($set).length === 0) return res.json({ campaign: existing.toJSON() })

  const contactEvents = [
    ...addedContacts.map((contact) => ({
      kind: "contact_added" as const,
      at: new Date(),
      text: "Contact added to campaign",
      detail: `${contact.brandName || `Brand ${String(contact.brandId).slice(-6)}`} · ${contact.email}`,
    })),
    ...removedContacts.map((contact) => ({
      kind: "contact_removed" as const,
      at: new Date(),
      text: "Contact removed from campaign",
      detail: `${contact.brandName || `Brand ${String(contact.brandId).slice(-6)}`} · ${contact.email}`,
    })),
  ]
  const update: Record<string, any> = { $set }
  if (contactEvents.length) update.$push = { events: { $each: contactEvents } }

  const updated = await Campaign.findOneAndUpdate(
    { _id: oid, userId },
    update,
    { new: true, runValidators: true },
  )
  if (updated && removedContacts.length > 0) {
    await Conversation.updateMany(
      {
        campaignId: oid,
        status: "open",
        $or: removedContacts.map(({ brandId, email }) => ({ brandId, brandEmail: email })),
      },
      { $set: { nextFollowupAt: null, nextOnrFollowupAt: null, stopReason: "removed_from_campaign" } },
    )
  }
  return res.json({ campaign: updated })
}

async function setCampaignContactsPaused(req: Request, res: Response, paused: boolean, allContacts = false) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  let oid: mongoose.Types.ObjectId
  try { oid = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  const campaign = await Campaign.findOne({ _id: oid, userId })
  if (!campaign) return res.status(404).json({ error: "not_found" })
  const body = req.body || {}
  const brandId = String(body.brandId || "")
  const email = String(body.email || "").trim().toLowerCase()
  if (!allContacts && (!brandId || !mongoose.isValidObjectId(brandId) || !email || !email.includes("@"))) {
    return res.status(400).json({ error: "invalid_contact" })
  }

  const queue = campaign.queue as any[]
  const targets: Array<{ brandId: mongoose.Types.ObjectId; email: string }> = []
  const changedTargets: Array<{ brandId: mongoose.Types.ObjectId; email: string }> = []
  for (const item of queue) {
    const bid = String(item.brandId)
    if (!allContacts && bid !== brandId) continue
    for (const rawEmail of item.emails || []) {
      const normalized = String(rawEmail).trim().toLowerCase()
      if (!normalized.includes("@") || (!allContacts && normalized !== email)) continue
      const pausedEmails: string[] = item.pausedEmails || []
      const alreadyPaused = pausedEmails.some((value) => String(value).toLowerCase() === normalized)
      if (paused ? !alreadyPaused : alreadyPaused) {
        item.pausedEmails = paused
          ? [...pausedEmails, normalized]
          : pausedEmails.filter((value) => String(value).toLowerCase() !== normalized)
        changedTargets.push({ brandId: item.brandId, email: normalized })
      }
      targets.push({ brandId: item.brandId, email: normalized })
    }
  }
  if (!targets.length && !allContacts) return res.status(404).json({ error: "contact_not_found" })
  if (changedTargets.length) {
    if (allContacts) {
      campaign.events.push({
        kind: paused ? "contacts_paused" : "contacts_resumed",
        at: new Date(),
        text: paused ? "All campaign contacts paused" : "All campaign contacts resumed",
        detail: `${changedTargets.length} contact${changedTargets.length === 1 ? "" : "s"}`,
      } as any)
    } else {
      const brand = await Brand.findById(brandId).select({ name: 1 }).lean() as any
      campaign.events.push(...changedTargets.map((target) => ({
        kind: paused ? "contact_paused" as const : "contact_resumed" as const,
        at: new Date(),
        text: paused ? "Contact paused in campaign" : "Contact resumed in campaign",
        detail: `${brand?.name || `Brand ${brandId.slice(-6)}`} · ${target.email}`,
      })) as any)
    }
  }
  campaign.markModified("queue")
  await campaign.save()

  const emailsByBrand = new Map<string, { brandId: mongoose.Types.ObjectId; emails: Set<string> }>()
  for (const target of targets) {
    const key = String(target.brandId)
    const group = emailsByBrand.get(key) || { brandId: target.brandId, emails: new Set<string>() }
    group.emails.add(target.email)
    emailsByBrand.set(key, group)
  }
  const conversationFilter = {
    campaignId: oid,
    status: "open",
    $or: Array.from(emailsByBrand.values()).map((group) => ({ brandId: group.brandId, brandEmail: { $in: [...group.emails] } })),
  }
  if (targets.length && paused) {
    // Move due times aside so an already-claimed sender cannot fire this
    // contact, while resume can restore its place in the sequence.
    await Conversation.updateMany(conversationFilter, [
      { $set: {
        pausedCampaignFollowupAt: { $ifNull: ["$nextFollowupAt", "$pausedCampaignFollowupAt"] },
        pausedCampaignOnrAt: { $ifNull: ["$nextOnrFollowupAt", "$pausedCampaignOnrAt"] },
        nextFollowupAt: null,
        nextOnrFollowupAt: null,
        stopReason: "campaign_contact_paused",
      } },
    ])
  } else if (targets.length) {
    const conversations = await Conversation.find(conversationFilter)
      .select("_id pausedCampaignFollowupAt pausedCampaignOnrAt followupDelayDays")
      .lean() as any[]
    const now = Date.now()
    await Promise.all(conversations.map((conv) => {
      const later = (value: Date | null | undefined) => {
        if (!value) return null
        const time = new Date(value).getTime()
        return new Date(time > now ? time : now + Math.max(3, Number(conv.followupDelayDays) || 7) * 86_400_000)
      }
      return Conversation.updateOne(
        { _id: conv._id, stopReason: "campaign_contact_paused" },
        { $set: {
          nextFollowupAt: later(conv.pausedCampaignFollowupAt),
          nextOnrFollowupAt: later(conv.pausedCampaignOnrAt),
          pausedCampaignFollowupAt: null,
          pausedCampaignOnrAt: null,
          stopReason: null,
        } },
      )
    }))
  }

  return res.json({ ok: true, paused, contacts: targets.length, changed: changedTargets.length })
}

export async function pauseCampaignContacts(req: Request, res: Response) {
  return setCampaignContactsPaused(req, res, true)
}

export async function resumeCampaignContacts(req: Request, res: Response) {
  return setCampaignContactsPaused(req, res, false)
}

export async function pauseAllCampaignContacts(req: Request, res: Response) {
  return setCampaignContactsPaused(req, res, true, true)
}

export async function resumeAllCampaignContacts(req: Request, res: Response) {
  return setCampaignContactsPaused(req, res, false, true)
}

/**
 * DELETE /campaigns/:id
 * Permite deletar drafts. Active/paused vai pra archived (não delete real).
 */
export async function deleteCampaign(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  let oid: mongoose.Types.ObjectId
  try { oid = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  const campaign = await Campaign.findOne({ _id: oid, userId })
  if (!campaign) return res.status(404).json({ error: "not_found" })

  if (campaign.status === "draft" || campaign.status === "archived") {
    await Campaign.deleteOne({ _id: oid, userId })
    return res.json({ ok: true, deleted: true })
  }

  await Campaign.updateOne({ _id: oid, userId }, { $set: { status: "archived" as CampaignStatus } })
  return res.json({ ok: true, archived: true })
}

/**
 * POST /campaigns/:id/launch
 * Transiciona draft → active. Scheduler começa a processar.
 */
export async function launchCampaign(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  let oid: mongoose.Types.ObjectId
  try { oid = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  // Plano libera campanha? (user pode ter criado quando era pro e depois downgrade)
  const user = await User.findById(userId).select({ plan: 1 }).lean() as any
  if (!user) return res.status(404).json({ error: "user_not_found" })
  if (!hasCampaigns(user.plan)) {
    return res.status(403).json({ error: "plan_locked", feature: "campaigns", requiredPlan: "max" })
  }

  const draft = await Campaign.findOne({ _id: oid, userId, status: "draft" }).select({ queue: 1 }).lean() as any
  if (!draft) return res.status(400).json({ error: "cant_launch", message: "Only drafts can be launched." })
  const contactCount = (draft.queue || []).reduce((sum: number, item: any) => sum + (item.emails || []).length, 0)
  if (contactCount === 0) {
    return res.status(400).json({ error: "campaign_has_no_contacts", message: "Add at least one contact before launching." })
  }

  const now = new Date()
  const updated = await Campaign.findOneAndUpdate(
    { _id: oid, userId, status: "draft" },
    {
      $set: { status: "active", launchedAt: now },
      $push: { events: { kind: "launched", at: now, text: "Campaign launched" } },
    },
    { new: true },
  )
  if (!updated) return res.status(400).json({ error: "cant_launch", message: "Only drafts can be launched." })
  return res.json({ campaign: updated })
}

/**
 * POST /campaigns/:id/pause   → active → paused
 * POST /campaigns/:id/resume  → paused → active
 */
export async function pauseCampaign(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  let oid: mongoose.Types.ObjectId
  try { oid = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }
  const now = new Date()
  const updated = await Campaign.findOneAndUpdate(
    { _id: oid, userId, status: "active" },
    {
      $set: { status: "paused", pausedAt: now },
      $push: { events: { kind: "paused", at: now, text: "Campaign paused" } },
    },
    { new: true },
  )
  if (!updated) return res.status(400).json({ error: "cant_pause" })

  // PAUSE = silêncio total. Mata follow-ups regulares + ONR pendentes em
  // TODAS as conversas dessa campanha. Dispatcher de novos sends já respeita
  // status="active" naturalmente.
  await Conversation.updateMany(
    { campaignId: oid, status: "open" },
    { $set: { nextFollowupAt: null, nextOnrFollowupAt: null, stopReason: "campaign_paused" } },
  )

  return res.json({ campaign: updated })
}

export async function resumeCampaign(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  let oid: mongoose.Types.ObjectId
  try { oid = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  // Plano libera campanha? (downgrade após criar)
  const user = await User.findById(userId).select({ plan: 1 }).lean() as any
  if (!user) return res.status(404).json({ error: "user_not_found" })
  if (!hasCampaigns(user.plan)) {
    return res.status(403).json({ error: "plan_locked", feature: "campaigns", requiredPlan: "max" })
  }

  const now = new Date()
  const updated = await Campaign.findOneAndUpdate(
    { _id: oid, userId, status: "paused" },
    {
      // Não zera pausedAt — preserva histórico do último pause; o events array
      // é a fonte autoritativa pra "quando pausou pela última vez".
      // pausedReason SIM é zerado: ele descreve a pausa vigente, e ao retomar
      // não há mais pausa. (Se os créditos ainda estiverem zerados, o próximo
      // tick do dispatcher pausa de novo e regrava o motivo.)
      $set: { status: "active", pausedReason: null },
      $push: { events: { kind: "resumed", at: now, text: "Campaign resumed" } },
    },
    { new: true },
  )
  if (!updated) return res.status(400).json({ error: "cant_resume" })

  // RESUME = volta a vida a partir de AGORA. Pro que estava em flight com
  // follow-ups pendentes, reagenda o próximo step pra "agora + delayDays"
  // (não tenta recuperar o tempo perdido durante a pausa). Conversas que
  // já completaram a sequência (followupIndex >= followupMax) ficam paradas.
  // ONR não é re-agendado aqui — só roda em resposta a opens; novos opens
  // pós-resume vão ativar normalmente.
  await Conversation.updateMany(
    {
      campaignId: oid,
      status: "open",
      $expr: { $lt: ["$followupIndex", "$followupMax"] },
      stopReason: "campaign_paused",
    },
    [
      {
        $set: {
          nextFollowupAt: {
            $dateAdd: { startDate: now, unit: "day", amount: { $ifNull: ["$followupDelayDays", 7] } },
          },
          stopReason: null,
        },
      },
    ],
  )

  return res.json({ campaign: updated })
}
