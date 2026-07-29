// Geração por IA do email inicial de campanha.
//
// Usa EXATAMENTE o mesmo caminho do BrandPopup (POST /templates/ai-generate com
// brandId): contexto web-cached da brand + generateTemplate + cobrança por
// tokens. A diferença é o gatilho — aqui é o dispatcher, não um clique.
//
// Contrato de erro: nunca lança pra falha esperada. Devolve um `status` que o
// dispatcher usa pra decidir:
//   ok                 → usa subject/body
//   credits_exhausted  → PAUSA a campanha (decisão de produto: não enviar algo
//                        que o usuário não escolheu)
//   not_configured     → idem pausa: sem OPENAI_API_KEY nada vai gerar
//   failed             → erro transitório (rede/provider). Pula ESTE contato e
//                        tenta de novo no próximo tick — não pausa a campanha.

import { User } from "../models/user.js"
import { AiUsageLog } from "../models/aiUsageLog.js"
import { precheckAiCredits, chargeAiCredits, tokensToCredits } from "./aiCredits.js"
import { getBrandAiContext } from "./brandAiContext.js"
import { generateTemplate } from "./aiTemplateGenerator.js"
import { buildSocialVars } from "../lib/socialTemplateVars.js"

export type CampaignAiResult =
  | { status: "ok"; subject: string; body: string; cost: number; remaining: number }
  | { status: "credits_exhausted"; remaining: 0 }
  | { status: "not_configured" }
  | { status: "failed"; reason: string }

/**
 * Estimativa de custo por email gerado. Usada pra dizer ao usuário quantos
 * envios os créditos dele ainda cobrem — o número exato só é conhecido depois
 * da chamada (depende dos tokens da resposta).
 *
 * Base: system prompt (~490 tokens) + vars + contexto da brand + saída (até 900).
 */
export const AI_EMAIL_ESTIMATED_COST = 15

/**
 * Gera o email INICIAL pra um par (user, brand).
 *
 * @param userDoc  user já carregado (precisa de plan, stripe, aiCreditsUsage,
 *                 aiGeneratorDefaults e os campos sociais pras variáveis)
 */
export async function generateCampaignEmail({
  userDoc,
  brandId,
  prompt,
  options,
}: {
  userDoc: any
  brandId: string
  prompt: string
  /** campaign.aiGeneration — tone/length/goal/language/format/emoji. */
  options?: AiOptions
}): Promise<CampaignAiResult> {
  return runGeneration({ userDoc, brandId, prompt, type: "initial", options })
}

/** Controles de personalização — os mesmos do popup de contato. */
export type AiOptions = {
  tone?: string
  length?: string
  goal?: string
  language?: string
  format?: string
  emoji?: string
}

/** Remove tags/entidades pra passar o email anterior como texto pro modelo. */
function htmlToPlain(html: string): string {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Gera um FOLLOW-UP pra uma conversa já existente.
 *
 * Recebe o email anterior pra que o modelo não repita o mesmo ângulo — é o
 * que diferencia um follow-up útil de um "só passando pra lembrar".
 */
export async function generateCampaignFollowup({
  userDoc,
  brandId,
  campaignPrompt,
  previousHtml,
  stepNumber,
  options,
}: {
  userDoc: any
  brandId: string
  campaignPrompt: string
  previousHtml: string
  stepNumber: number
  options?: AiOptions
}): Promise<CampaignAiResult> {
  const previous = htmlToPlain(previousHtml).slice(0, 1200)
  const parts = [
    `This is follow-up #${stepNumber} in an email thread the brand has not replied to.`,
    "Write a SHORT nudge that adds a new angle — do not repeat the previous email.",
    campaignPrompt.trim() ? `Original campaign goal: ${campaignPrompt.trim()}` : "",
    previous ? `Previous email you sent:\n"""${previous}"""` : "",
  ].filter(Boolean)

  return runGeneration({
    userDoc,
    brandId,
    prompt: parts.join("\n\n"),
    type: "followup",
    options,
  })
}

async function runGeneration({
  userDoc,
  brandId,
  prompt,
  type,
  options = {},
}: {
  userDoc: any
  brandId: string
  prompt: string
  type: "initial" | "followup"
  options?: AiOptions
}): Promise<CampaignAiResult> {
  const userId = String(userDoc._id)

  // 1) Créditos — barra ANTES de gastar chamada no provider
  const credits = precheckAiCredits(userDoc)
  if (!credits.allowed) return { status: "credits_exhausted", remaining: 0 }

  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) {
    console.error("[campaign-ai] OPENAI_API_KEY not configured")
    return { status: "not_configured" }
  }

  try {
    // 2) Contexto da brand — mesmo helper do BrandPopup (cache 60d + web search).
    //    Falha silenciosa: sem contexto o gerador ainda escreve, só menos específico.
    const ctx = await getBrandAiContext(brandId)
    const brandContext = ctx.summary || undefined

    // 3) Personalização: o que a campanha definiu tem precedência; se ficou em
    //    "Auto", cai nos defaults do usuário (mesma fonte do BrandPopup).
    const d = userDoc.aiGeneratorDefaults || {}
    const pick = (campaignValue: any, userDefault: any) => {
      const v = campaignValue && String(campaignValue).trim()
        ? campaignValue
        : userDefault
      return v && String(v).trim() ? String(v) : undefined
    }

    // 4) Variáveis disponíveis — só as que o user tem preenchidas, senão
    //    viram placeholders mortos no email final.
    const allVars = buildSocialVars(userDoc)
    const availableVars = Object.entries(allVars)
      .filter(([, v]) => v && String(v).trim())
      .map(([k]) => k)

    const { template: generated, usage, raw } = await generateTemplate({
      prompt: String(prompt || "").trim(),
      type,
      tone:     pick(options.tone,     d.tone)     as any,
      length:   pick(options.length,   d.length)   as any,
      goal:     pick(options.goal,     d.goal)     as any,
      language: pick(options.language, d.language) as any,
      format:   pick(options.format,   d.format)   as any,
      emoji:    pick(options.emoji,    d.emoji)    as any,
      availableVars,
      brandContext,
      // Draft one-off, igual ao BrandPopup — sem "name" economiza tokens.
      includeName: false,
      apiKey,
    })

    if (!generated?.body) return { status: "failed", reason: "empty_generation" }

    // 5) Cobra pelos tokens realmente usados
    const cost = tokensToCredits(usage.totalTokens)
    const after = await chargeAiCredits(userId, cost)

    // 6) Auditoria — fire-and-forget, não bloqueia o envio
    AiUsageLog.create({
      userId,
      feature:  "campaign_email",
      provider: "openai",
      model:    "gpt-4o-mini",
      input:    { prompt: String(prompt || ""), type, brandId },
      output:   { subject: generated.subject, body: generated.body },
      tokens: {
        prompt:     usage.promptTokens,
        completion: usage.completionTokens,
        total:      usage.totalTokens,
      },
      credits: { cost, balanceAfter: after.remaining },
      raw: {
        request: {
          model:       raw.request.model,
          temperature: raw.request.temperature,
          messages:    raw.request.messages,
        },
        responseContent: raw.responseContent,
      },
    }).catch((err) => console.error("[campaign-ai] failed to write usage log:", err))

    return {
      status:    "ok",
      subject:   generated.subject || "",
      body:      generated.body,
      cost,
      remaining: after.remaining,
    }
  } catch (err: any) {
    console.error("[campaign-ai] generation failed:", err?.message || err)
    return { status: "failed", reason: String(err?.message || "generation_failed") }
  }
}

/**
 * Quantos emails com IA os créditos restantes ainda cobrem (estimativa).
 * Usado nos avisos da UI — tanto no formulário quanto no dashboard.
 */
export function estimateAiEmailsLeft(remaining: number): number {
  if (!remaining || remaining <= 0) return 0
  return Math.floor(remaining / AI_EMAIL_ESTIMATED_COST)
}

/** Carrega o user com os campos que generateCampaignEmail precisa. */
export async function loadUserForAi(userId: string) {
  return User.findById(userId).lean() as any
}
