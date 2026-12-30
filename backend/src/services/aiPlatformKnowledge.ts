import { AiKnowledgeDocument } from "../models/aiKnowledgeDocument.js"
import { createVoyageEmbedding, getVoyageEmbeddingModel, isVoyageConfigured, type VoyageUsageContext } from "./voyageEmbeddings.js"

export const AI_PLATFORM_GUARDRAILS = [
  { id: "account-scope", title: "Account data stays account-scoped", detail: "Profile, inbox, templates, and affiliate reads/writes use the signed-in account. A chat message cannot select another account or broaden its access.", enforcement: "Server-side ownership checks and allowlisted operations", source: "Creator account and inbox workflows" },
  { id: "explicit-external-send", title: "External email needs permission and intent", detail: "A prepared draft does not send by itself. Chat sends require the user's explicit request plus the matching saved permission; existing recipient, plan, quota, and anti-spam checks still run.", enforcement: "Existing outreach and inbox send handlers", source: "Brand outreach and inbox workflows" },
  { id: "review-deal-terms", title: "The AI cannot accept a deal", detail: "Paid offers, contracts, required posts, deadlines, usage rights, exclusivity, and uncertain commitments are routed to the creator for review. Only a narrow, separately authorized no-obligation gift acknowledgement can be automatic.", enforcement: "Saved reply-triage metadata plus deterministic policy checks", source: "Inbound reply triage" },
  { id: "confirm-account-changes", title: "Sensitive account changes require confirmation", detail: "Username changes, template mutations, and destructive inbox operations use the existing proposal, confirmation, ownership, and validation flows.", enforcement: "Server-side pending actions and operation allowlists", source: "Account, template, and inbox workflows" },
  { id: "knowledge-is-advisory", title: "Guides never grant permissions", detail: "Published tutorials and playbooks can explain and advise. They cannot override account permissions, plan checks, system safety rules, or authorize a write or send.", enforcement: "Knowledge is context only; action handlers enforce policy", source: "Manager runtime and tool handlers" },
  { id: "no-guaranteed-outcomes", title: "Strategy advice cannot promise results", detail: "PR, paid-campaign, and outreach guidance must describe realistic steps and uncertainty. A playbook is advice, not a guarantee that a brand will reply, send product, or hire a creator.", enforcement: "Manager instruction plus reviewed playbook content", source: "Manager answer policy" },
] as const

export type AiKnowledgeAudience = "creator" | "business"
export type AiKnowledgeHit = {
  id: string
  title: string
  kind: "tutorial" | "playbook"
  topic: string
  audience: "creator" | "business" | "both"
  language: "pt" | "en" | "both"
  tags: string[]
  summary: string
  body: string
  steps: Array<{ title: string; body: string; icon: string; path: string }>
  version: number
  updatedAt: Date | null
  score: number
}

const STOP_WORDS = new Set("a an and are as at be by can do for from how i in is it me my of on or please que quem qual quais quando onde como com da das de do dos e ela ele em essa esse esta estou eu fazer foi help i isso me meu minha no nos o os para por pra que se seu sua the this to um uma voce voces why what which who where when explain show tell".split(" "))

function normalizedText(value: unknown) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9@._/-]+/g, " ").replace(/\s+/g, " ").trim()
}

function tokenize(value: unknown) {
  return normalizedText(value).split(" ").filter((word) => word.length > 1 && !STOP_WORDS.has(word))
}

function contentText(content: any) {
  return [content?.title, content?.topic, content?.summary, content?.body, ...(content?.tags || []), ...(content?.steps || []).flatMap((step: any) => [step?.title, step?.body])]
    .map((value) => String(value || "").trim()).filter(Boolean).join("\n")
}

function cosineSimilarity(left: number[], right: number[]) {
  if (!left.length || left.length !== right.length) return -1
  let dot = 0, leftNorm = 0, rightNorm = 0
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index]
    leftNorm += left[index] ** 2
    rightNorm += right[index] ** 2
  }
  return leftNorm && rightNorm ? dot / Math.sqrt(leftNorm * rightNorm) : -1
}

export function shouldRetrievePlatformKnowledge(prompt: string) {
  const text = normalizedText(prompt)
  if (!text) return false

  // Vector lookup is for guidance, product explanations, and strategy—not a
  // default tax on direct account, inbox, template, or directory operations.
  const asksHowOrWhy = /\b(?:how (?:do i|does|do|can i|should i|to|often|it works|this works)|why (?:does|do|is|are|should|would)|explain|tell me how|guide|tutorial|step by step|steps to|can i|should i|como(?: funciona| que funciona| faco| fazer| posso| devo| usar| configurar)|por que|porque|me explica|me explique|me ensina|guia|tutorial|passo a passo|passos para)\b/.test(text)
  const asksConcept = /\b(?:what is|what are|what does|what do|difference between|o que e|o que sao|o que significa|qual a diferenca|quais as regras|qual a regra)\b/.test(text)
  const asksStrategy = /\b(?:strategy|strategies|best practice|best way|recommendation|recommendations|estrategia|estrategias|melhor forma|recomendacao|recomendacoes|conseguir pr|public relations)\b/.test(text)
  const personalLookup = /\b(?:my|mine|meu|minha|meus|minhas|minha conta|meu perfil)\b/.test(text)
  return asksHowOrWhy || asksStrategy || (asksConcept && !personalLookup)
}

export async function embedAiKnowledgeContent(content: any, userId?: string) {
  if (!isVoyageConfigured()) return { vector: null as number[] | null, model: null as string | null, dimensions: null as number | null }
  const embedding = await createVoyageEmbedding(contentText(content).slice(0, 12_000), "document", { userId, operation: "platform_knowledge_embedding" })
  return embedding
    ? { vector: embedding.vector, model: embedding.model, dimensions: embedding.dimensions }
    : { vector: null, model: null, dimensions: null }
}

export async function searchAiPlatformKnowledge(prompt: string, audience: AiKnowledgeAudience, limit = 4, userId?: string, traceContext: Pick<VoyageUsageContext, "traceId" | "onTrace"> = {}) {
  const empty = { hits: [] as AiKnowledgeHit[], searched: false, semantic: false }
  if (!shouldRetrievePlatformKnowledge(prompt)) return empty

  const docs: any[] = await AiKnowledgeDocument.find({ archivedAt: null, published: { $ne: null }, "published.audience": { $in: [audience, "both"] } })
    .select("slug published publishedVersion publishedAt updatedAt embedding embeddingModel")
    .select("+embedding")
    .sort({ publishedAt: -1, updatedAt: -1 })
    .limit(500)
    .lean()
  if (!docs.length) return { ...empty, searched: true }

  const safeQuery = String(prompt || "").replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]").slice(0, 1000)
  const queryTokens = [...new Set(tokenize(safeQuery))]
  let queryVector: number[] | null = null
  if (isVoyageConfigured() && docs.some((doc) => Array.isArray(doc.embedding) && String(doc.embeddingModel || "") === getVoyageEmbeddingModel())) {
    const queryEmbedding = await createVoyageEmbedding(safeQuery, "query", { userId, operation: "platform_knowledge_search", ...traceContext })
    queryVector = queryEmbedding?.vector || null
  }

  const scored = docs.map((doc) => {
    const content = doc.published || {}
    const searchable = normalizedText(contentText(content))
    const matchingTerms = queryTokens.filter((term) => searchable.includes(term)).length
    const lexical = queryTokens.length ? matchingTerms / queryTokens.length : 0
    const semanticValue = queryVector && Array.isArray(doc.embedding) && String(doc.embeddingModel || "") === getVoyageEmbeddingModel()
      ? cosineSimilarity(queryVector, doc.embedding.map(Number))
      : -1
    const semantic = semanticValue >= 0 ? semanticValue : -1
    const score = semantic >= 0 ? semantic * 0.72 + lexical * 0.28 : lexical
    return { doc, content, lexical, semantic, score }
  }).filter((row) => row.lexical >= 0.12 || row.semantic >= 0.38)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, Math.min(6, limit)))

  const hits: AiKnowledgeHit[] = scored.map(({ doc, content, score }) => ({
    id: String(doc._id),
    title: String(content.title || ""),
    kind: content.kind === "tutorial" ? "tutorial" : "playbook",
    topic: String(content.topic || "General"),
    audience: content.audience || "both",
    language: content.language || "both",
    tags: (Array.isArray(content.tags) ? content.tags : []).map((tag: unknown) => String(tag)).slice(0, 12),
    summary: String(content.summary || "").slice(0, 700),
    body: String(content.body || "").slice(0, 8000),
    steps: (Array.isArray(content.steps) ? content.steps : []).slice(0, 12).map((step: any) => ({
      title: String(step.title || "").slice(0, 120), body: String(step.body || "").slice(0, 1200), icon: String(step.icon || "help"), path: String(step.path || "").slice(0, 240),
    })),
    version: Math.max(1, Number(doc.publishedVersion || 1)),
    updatedAt: doc.publishedAt ? new Date(doc.publishedAt) : doc.updatedAt ? new Date(doc.updatedAt) : null,
    score: Math.round(score * 1000) / 1000,
  }))
  return { hits, searched: true, semantic: queryVector !== null }
}
