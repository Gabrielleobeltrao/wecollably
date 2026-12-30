/**
 * Gerador de templates de email marketing via OpenAI.
 *
 * Diferente do generator de templates de creator → brand (services/aiTemplateGenerator):
 * aqui é PLATAFORMA → USUÁRIO. Tom muda completamente — somos a WeCollably
 * comunicando com criadores sobre o produto (onboarding, novidades, upsells).
 *
 * Não cobra créditos do user — é tooling admin. Cost é absorvido pela org.
 */

import { getAiAgentModelConfig } from "./aiTeamCatalog.js"
import { composeSharedAgentSystemPrompt } from "./aiAgentContext.js"

const AGENT_ID = "platform-marketing-writer" as const
const OPENAI_URL = "https://api.openai.com/v1/chat/completions"

export type MktTone =
  | "friendly" | "professional" | "playful" | "warm" | "urgent" | "casual"
export type MktLength = "tiny" | "short" | "medium" | "long"
export type MktLanguage = "en" | "pt" | "es"

export const MKT_TONE_VALUES:     MktTone[]     = ["friendly", "professional", "playful", "warm", "urgent", "casual"]
export const MKT_LENGTH_VALUES:   MktLength[]   = ["tiny", "short", "medium", "long"]
export const MKT_LANGUAGE_VALUES: MktLanguage[] = ["en", "pt", "es"]

const TONE_LABEL: Record<MktTone, string> = {
  friendly:     "warm and casual, like a peer who's also using the product",
  professional: "polished and informative — like a SaaS announcement",
  playful:      "light and fun, leans into the creator-economy vibe",
  warm:         "encouraging and personal — emphasizes we care about their success",
  urgent:       "direct and time-sensitive — clear call-to-action up top",
  casual:       "short, almost-DM style — no buzzwords, no formalities",
}
const LENGTH_LABEL: Record<MktLength, string> = {
  tiny:   "ultra-short (30–60 words). One paragraph, one CTA.",
  short:  "short (60–120 words). One paragraph + CTA, OR a few bullets + close.",
  medium: "medium (130–220 words). Intro + 1–3 paragraphs/bullets + CTA.",
  long:   "longer (230–320 words). Full announcement with sections.",
}
const LANGUAGE_LABEL: Record<MktLanguage, string> = {
  en: "English",
  pt: "Brazilian Portuguese (Português do Brasil)",
  es: "Spanish (Español neutro)",
}

const SYSTEM_PROMPT = `You are an email-writing assistant for WeCollably,
a SaaS that helps content creators reach out to brands for collaborations.
Your job is to draft marketing emails sent FROM the WeCollably team TO
WeCollably users (creators).

Output a JSON object with EXACTLY these keys:
  - "name":    short internal label for the template (max 60 chars, no emoji)
  - "subject": compelling subject line (max 90 chars)
  - "html":    HTML email body (the content above the auto-injected unsub footer)

HTML body rules:
  - Use only <p>, <strong>, <em>, <br>, <ul>, <li>, <a> tags. No <html>/<head>/<body>.
  - Personalize with placeholders that are auto-filled per recipient:
      {{firstName}}  — recipient's first name
      {{plan}}       — recipient's current plan (Free/Pro/Plus/Max)
      {{platformName}} — "WeCollably"
    Empty placeholders gracefully degrade (don't worry about it).
  - Tone: speak as WeCollably. We never say "amazing", "we're excited to announce",
    or other SaaS clichés. Sound like a small team that actually cares about
    creators making outreach work.
  - Open with a hook — never "Hi {{firstName}}, we hope this email finds you well".
    Lead with what's in it for them or the news.
  - Close with a clear CTA. Use an <a href> link when natural.
  - Don't add a signature line — the footer is auto-injected.
  - Don't include an unsubscribe line — that's auto-injected.
  - Keep paragraphs short. Use <strong> for emphasis, sparingly.

Return ONLY the JSON object. No markdown fences. No commentary.`

function userPrompt(opts: {
  prompt: string
  tone?: MktTone
  length?: MktLength
  language?: MktLanguage
}): string {
  const parts: string[] = []
  parts.push(`Topic / goal of this email: ${opts.prompt}`)
  if (opts.tone)     parts.push(`Tone: ${TONE_LABEL[opts.tone]}`)
  if (opts.length)   parts.push(`Length: ${LENGTH_LABEL[opts.length]}`)
  if (opts.language) parts.push(`Language: ${LANGUAGE_LABEL[opts.language]}`)
  parts.push(`Available placeholders: {{firstName}}, {{plan}}, {{platformName}}`)
  return parts.join("\n")
}

export type GeneratedMarketingTemplate = {
  name: string
  subject: string
  html: string
}

export async function generateMarketingTemplate(opts: {
  prompt: string
  tone?: MktTone
  length?: MktLength
  language?: MktLanguage
  apiKey: string
}): Promise<{
  template: GeneratedMarketingTemplate
  agentId: typeof AGENT_ID
  model: string
  usage: { promptTokens: number; completionTokens: number; totalTokens: number }
}> {
  const modelConfig = getAiAgentModelConfig(AGENT_ID)
  const messages = [
    { role: "system" as const, content: composeSharedAgentSystemPrompt({ agentId: AGENT_ID, systemPrompt: SYSTEM_PROMPT }) },
    { role: "user"   as const, content: userPrompt(opts) },
  ]
  const reqBody = {
    model: modelConfig.model,
    reasoning_effort: modelConfig.reasoningEffort,
    messages,
    store: false,
    response_format: { type: "json_object" } as const,
  }
  const resp = await fetch(OPENAI_URL, {
    method: "POST",
    headers: {
      "Content-Type":  "application/json",
      "Authorization": `Bearer ${opts.apiKey}`,
    },
    body: JSON.stringify(reqBody),
  })
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "")
    const err: any = new Error(`openai_${resp.status}`)
    err.detail = errText.slice(0, 500)
    throw err
  }
  const data: any = await resp.json()
  const content = data?.choices?.[0]?.message?.content || ""
  let parsed: any
  try { parsed = JSON.parse(content) }
  catch { throw new Error("openai_parse_failed") }

  const template: GeneratedMarketingTemplate = {
    name:    String(parsed.name    || "").slice(0, 60).trim()  || "Marketing template",
    subject: String(parsed.subject || "").slice(0, 90).trim()  || "",
    html:    String(parsed.html    || "").trim(),
  }
  if (!template.html) throw new Error("openai_empty_html")

  return {
    template,
    agentId: AGENT_ID,
    model: String(data?.model || modelConfig.model),
    usage: {
      promptTokens:     data?.usage?.prompt_tokens     || 0,
      completionTokens: data?.usage?.completion_tokens || 0,
      totalTokens:      data?.usage?.total_tokens      || 0,
    },
  }
}
