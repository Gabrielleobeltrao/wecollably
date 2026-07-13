/**
 * Brand AI context — cache de resumo gerado via web search.
 *
 * Fluxo:
 *  - 1ª chamada por brand: chama OpenAI Responses API com web_search_preview
 *    tool pra LLM pesquisar a marca na web. Salva o resultado em
 *    `Brand.description` (campo único — economia de storage + sempre fresca).
 *    `Brand.aiContext.fetchedAt` guarda quando foi a última busca.
 *  - Próximas chamadas: lê `Brand.description` se fetchedAt < TTL. Zero custo extra.
 *  - Falha silenciosa: se Responses API der erro ou timeout, retorna null e
 *    o gerador de email cai pro fluxo sem brand context (graceful degrade).
 *
 * Não cobra créditos do user — custo absorvido pela org (cache por brand).
 */

import { Brand, type BrandDocument } from "../models/brand.js"
import { AiUsageLog } from "../models/aiUsageLog.js"

const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses"
const MODEL = "gpt-4o-mini"
// "low" mantém custo de search ~$10/1k. "medium" puxa mais páginas (~$25/1k).
const SEARCH_CONTEXT_SIZE: "low" | "medium" | "high" = "low"

// TTL configurável via env (default 60 dias). Brands famosas mudam pouco em
// 60 dias; vale o trade-off de cache vs frescor.
const TTL_DAYS = Math.max(1, Number(process.env.BRAND_AI_CONTEXT_TTL_DAYS) || 60)
const TTL_MS = TTL_DAYS * 24 * 60 * 60 * 1000

const SYSTEM_PROMPT = `You research consumer brands for content creators who are about to pitch them via email. Write a TIGHT briefing — strictly 100–150 words, two short paragraphs max — covering only the essentials a creator needs:
- Brand positioning, voice, and core niche
- One or two main product lines (evergreen — no date needed, these are just "what they sell")
- Type of creator content they typically partner with

RECENCY RULE — this is the part that has been going wrong, follow it exactly:
- You will be told today's date. Only mention a launch, campaign, collab, or news item if it happened within the last 6 months of that date.
- Anything older than 6 months is NOT "recent" — it's just an existing product. Either fold it into the evergreen product-line description (no time framing at all) or leave it out entirely. Never say "recently launched", "just dropped", "new collection" etc. about something older than 6 months.
- If you DO mention a time-bound item, you MUST state the actual month and year in the text itself (e.g. "In March 2026, they launched..."). Never use relative phrasing like "recently" or "last year" with no date attached — downstream readers cannot verify recency from vague words alone, only from an explicit date.
- If you find no launch/campaign within the last 6 months, simply omit that part of the briefing. Do not stretch older news to fill the space.

Skip exhaustive history, founder bios, mission-statement fluff, and anything a generic search would already surface.

STRICT FORMAT RULES — these are non-negotiable:
- WRITE THE BRIEFING IN ENGLISH ONLY, regardless of the brand's country or the input language. This briefing is stored as reusable context — translation is a separate step downstream.
- ABSOLUTELY NO URLs, links, citations, or source mentions. Do not write things like "(source.com)" or "[brand.com](url)" or "according to <site>". NEVER reference where you got the info — just state it as fact.
- NO markdown syntax at all: no [], no (), no **, no _, no #, no >, no backticks.
- NO bullet points or numbered lists — flowing prose only, in one or two paragraphs.
- NO marketing fluff like "iconic", "leading", "renowned", "the go-to".
- NO speculation. If you can't find solid info, return exactly: NO_DATA

Output: plain text only. Just the briefing, nothing else.`

export type BrandAiContextResult =
  | { summary: string; reason: null }
  | { summary: null;   reason: string }

/**
 * Retorna o summary da brand pro gerador de email. Lê do cache se válido,
 * senão busca via web search e popula o cache.
 *
 * @param opts.force - ignora o cache e força uma nova busca. Usado pelo admin
 *   pra invalidar manualmente (ex: brand mudou de posicionamento).
 * @returns objeto com summary OU reason (motivo da falha — útil pra debug no admin).
 */
export async function getBrandAiContext(
  brandId: string,
  opts?: { force?: boolean },
): Promise<BrandAiContextResult> {
  const brand = await Brand.findById(brandId).lean<BrandDocument>()
  if (!brand) return { summary: null, reason: "brand_not_found" }

  // Cache hit dentro do TTL — usa a description atual (pode ter sido editada
  // pelo admin depois do fetch original, mas isso é OK: o texto curado vale mais).
  if (!opts?.force) {
    const fetchedAt = brand.aiContext?.fetchedAt
    if (brand.description && fetchedAt) {
      const age = Date.now() - new Date(fetchedAt).getTime()
      if (age < TTL_MS) return { summary: brand.description, reason: null }
    }
  }

  // Cache miss — fetch via Responses API
  const result = await fetchBrandSummary({ name: brand.name, tags: brand.tags })
  if (!result.summary) return result

  // Persiste como description + marca a data de busca
  await Brand.updateOne(
    { _id: brand._id },
    {
      $set: {
        description:           result.summary,
        "aiContext.fetchedAt": new Date(),
        "aiContext.source":    "openai_web_search",
      },
    },
  )

  return result
}

/**
 * Pura: faz a busca web sem persistir. Usado pelo endpoint de preview quando
 * o admin está criando uma brand nova (sem _id ainda).
 */
export async function fetchBrandSummary(
  args: { name: string; tags?: string[] },
): Promise<BrandAiContextResult> {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) {
    console.warn("[brandAiContext] OPENAI_API_KEY not set, skipping web search")
    return { summary: null, reason: "openai_key_missing" }
  }

  const name = args.name?.trim()
  if (!name || name.length < 2) {
    return { summary: null, reason: "brand_name_required" }
  }

  const tagsLine = args.tags?.length ? ` (categories: ${args.tags.join(", ")})` : ""
  // Ancora a LLM na data real — sem isso ela não tem como julgar se um launch
  // é "recente" (o próprio corte de conhecimento do modelo não é confiável
  // pra isso, e sem data explícita ela puxa qualquer notícia encontrada).
  const todayStr = new Date().toISOString().slice(0, 10)
  const userPrompt = `Today's date is ${todayStr}. Research the brand "${name}"${tagsLine} and write the briefing following the system prompt rules — apply the 6-month recency window relative to today's date above. Output strictly in English.`

  try {
    const resp = await fetch(OPENAI_RESPONSES_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MODEL,
        tools: [{ type: "web_search_preview", search_context_size: SEARCH_CONTEXT_SIZE }],
        instructions: SYSTEM_PROMPT,
        input: userPrompt,
        // Cap de saída: 150 palavras ≈ 220 tokens. 300 dá margem mas força brevidade.
        max_output_tokens: 300,
      }),
    })

    if (!resp.ok) {
      const text = await resp.text().catch(() => "")
      console.error(`[brandAiContext] OpenAI ${resp.status}:`, text.slice(0, 500))
      let detail = `openai_http_${resp.status}`
      try {
        const parsed = JSON.parse(text)
        if (parsed?.error?.message) detail = String(parsed.error.message).slice(0, 200)
        else if (parsed?.error?.code) detail = String(parsed.error.code)
      } catch {}
      return { summary: null, reason: detail }
    }

    const data: any = await resp.json()
    const summary = extractOutputText(data)
    if (!summary) {
      console.error("[brandAiContext] empty output:", JSON.stringify(data).slice(0, 500))
      return { summary: null, reason: "empty_response" }
    }
    if (summary.trim() === "NO_DATA") {
      return { summary: null, reason: "no_data_found" }
    }

    // Hard cap em ~1000 chars (~150 palavras) — proteção caso a LLM ignore o
    // limite de palavras no system prompt. Mantém o pitch focado.
    const cleaned = sanitizeBriefing(summary).slice(0, 1000)
    const usage = data?.usage || {}

    // Log de auditoria — fire-and-forget
    AiUsageLog.create({
      userId:  null,
      feature: "brand_context_fetch",
      provider: "openai",
      model:    MODEL,
      input:   { brandName: name, tags: args.tags || [] },
      output:  { summary: cleaned },
      tokens: {
        prompt:     Number(usage.input_tokens)  || 0,
        completion: Number(usage.output_tokens) || 0,
        total:      Number(usage.total_tokens)  || 0,
      },
      credits: { cost: 0, balanceAfter: 0 },
      raw: { responseContent: JSON.stringify(data).slice(0, 8000) },
    }).catch((err) => console.error("[brandAiContext] failed to log:", err))

    return { summary: cleaned, reason: null }
  } catch (err: any) {
    console.error("[brandAiContext] fetch failed:", err)
    return { summary: null, reason: `fetch_failed: ${err?.message || "unknown"}` }
  }
}

/**
 * Tira citações markdown ("([domain.com](https://...))" ou "[texto](url)"),
 * URLs soltas, e referências do tipo "according to ...". A LLM costuma ignorar
 * a instrução "no citations" quando usa web_search, então o filtro garante que
 * o cache nunca guarde link — independente do que o modelo retornar.
 */
function sanitizeBriefing(text: string): string {
  return text
    // "([texto](url))" inteiro com parens externos — formato preferido pela LLM
    .replace(/\s*\(\[[^\]]*?\]\([^)]*?\)\)/g, "")
    // "[texto](url)" solto, sem parens
    .replace(/\[[^\]]*?\]\([^)]*?\)/g, "")
    // URLs nuas (http/https/www.)
    .replace(/\bhttps?:\/\/\S+/gi, "")
    .replace(/\bwww\.\S+/gi, "")
    // "(domain.com)" ou "(brand.com/path)" — domínios soltos em parens
    .replace(/\s*\([a-z0-9-]+(?:\.[a-z]{2,})+(?:\/\S*)?\)/gi, "")
    // espaços duplos / linhas vazias que sobram
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .trim()
}

/**
 * Responses API devolve `output: [{type:"message", content:[{type:"output_text", text:"..."}]}]`.
 * Pega o primeiro texto não-vazio. Ignora itens de tool call (web_search).
 */
function extractOutputText(data: any): string | null {
  const output = Array.isArray(data?.output) ? data.output : []
  for (const item of output) {
    if (item?.type !== "message") continue
    const content = Array.isArray(item.content) ? item.content : []
    for (const c of content) {
      if (c?.type === "output_text" && typeof c.text === "string" && c.text.trim()) {
        return c.text
      }
    }
  }
  // Fallback: tenta output_text shortcut (alguns SDKs preenchem)
  if (typeof data?.output_text === "string" && data.output_text.trim()) return data.output_text
  return null
}
