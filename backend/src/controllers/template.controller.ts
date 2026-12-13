import { Request, Response } from "express"
import { Types } from "mongoose"
import { User, PLAN_LIMITS, normalizePlan, hasProContacts } from "../models/user.js"
import {
  generateTemplate,
  TONE_VALUES, LENGTH_VALUES, GOAL_VALUES,
  LANGUAGE_VALUES, FORMAT_VALUES, EMOJI_VALUES,
  type TemplateTone, type TemplateLength, type TemplateGoal,
  type TemplateLanguage, type TemplateFormat, type TemplateEmoji,
} from "../services/aiTemplateGenerator.js"
import { precheckAiCredits, chargeAiCredits, tokensToCredits } from "../services/aiCredits.js"
import { getBrandAiContext } from "../services/brandAiContext.js"
import { AiUsageLog } from "../models/aiUsageLog.js"

function getUserId(req: Request): string {
  const id =
    (req as any).userId ||
    (req as any).user?._id?.toString?.() ||
    (req as any).user?.id
  if (!id) throw new Error("Unauthorized")
  return String(id)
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
  return `${base.slice(0, 32)}_${Date.now().toString(36)}`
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

    // Subject (title) é obrigatório só pra initial. Follow-ups e opened_noreply
    // vão na mesma thread do envio inicial — sem subject novo.
    const tplType = requestedType || "initial"
    if (!name || !body) {
      return res.status(400).json({ error: "name e body são obrigatórios" })
    }
    const user = await User.findById(userId)
    if (!user) return res.status(404).json({ error: "User not found" })

    if (!id) {
      if (tplType === "signature" && !hasProContacts(user.plan)) {
        return res.status(403).json({ error: "signature_feature_plan_required", requiredPlan: "pro", message: "Email signatures are available on Pro and above." })
      }
      if (tplType === "initial" && !title) {
        return res.status(400).json({ error: "subject (title) é obrigatório pra templates initial" })
      }
      const cleanAttachments = tplType === "signature" ? [] : sanitizeTplAttachments(attachments)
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

    // An edit may update content, but the saved category is authoritative.
    // Older clients can submit their default `initial` value while editing a
    // follow-up, which previously moved that template out of its category.
    const existingType = (["initial", "followup", "opened_noreply", "signature"] as const).includes(existing.type)
      ? existing.type
      : tplType
    if (existingType === "initial" && !title) {
      return res.status(400).json({ error: "subject (title) é obrigatório pra templates initial" })
    }
    if (existingType === "signature" && existing.type !== "signature" && !hasProContacts(user.plan)) {
      return res.status(403).json({ error: "signature_feature_plan_required", requiredPlan: "pro", message: "Email signatures are available on Pro and above." })
    }
    const cleanAttachments = existingType === "signature" ? [] : sanitizeTplAttachments(attachments)
    const signatureKey = existingType === "signature"
      ? String(existing.signatureKey || uniqueSignatureKey(name, user.templates as any[], id))
      : ""
    existing.set({ name, title: existingType === "initial" ? title || "" : "", body, type: existingType, signatureKey, attachments: cleanAttachments })
    await user.save()

    return res.status(200).json({ user: (user as any).toJSON() })
  } catch (e: any) {
    const msg = e?.message === "Unauthorized" ? "Unauthorized" : "Internal error"
    return res.status(msg === "Unauthorized" ? 401 : 500).json({ error: msg })
  }
}

/**
 * POST /templates/ai-generate
 * Body: { prompt: string, type: "initial" | "followup" }
 *
 * Gera um template via OpenAI a partir do prompt. Não persiste — apenas
 * devolve { name, subject, body } pra UI popular o editor e o user revisar
 * antes de salvar (que vai pelo POST / normal). Plus/Max access; the backend
 * enforces plan access and monthly credits.
 */
export async function aiGenerateTemplateHandler(req: Request, res: Response) {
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
          ? "You've used all your AI credits this month. Upgrade to Max for a higher monthly allowance."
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
    const type: "initial" | "followup" | "opened_noreply" =
      rawType === "followup" ? "followup"
      : rawType === "opened_noreply" ? "opened_noreply"
      : "initial"

    // Opcionais — só passam pro gerador se vierem com valor válido
    const tone     = TONE_VALUES.includes(body.tone)         ? body.tone     as TemplateTone     : undefined
    const length   = LENGTH_VALUES.includes(body.length)     ? body.length   as TemplateLength   : undefined
    const goal     = GOAL_VALUES.includes(body.goal)         ? body.goal     as TemplateGoal     : undefined

    // Prompt vira opcional SÓ quando tem brandId — porque aí o brand context
    // (web search) já dá material concreto pra IA escrever em cima. Na Templates
    // page (sem brand), goal sozinho deixaria o template muito genérico — então
    // ainda exigimos o prompt mínimo.
    const hasBrandId = !!body.brandId && Types.ObjectId.isValid(String(body.brandId))
    if ((!rawPrompt || rawPrompt.length < 5) && !hasBrandId) {
      return res.status(400).json({ error: "prompt_too_short", min: 5 })
    }
    const language = LANGUAGE_VALUES.includes(body.language) ? body.language as TemplateLanguage : undefined
    const format   = FORMAT_VALUES.includes(body.format)     ? body.format   as TemplateFormat   : undefined
    const emoji    = EMOJI_VALUES.includes(body.emoji)       ? body.emoji    as TemplateEmoji    : undefined

    // Brand context opcional — vem do BrandPopup quando gera "ad-hoc" pra uma
    // brand específica. Usa cache + web search por baixo (60 dias TTL).
    // Falha silenciosa: se não conseguir, gerador roda sem o contexto.
    const rawBrandId = String(body.brandId || "").trim()
    let brandContext: string | null = null
    if (rawBrandId && Types.ObjectId.isValid(rawBrandId)) {
      const ctx = await getBrandAiContext(rawBrandId)
      brandContext = ctx.summary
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

    const { template: generated, usage, raw } = await generateTemplate({
      prompt: rawPrompt, type,
      tone, length, goal, language, format, emoji,
      availableVars,
      brandContext: brandContext || undefined,
      // BrandPopup gera draft one-off (não salva como template) → economiza
      // tokens omitindo o "name" no schema.
      includeName: !hasBrandId,
      apiKey,
    })

    // Cobra créditos pelo total de tokens (input + output).
    const cost = tokensToCredits(usage.totalTokens)
    const creditsAfter = await chargeAiCredits(userId, cost)

    // Log de auditoria — fire-and-forget (não bloqueia o response)
    AiUsageLog.create({
      userId,
      feature:  "template_generate",
      provider: "openai",
      model:    "gpt-4o-mini",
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
        // Permite filtrar no AdmAiLogs por "brand-specific" vs "generic template".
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
          temperature: raw.request.temperature,
          messages:    raw.request.messages,
        },
        responseContent: raw.responseContent,
      },
    }).catch((err) => console.error("[ai-log] failed to write usage log:", err))

    // Silent persistence: salva a config usada como defaults pro próximo abrir.
    // Strings vazias = "Auto". `type` não é persistido (vem do contexto de criação).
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
