import { Request, Response } from "express"
import { Types } from "mongoose"
import { User, PLAN_LIMITS, normalizePlan, hasProContacts } from "../models/user.js"
import { Brand } from "../models/brand.js"
import { creatorVisibleBrandFilter } from "../lib/brandVisibility.js"
import { AiTeamExecution } from "../models/aiTeamExecution.js"
import {
  generateTemplate,
  TONE_VALUES, LENGTH_VALUES, GOAL_VALUES,
  LANGUAGE_VALUES, FORMAT_VALUES, EMOJI_VALUES,
  type TemplateTone, type TemplateLength, type TemplateGoal,
  type TemplateLanguage, type TemplateFormat, type TemplateEmoji,
} from "../services/aiTemplateGenerator.js"
import { precheckAiCredits, usdToAiCredits, reserveAiCredits, reconcileAiCreditReservation, releaseAiCreditReservation } from "../services/aiCredits.js"
import { getAiAgentModelConfig } from "../services/aiTeamCatalog.js"
import { brandDescriptionNeedsReview, formatBrandAiContextForPrompt, getBrandAiContext } from "../services/brandAiContext.js"
import { estimateAiModelCostUsd } from "../services/aiModelCosts.js"
import { AiUsageLog } from "../models/aiUsageLog.js"
import { getPublicApiBaseUrl } from "../services/publicApiUrl.js"

function getUserId(req: Request): string {
  const id =
    (req as any).userId ||
    (req as any).user?._id?.toString?.() ||
    (req as any).user?.id
  if (!id) throw new Error("Unauthorized")
  return String(id)
}

function cleanContextText(value: unknown, limit: number): string {
  return String(value || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit)
}

/** Only the relevant pitch facts are sent to the provider; login and address fields are excluded. */
function buildCreatorWritingContext(user: any): string {
  const profile = user?.creatorProfile || {}
  const lines: string[] = []
  const add = (label: string, value: unknown, limit: number) => {
    const text = cleanContextText(value, limit)
    if (text) lines.push(`${label}: ${text}`)
  }
  add("Niche", profile.niche, 120)
  add("Content style", profile.contentStyle, 240)
  add("Creator bio", profile.bio, 480)
  add("Languages", Array.isArray(profile.languages) ? profile.languages.join(", ") : "", 180)

  const accounts = user?.socialAccounts || {}
  for (const [key, label] of [["instagram", "Instagram"], ["tiktok", "TikTok"], ["youtube", "YouTube"]] as const) {
    const account = accounts[key]
    if (!account?.connected) continue
    const facts: string[] = []
    const handle = cleanContextText(account.handle, 80)
    if (handle) facts.push(`handle ${handle}`)
    const followers = Math.max(0, Math.floor(Number(account.followers) || 0))
    if (followers) facts.push(`${followers.toLocaleString("en-US")} followers/subscribers`)
    const avgViews = Math.max(0, Math.floor(Number(account.avgViews) || 0))
    if (avgViews) facts.push(`${avgViews.toLocaleString("en-US")} average views`)
    const engagement = Number(account.engagementRate) || 0
    if (engagement > 0 && engagement <= 100) facts.push(`${engagement.toFixed(1).replace(/\.0$/, "")}% engagement`)
    const topCountry = cleanContextText(account.topCountry, 80)
    if (topCountry) facts.push(`top audience country ${topCountry}`)
    if (facts.length) lines.push(`${label}: ${facts.join("; ")}`)
  }
  return lines.join("\n").slice(0, 1800)
}

/** Only current creator-facing facts; never include login or recovery email. */
function buildCreatorSignatureContext(user: any): string {
  const profile = user?.creatorProfile || {}
  const lines: string[] = []
  const name = cleanContextText([user?.firstName, user?.lastName].filter(Boolean).join(" "), 120)
  if (name) lines.push(`Creator name: ${name}`)
  const username = cleanContextText(user?.username, 80).toLowerCase()
  const domain = String(process.env.MAIL_FROM_DOMAIN || "wecollably.com").trim().toLowerCase().replace(/^@/, "")
  if (username && domain) lines.push(`Creator's WeCollab contact email: ${username}@${domain}`)
  const niche = cleanContextText(profile.niche, 120)
  if (niche) lines.push(`Creator niche: ${niche}`)
  const bio = cleanContextText(profile.bio, 480)
  if (bio) lines.push(`Creator bio: ${bio}`)

  const publicProfile = user?.publicProfile || {}
  const socialAccounts = user?.socialAccounts || {}
  for (const [key, label, visibilityKey] of [[
    "instagram", "Instagram", "showInstagram",
  ], [
    "tiktok", "TikTok", "showTikTok",
  ], [
    "youtube", "YouTube", "showYouTube",
  ]] as const) {
    if (publicProfile.socialVisibilityConfigured === true && publicProfile[visibilityKey] !== true) continue
    const account = socialAccounts[key]
    const handle = cleanContextText(account?.handle, 80)
    if (handle) lines.push(`${label} handle: ${handle}`)
  }

  const slug = cleanContextText(publicProfile.slug || username, 80).toLowerCase()
  if (publicProfile.published === true && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    lines.push(`Public creator profile: https://wecollably.com/creator/${slug}`)
  }
  if (publicProfile.published === true && user?.profilePhotoMime && slug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    try {
      const photoOrigin = new URL(getPublicApiBaseUrl())
      if (!/(^localhost$|^127\.|\.local$)/i.test(photoOrigin.hostname)) {
        lines.push(`Public creator profile photo URL (use only if an image improves the requested signature): ${photoOrigin.origin}/user/public-profile/${slug}/photo`)
      }
    } catch {}
  }
  return lines.join("\n").slice(0, 1600)
}

async function recordDirectWritingExecution({
  userId, plan, type, brandSelected, sourcedBrandContextAvailable, agentId, agentName,
  model, inputTokens, outputTokens, creditsCharged, durationMs,
}: {
  userId: string; plan: string; type: "initial" | "followup" | "opened_noreply" | "signature";
  brandSelected: boolean; sourcedBrandContextAvailable: boolean; agentId: string; agentName: string;
  model: string; inputTokens: number; outputTokens: number;
  creditsCharged: number; durationMs: number;
}) {
  const now = new Date()
  const estimatedCostUsd = estimateAiModelCostUsd(model, inputTokens, outputTokens)
  const intent = type === "initial" ? "creator_pitch_generate" : type === "followup" ? "creator_followup_generate" : type === "opened_noreply" ? "creator_opened_no_reply_generate" : "creator_signature_generate"
  const actionLabel = type === "initial" ? "initial pitch" : type === "followup" ? "follow-up" : type === "opened_noreply" ? "opened-no-reply follow-up" : "email signature"
  const steps: any[] = [
    {
      agentId, agentName, kind: "tool", toolName: "read_creator_profile", status: "succeeded",
      promptSummary: "Load only the signed-in creator's relevant writing profile and connected social facts; exclude login and address fields.",
      outputSummary: type === "signature"
        ? "Current creator contact details, profile facts, and an available public profile photo URL were provided for a signature draft."
        : "Relevant creator facts and current-value placeholders were provided to the writing specialist.",
    },
  ]
  if (brandSelected) {
    steps.push({
      agentId, agentName, kind: "tool", toolName: "read_brand_record", status: "succeeded",
      promptSummary: "Load the selected brand's public directory record after checking it is visible to creators.",
      outputSummary: "The selected brand's visible record was included in the writing context.",
    })
    steps.push({
      agentId, agentName, kind: "tool", toolName: "load_sourced_brand_context", status: "succeeded",
      promptSummary: "Reuse cached stable research and source-backed dated updates for the selected brand.",
      outputSummary: sourcedBrandContextAvailable ? "Cached sourced context was available; dated claims are bounded by the configured recency window." : "No sourced research was available; the specialist used the visible directory record and supplied prompt.",
    })
  }
  steps.push({
    agentId, agentName, kind: "specialist", status: "succeeded", model,
    promptSummary: `Write one ${actionLabel} from the creator's explicit request and authorized context.`,
    outputSummary: "Returned editable copy to the creator; no email was sent by this generation action.",
    durationMs: Math.max(0, durationMs), inputTokens, outputTokens, creditsCharged, estimatedCostUsd,
  })
  return AiTeamExecution.create({
    userId: new Types.ObjectId(userId), automationId: type === "initial" ? "pitch-draft" : type === "signature" ? "signature-draft" : "follow-up-draft",
    trigger: "event", status: "succeeded", intent,
    requestSummary: `Creator requested direct AI generation for an ${actionLabel}.`,
    resultSummary: `Creator ${actionLabel} copy was generated and returned to the editor for review. No message was sent.`,
    planSnapshot: String(plan || "free"), model, inputTokens, outputTokens, creditsCharged, estimatedCostUsd,
    durationMs: Math.max(0, durationMs), steps,
    startedAt: new Date(now.getTime() - Math.max(0, durationMs)), createdAt: now, completedAt: now,
  })
}

type TemplateAttachmentPayload = {
  filename: string
  contentType?: string
  content: string  // base64
  size?: number
}

type TemplatePayload = {
  id?: string
  name: string
  title: string
  body: string
  type?: "initial" | "followup" | "opened_noreply" | "signature"
  signatureKey?: string
  attachments?: TemplateAttachmentPayload[]
}

const MAX_TPL_ATTACHMENTS  = 5
const MAX_TPL_ATTACH_BYTES = 10 * 1024 * 1024

function signatureKeyBase(name: string): string {
  const key = String(name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40)
  return key || "signature"
}

function uniqueSignatureKey(name: string, templates: any[], ignoreId?: string): string {
  const base = signatureKeyBase(name)
  const existing = new Set(templates
    .filter((template) => template.type === "signature" && String(template._id) !== String(ignoreId || ""))
    .map((template) => String(template.signatureKey || "")))
  if (!existing.has(base)) return base
  for (let suffix = 2; suffix < 10000; suffix++) {
    const candidate = `${base.slice(0, 35)}_${suffix}`
    if (!existing.has(candidate)) return candidate
  }
  return `${base.slice(0, 30)}_${Date.now().toString(36)}`
}

function sanitizeTplAttachments(raw: unknown): TemplateAttachmentPayload[] {
  if (!Array.isArray(raw)) return []
  const out: TemplateAttachmentPayload[] = []
  let total = 0
  for (const a of raw.slice(0, MAX_TPL_ATTACHMENTS)) {
    if (!a || typeof a !== "object") continue
    const filename = String((a as any).filename || "").trim().slice(0, 200)
    const content  = String((a as any).content || "")
    const contentType = (a as any).contentType ? String((a as any).contentType).slice(0, 120) : undefined
    const size = Number((a as any).size) || Math.floor(content.length * 0.75)
    if (!filename || !content) continue
    total += size
    if (total > MAX_TPL_ATTACH_BYTES) break
    out.push({ filename, content, contentType, size })
  }
  return out
}

export async function upsertTemplate(req: Request, res: Response) {
  try {
    const userId = getUserId(req)
    const { id, name, title, body, type, attachments } = (req.body || {}) as Partial<TemplatePayload>
    const validTypes = ["initial", "followup", "opened_noreply", "signature"] as const
    if (type != null && !validTypes.includes(type as typeof validTypes[number])) {
      return res.status(400).json({ error: "invalid_template_type" })
    }
    const requestedType = type as typeof validTypes[number] | undefined
    if (!name || !body) {
      return res.status(400).json({ error: "name e body são obrigatórios" })
    }

    const user = await User.findById(userId)
    if (!user) return res.status(404).json({ error: "User not found" })

    if (!id) {
      // Subject (title) is required only for an initial pitch.
      const tplType = requestedType || "initial"
      if (tplType === "initial" && !title) {
        return res.status(400).json({ error: "subject (title) é obrigatório pra templates initial" })
      }
      const cleanAttachments = tplType === "signature" ? [] : sanitizeTplAttachments(attachments)
      if (tplType === "signature" && !hasProContacts(user.plan)) {
        return res.status(403).json({ error: "signature_feature_plan_required", requiredPlan: "pro", message: "Email signatures are available on Pro and above." })
      }
      const limit =
        typeof (user as any).getTemplateLimit === "function"
          ? (user as any).getTemplateLimit()
          : PLAN_LIMITS[normalizePlan(user.plan)].templates

      if (user.templates.length >= limit) {
        return res
          .status(403)
          .json({ error: "template_limit_reached", message: "Você atingiu o limite de templates do seu plano." })
      }

      const signatureKey = tplType === "signature" ? uniqueSignatureKey(name, user.templates as any[]) : ""
      const created = user.templates.create({ name, title: tplType === "initial" ? title || "" : "", body, type: tplType, signatureKey, attachments: cleanAttachments })
      user.templates.push(created)
      await user.save()
      return res.status(200).json({ user: (user as any).toJSON() })
    }

    if (!Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: "id inválido" })
    }

    const existing = (user as any).templates.id(id)
    if (!existing) {
      return res.status(404).json({ error: "Template não encontrado" })
    }

    // Updates retain the saved type as the source of truth. This prevents an
    // older client or stale payload without `type` from reclassifying a
    // follow-up as an initial pitch. Type conversion is intentionally not an
    // edit supported by this endpoint.
    const existingType = validTypes.includes(existing.type) ? existing.type : requestedType || "initial"
    const tplType = existingType as typeof validTypes[number]
    if (tplType === "initial" && !title) {
      return res.status(400).json({ error: "subject (title) é obrigatório pra templates initial" })
    }
    const cleanAttachments = tplType === "signature" ? [] : sanitizeTplAttachments(attachments)

    if (tplType === "signature" && !hasProContacts(user.plan) && existing.type !== "signature") {
      return res.status(403).json({ error: "signature_feature_plan_required", requiredPlan: "pro", message: "Email signatures are available on Pro and above." })
    }

    const signatureKey = tplType === "signature"
      ? String(existing.signatureKey || uniqueSignatureKey(name, user.templates as any[], id))
      : ""
    existing.set({ name, title: tplType === "initial" ? title || "" : "", body, type: tplType, signatureKey, attachments: cleanAttachments })
    await user.save()

    return res.status(200).json({ user: (user as any).toJSON() })
  } catch (e: any) {
    const msg = e?.message === "Unauthorized" ? "Unauthorized" : "Internal error"
    return res.status(msg === "Unauthorized" ? 401 : 500).json({ error: msg })
  }
}

/**
 * POST /templates/ai-generate
 * Body: { prompt: string, type: "initial" | "followup" | "opened_noreply" | "signature" }
 *
 * Gera um template via OpenAI a partir do prompt. Não persiste — apenas
 * devolve { name, subject, body } pra UI popular o editor e o user revisar
 * antes de salvar (que vai pelo POST / normal). Plus/Max access; the backend
 * enforces plan access and monthly credits.
 */
export async function aiGenerateTemplateHandler(req: Request, res: Response) {
  let activeReservationId: string | null = null
  let activeReservationModel = ""
  try {
    const userId = getUserId(req)
    const user = await User.findById(userId).lean() as any
    if (!user) return res.status(404).json({ error: "user_not_found" })

    // Pre-check de créditos — bloqueia se já está zerado (reset acontece no
    // primeiro chargeAiCredits do mês novo, ou via toJSON quando o front lê o user)
    const credits = precheckAiCredits(user)
    if (credits.planRequired) {
      return res.status(403).json({
        error: "ai_plan_required",
        requiredPlan: "plus",
        message: "AI writing is available on Plus and Max plans.",
        credits: credits.status,
      })
    }
    if (!credits.allowed) {
      return res.status(402).json({
        error:   "ai_credits_exhausted",
        message: user.plan === "plus"
          ? "You've used all your AI credits this billing period. They renew with your plan cycle."
          : "You've used all your AI credits this month. They renew on your billing date.",
        credits: credits.status,
      })
    }

    const apiKey = process.env.OPENAI_API_KEY
    if (!apiKey) {
      console.error("[ai-template] OPENAI_API_KEY not configured")
      return res.status(503).json({ error: "ai_not_configured" })
    }

    const body = req.body || {}
    const rawPrompt = String(body.prompt || "").trim()
    const rawType   = String(body.type   || "initial").trim()
    if (rawPrompt.length > 800) {
      return res.status(400).json({ error: "prompt_too_long", max: 800 })
    }
    const type: "initial" | "followup" | "opened_noreply" | "signature" =
      rawType === "followup" ? "followup"
      : rawType === "opened_noreply" ? "opened_noreply"
      : rawType === "signature" ? "signature"
      : "initial"

    // Opcionais — só passam pro gerador se vierem com valor válido
    const tone     = TONE_VALUES.includes(body.tone)         ? body.tone     as TemplateTone     : undefined
    const length   = LENGTH_VALUES.includes(body.length)     ? body.length   as TemplateLength   : undefined
    const goal     = GOAL_VALUES.includes(body.goal)         ? body.goal     as TemplateGoal     : undefined

    // Prompt vira opcional SÓ quando tem brandId — porque aí o brand context
    // (web search) já dá material concreto pra IA escrever em cima. Na Templates
    // page (sem brand), goal sozinho deixaria o template muito genérico — então
    // ainda exigimos o prompt mínimo.
    const hasBrandId = type !== "signature" && !!body.brandId && Types.ObjectId.isValid(String(body.brandId))
    if ((!rawPrompt || rawPrompt.length < 5) && !hasBrandId) {
      return res.status(400).json({ error: "prompt_too_short", min: 5 })
    }
    const language = LANGUAGE_VALUES.includes(body.language) ? body.language as TemplateLanguage : undefined
    const format   = FORMAT_VALUES.includes(body.format)     ? body.format   as TemplateFormat   : undefined
    const emoji    = EMOJI_VALUES.includes(body.emoji)       ? body.emoji    as TemplateEmoji    : undefined

    // Brand context opcional — vem do BrandPopup quando gera "ad-hoc" pra uma
    // brand específica. Usa cache + web search por baixo (60 dias TTL).
    // Falha silenciosa: se não conseguir, gerador roda sem o contexto.
    const rawBrandId = type === "signature" ? "" : String(body.brandId || "").trim()
    let brandContext: string | null = null
    let sourcedBrandContextAvailable = false
    let brandRecencyWindowMonths = 6
    if (rawBrandId && Types.ObjectId.isValid(rawBrandId)) {
      const visibleBrand: any = await Brand.findOne({ $and: [creatorVisibleBrandFilter(), { _id: rawBrandId }] })
        .select({ name: 1, description: 1, tags: 1, "aiContext.summary": 1, "aiContext.recentItems": 1, "aiContext.descriptionNeedsReview": 1 })
        .lean()
      if (!visibleBrand) return res.status(404).json({ error: "brand_not_found" })
      const visibleRecord = [
        `Brand: ${cleanContextText(visibleBrand.name, 180)}`,
        Array.isArray(visibleBrand.tags) && visibleBrand.tags.length ? `Categories: ${visibleBrand.tags.map((tag: unknown) => cleanContextText(tag, 80)).filter(Boolean).join(", ")}` : "",
        !brandDescriptionNeedsReview(visibleBrand) && visibleBrand.description ? `Curated brand description: ${cleanContextText(visibleBrand.description, 1200)}` : "",
      ].filter(Boolean).join("\n")
      try {
        const ctx = await getBrandAiContext(rawBrandId, { actorUserId: userId })
        const sourcedContext = formatBrandAiContextForPrompt(ctx)
        sourcedBrandContextAvailable = Boolean(
          sourcedContext.trim() && (ctx.model || ctx.sources.length || ctx.recentItems.length),
        )
        brandContext = [visibleRecord, sourcedContext].filter(Boolean).join("\n\n")
        brandRecencyWindowMonths = ctx.recencyWindowMonths || 6
      } catch (error: any) {
        // Enrichment is helpful but optional; the already-authorized public
        // directory record remains available when research is unavailable.
        brandContext = visibleRecord
        console.warn("[ai-template] brand context unavailable", error?.message || "unknown")
      }
    }

    // Quais variáveis o user tem dados pra preencher? Computa via buildSocialVars
    // (mesmo helper que o outreach usa em runtime). Vars com string não-vazia
    // estão "disponíveis" e podem ser sugeridas pra IA. Vars vazias NÃO devem
    // aparecer no template — gerariam placeholders mortos no email final.
    const { buildSocialVars } = await import("../lib/socialTemplateVars.js")
    const allVars = buildSocialVars(user)
    const availableVars: string[] = []
    for (const [k, v] of Object.entries(allVars)) {
      if (v && String(v).trim()) availableVars.push(k)
    }

    const agentId = type === "initial" ? "pitch-writer" : type === "signature" ? "email-signature-designer" : "follow-up-writer"
    const effectiveModel = getAiAgentModelConfig(agentId).model
    activeReservationModel = effectiveModel
    const creatorContext = type === "signature" ? buildCreatorSignatureContext(user) : buildCreatorWritingContext(user)
    const generationStartedAt = Date.now()
    const estimatedInputTokens = Math.ceil((rawPrompt.length + String(creatorContext || "").length + String(brandContext || "").length + 2400) / 3.5)
    const estimatedCostUsd = estimateAiModelCostUsd(effectiveModel, estimatedInputTokens, 900)
    if (estimatedCostUsd == null) return res.status(503).json({ error: "ai_tariff_unavailable" })
    const reservation = await reserveAiCredits({ userId, estimatedCostUsd, eventKey: `template:${userId}:${generationStartedAt}`, category: "template_writer", provider: "openai", model: effectiveModel, agentId })
    activeReservationId = reservation.reservationId
    const { template: generated, usage, raw } = await generateTemplate({
      prompt: rawPrompt, type,
      tone, length, goal, language, format, emoji,
      availableVars,
      creatorContext: creatorContext || undefined,
      brandContext: brandContext || undefined,
      brandRecencyWindowMonths,
      agentId,
      // BrandPopup gera draft one-off (não salva como template) → economiza
      // tokens omitindo o "name" no schema.
      includeName: !hasBrandId,
      apiKey,
    })

    // Debit provider cost using the effective model and provider-reported cache.
    const actualCostUsd = estimateAiModelCostUsd(raw.request.model, usage.promptTokens, usage.completionTokens, {
      cachedInputTokens: usage.cachedInputTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
    })
    if (actualCostUsd == null) return res.status(503).json({ error: "ai_tariff_unavailable" })
    const usageCredits = usdToAiCredits(actualCostUsd)
    const creditsAfter = await reconcileAiCreditReservation({
      reservationId: activeReservationId!, actualCostUsd,
      inputTokens: usage.promptTokens, cachedInputTokens: usage.cachedInputTokens, outputTokens: usage.completionTokens,
    })
    activeReservationId = null
    if (!creditsAfter) return res.status(503).json({ error: "ai_credit_reconciliation_failed" })
    const cost = usageCredits

    // Log de auditoria — fire-and-forget (não bloqueia o response)
    AiUsageLog.create({
      userId,
      feature:  type === "signature" ? "template_signature_generate" : "template_generate",
      provider: "openai",
      model:    raw.request.model,
      agentId,
      input: {
        prompt: rawPrompt,
        type,
        tone:     tone     ?? null,
        length:   length   ?? null,
        goal:     goal     ?? null,
        language: language ?? null,
        format:   format   ?? null,
        emoji:    emoji    ?? null,
        // Marca quando o draft é direcionado a uma brand específica (BrandPopup).
        // Distinguishes brand-specific generation from generic template generation in the audit record.
        brandId:  hasBrandId ? rawBrandId : null,
      },
      output: {
        name:    generated.name,
        subject: generated.subject,
        body:    generated.body,
      },
      tokens: {
        prompt:     usage.promptTokens,
        completion: usage.completionTokens,
        total:      usage.totalTokens,
      },
      credits: {
        cost,
        balanceAfter: creditsAfter.remaining,
      },
      raw: {
        request: {
          model:       raw.request.model,
          agentId:     raw.request.agentId,
          reasoningEffort: raw.request.reasoningEffort,
          messages:    raw.request.messages,
        },
        responseContent: raw.responseContent,
      },
    }).catch((err) => console.error("[ai-log] failed to write usage log:", err))

    await recordDirectWritingExecution({
      userId,
      plan: String(user.plan || "free"),
      type,
      brandSelected: hasBrandId,
      sourcedBrandContextAvailable,
      agentId: raw.request.agentId,
      agentName: type === "initial" ? "Pitch Writer" : type === "signature" ? "Template Content Writer" : "Follow-up Writer",
      model: raw.request.model,
      inputTokens: usage.promptTokens,
      outputTokens: usage.completionTokens,
      creditsCharged: cost,
      durationMs: Date.now() - generationStartedAt,
    }).catch((err) => console.error("[ai-template] direct specialist execution log failed:", err?.message || "unknown"))

    // Silent persistence: salva a config usada como defaults pro próximo abrir.
    // Strings vazias = "Auto". `type` não é persistido (vem do contexto de criação).
    if (type !== "signature") {
      await User.updateOne(
        { _id: userId },
        {
          $set: {
            "aiGeneratorDefaults.tone":      tone     || "",
            "aiGeneratorDefaults.length":    length   || "",
            "aiGeneratorDefaults.goal":      goal     || "",
            "aiGeneratorDefaults.language":  language || "",
            "aiGeneratorDefaults.format":    format   || "",
            "aiGeneratorDefaults.emoji":     emoji    || "",
            "aiGeneratorDefaults.updatedAt": new Date(),
          },
        },
      ).catch((err) => console.error("[ai-template] aiGeneratorDefaults update error:", err))
    }

    // Devolve user fresco pro frontend atualizar localStorage e refletir tudo em sync.
    let freshUser: any = null
    try {
      const doc = await User.findById(userId)
      freshUser = doc ? doc.toJSON() : null
    } catch {}

    return res.json({
      ok: true,
      template: { ...generated, type },
      credits: { ...creditsAfter, cost },
      ...(freshUser ? { user: freshUser } : {}),
    })
  } catch (e: any) {
    if (activeReservationId && e?.usage) {
      const failedCost = estimateAiModelCostUsd(activeReservationModel, Number(e.usage.prompt_tokens || 0), Number(e.usage.completion_tokens || 0), {
        cachedInputTokens: Number(e.usage.prompt_tokens_details?.cached_tokens || 0),
        cacheWriteTokens: Number(e.usage.prompt_tokens_details?.cache_write_tokens || 0),
      })
      if (failedCost != null) await reconcileAiCreditReservation({ reservationId: activeReservationId, actualCostUsd: failedCost, inputTokens: Number(e.usage.prompt_tokens || 0), cachedInputTokens: Number(e.usage.prompt_tokens_details?.cached_tokens || 0), outputTokens: Number(e.usage.completion_tokens || 0), failureCode: String(e?.code || "generation_failed"), chargeToUser: false }).catch(() => undefined)
      else await releaseAiCreditReservation(activeReservationId, "ai_tariff_unavailable").catch(() => undefined)
      activeReservationId = null
    }
    if (activeReservationId) await releaseAiCreditReservation(activeReservationId, String(e?.code || e?.message || "generation_failed").replace(/[^a-z0-9_.-]/gi, "_").slice(0, 100)).catch(() => undefined)
    const code = e?.code
    if (code === "rate_limited")    return res.status(429).json({ error: "rate_limited" })
    if (code === "upstream_error")  return res.status(502).json({ error: "upstream_error" })
    if (code === "refused")         return res.status(422).json({ error: "ai_refused", detail: e?.detail })
    if (code === "invalid_json" || code === "missing_fields" || code === "empty_response") {
      return res.status(502).json({ error: "ai_invalid_response", detail: code })
    }
    if (e?.message === "Unauthorized") return res.status(401).json({ error: "Unauthorized" })
    console.error("[ai-template] failed:", e)
    return res.status(500).json({ error: "ai_generation_failed" })
  }
}

export async function deleteTemplate(req: Request, res: Response) {
  try {
    const userId = getUserId(req)
    const { id } = req.params

    if (!Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: "id inválido" })
    }

    const user = await User.findById(userId)
    if (!user) return res.status(404).json({ error: "User not found" })

    const t = (user as any).templates.id(id)
    if (!t) return res.status(404).json({ error: "Template não encontrado" })

    t.deleteOne()
    await user.save()

    return res.status(200).json({ user: (user as any).toJSON() })
  } catch (e: any) {
    const msg = e?.message === "Unauthorized" ? "Unauthorized" : "Internal error"
    return res.status(msg === "Unauthorized" ? 401 : 500).json({ error: msg })
  }
}
