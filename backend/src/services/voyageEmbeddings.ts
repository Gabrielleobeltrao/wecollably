import { recordAiProviderUsage } from "./aiProviderUsage.js"

const VOYAGE_EMBEDDINGS_URL = "https://api.voyageai.com/v1/embeddings"
const DEFAULT_MODEL = "voyage-4-lite"

export type VoyageInputType = "document" | "query"
export type VoyageEmbedding = { vector: number[]; model: string; dimensions: number }
export type VoyageUsageContext = { userId?: string | null; operation?: string }

export function getVoyageEmbeddingModel() {
  return process.env.VOYAGE_EMBEDDING_MODEL?.trim() || DEFAULT_MODEL
}

export function isVoyageConfigured() {
  return Boolean(process.env.VOYAGE_API_KEY?.trim())
}

export function isVoyageVectorSearchConfigured() {
  return isVoyageConfigured() && process.env.VOYAGE_VECTOR_SEARCH_ENABLED === "true"
}

export function getVoyageVectorIndexName() {
  return process.env.VOYAGE_VECTOR_INDEX?.trim() || "ai_email_analysis_vector"
}

export function isVoyageBrandVectorSearchConfigured() {
  return isVoyageConfigured() && process.env.VOYAGE_BRAND_VECTOR_SEARCH_ENABLED === "true"
}

export function getVoyageBrandVectorIndexName() {
  return process.env.VOYAGE_BRAND_VECTOR_INDEX?.trim() || "brand_ai_context_vector"
}

/**
 * Voyage is an optional semantic-search layer. Never log source email text or
 * provider response bodies; callers must also have explicit inbox/embedding
 * consent before sending message content here.
 */
export async function createVoyageEmbeddings(inputs: string[], inputType: VoyageInputType, context: VoyageUsageContext = {}): Promise<Array<VoyageEmbedding | null>> {
  const apiKey = process.env.VOYAGE_API_KEY?.trim()
  const texts = inputs.map((input) => String(input || "").trim().slice(0, 12_000))
  if (!apiKey || !texts.length) return texts.map(() => null)
  const model = getVoyageEmbeddingModel()

  let response: Response
  try {
    response = await fetch(VOYAGE_EMBEDDINGS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ input: texts, model, input_type: inputType, output_dtype: "float" }),
    })
  } catch (error: any) {
    console.error("[voyage] embedding request unavailable", error?.name || "network_error")
    return texts.map(() => null)
  }
  if (!response.ok) {
    console.error("[voyage] embedding request failed", response.status)
    return texts.map(() => null)
  }
  const data: any = await response.json().catch(() => null)
  const totalTokens = Number(data?.usage?.total_tokens)
  if (Number.isFinite(totalTokens) && totalTokens >= 0) {
    await recordAiProviderUsage({
      userId: context.userId,
      provider: "voyage",
      operation: context.operation || `embedding_${inputType}`,
      model: String(data?.model || model),
      unit: "token",
      quantity: totalTokens,
    })
  }
  return texts.map((_text, index) => {
    const vector = data?.data?.[index]?.embedding
    if (!Array.isArray(vector) || !vector.length || vector.some((value: unknown) => !Number.isFinite(Number(value)))) return null
    return { vector: vector.map(Number), model: String(data?.model || model), dimensions: vector.length }
  })
}

export async function createVoyageEmbedding(input: string, inputType: VoyageInputType, context: VoyageUsageContext = {}): Promise<VoyageEmbedding | null> {
  return (await createVoyageEmbeddings([input], inputType, context))[0] || null
}
