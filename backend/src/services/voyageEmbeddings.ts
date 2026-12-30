import { randomUUID } from "node:crypto"
import { recordAiProviderUsage } from "./aiProviderUsage.js"
import { estimateAiProviderTokenCostUsd } from "./aiModelCosts.js"
import { reserveAiCredits, reconcileAiCreditReservation, releaseAiCreditReservation } from "./aiCredits.js"

const VOYAGE_EMBEDDINGS_URL = "https://api.voyageai.com/v1/embeddings"
const DEFAULT_MODEL = "voyage-4-lite"

export type VoyageInputType = "document" | "query"
export type VoyageEmbedding = { vector: number[]; model: string; dimensions: number }
export type VoyageUsageContext = {
  userId?: string | null
  traceId?: string | null
  operation?: string
  onUsage?: (tokens: number, model: string) => void
  onFailure?: (reason: string) => void
  onTrace?: (event: { operation: string; status: "started" | "succeeded" | "failed" | "blocked"; model: string; tokens?: number; durationMs?: number; providerRequestId?: string | null; errorCode?: string }) => void
}

export function getVoyageEmbeddingModel() {
  return process.env.VOYAGE_EMBEDDING_MODEL?.trim() || DEFAULT_MODEL
}

export function getVoyageExpectedEmbeddingDimensions(model = getVoyageEmbeddingModel()) {
  return model === "voyage-4-lite" ? 1024 : null
}

export function isVoyageConfigured() {
  return Boolean(process.env.VOYAGE_API_KEY?.trim())
}

export function getVoyageVectorIndexName() {
  return process.env.VOYAGE_VECTOR_INDEX?.trim() || "ai_email_analysis_vector"
}

export function getVoyageBrandVectorIndexName() {
  return process.env.VOYAGE_BRAND_VECTOR_INDEX?.trim() || "brand_ai_context_vector"
}

export type AtlasVectorIndexStatus = {
  ready: boolean
  reason: "voyage_not_configured" | "atlas_index_metadata_unavailable" | "atlas_vector_index_missing" | "atlas_vector_index_not_ready" | "atlas_vector_path_missing" | "atlas_vector_dimensions_mismatch" | "atlas_vector_index_ready"
  indexName: string
  dimensions: number | null
}

/** Read Atlas Vector Search state directly; environment toggles cannot mask a ready index. */
export async function inspectAtlasVectorIndex(input: {
  collection: any
  indexName: string
  vectorPath: string
  expectedDimensions?: number | null
}): Promise<AtlasVectorIndexStatus> {
  const base = { indexName: input.indexName }
  if (!isVoyageConfigured()) return { ...base, ready: false, reason: "voyage_not_configured", dimensions: null }
  let indexes: any[]
  try {
    indexes = await input.collection.listSearchIndexes().toArray()
  } catch {
    return { ...base, ready: false, reason: "atlas_index_metadata_unavailable", dimensions: null }
  }
  const index = indexes.find((candidate) => String(candidate?.name || "") === input.indexName)
  if (!index) return { ...base, ready: false, reason: "atlas_vector_index_missing", dimensions: null }
  const state = String(index.status || "").toUpperCase()
  if (index.queryable === false || (state && state !== "READY")) {
    return { ...base, ready: false, reason: "atlas_vector_index_not_ready", dimensions: null }
  }
  const definition = index.latestDefinition || index.definition || {}
  const fields = Array.isArray(definition.fields) ? definition.fields : []
  const vectorField = fields.find((field: any) => field?.type === "vector" && field?.path === input.vectorPath)
  if (!vectorField) return { ...base, ready: false, reason: "atlas_vector_path_missing", dimensions: null }
  const dimensions = Number(vectorField.numDimensions)
  if (!Number.isInteger(dimensions) || dimensions < 1) {
    return { ...base, ready: false, reason: "atlas_vector_dimensions_mismatch", dimensions: null }
  }
  if (input.expectedDimensions && dimensions !== input.expectedDimensions) {
    return { ...base, ready: false, reason: "atlas_vector_dimensions_mismatch", dimensions }
  }
  return { ...base, ready: true, reason: "atlas_vector_index_ready", dimensions }
}

export async function hasCompatibleVoyageEmbeddings(input: {
  collection: any
  match: Record<string, unknown>
  dimensionsField: string
  embeddingField: string
  modelField: string
  model: string
  dimensions: number
}): Promise<boolean> {
  try {
    return await input.collection.countDocuments({
      ...input.match,
      [input.embeddingField]: { $exists: true },
      [input.dimensionsField]: input.dimensions,
      [input.modelField]: input.model,
    }, { maxTimeMS: 5_000 }) > 0
  } catch {
    return false
  }
}

/**
 * Voyage is an optional semantic-search layer. Never log source email text or
 * provider response bodies; callers must also have explicit inbox/embedding
 * consent before sending message content here.
 */
export async function createVoyageEmbeddings(inputs: string[], inputType: VoyageInputType, context: VoyageUsageContext = {}): Promise<Array<VoyageEmbedding | null>> {
  const apiKey = process.env.VOYAGE_API_KEY?.trim()
  const texts = inputs.map((input) => String(input || "").trim().slice(0, 12_000))
  if (!texts.length) return []
  const model = getVoyageEmbeddingModel()
  const operation = context.operation || `embedding_${inputType}`
  const startedAt = Date.now()
  const trace = (event: Parameters<NonNullable<VoyageUsageContext["onTrace"]>>[0]) => { try { context.onTrace?.(event) } catch { /* Tracing cannot change provider behavior. */ } }
  if (!apiKey) {
    trace({ operation, status: "blocked", model, errorCode: "voyage_not_configured" })
    return texts.map(() => null)
  }
  let reservationId: string | null = null
  if (context.userId) {
    const estimatedTokens = texts.reduce((sum, text) => sum + Math.ceil(text.length / 3.5), 0)
    const estimatedCostUsd = estimateAiProviderTokenCostUsd("voyage", model, estimatedTokens)
    if (estimatedCostUsd == null) {
      context.onFailure?.("ai_tariff_unavailable")
      trace({ operation, status: "blocked", model, errorCode: "ai_tariff_unavailable" })
      return texts.map(() => null)
    }
    try {
      const reservation = await reserveAiCredits({
        userId: context.userId, estimatedCostUsd,
        eventKey: `voyage:${context.traceId || randomUUID()}:${operation}`,
        category: operation.includes("inbox") ? "inbox_embedding" : "embedding",
        provider: "voyage", model,
      })
      reservationId = reservation.reservationId
    } catch (error: any) {
      const code = String(error?.message || "ai_credits_exhausted")
      context.onFailure?.(code)
      trace({ operation, status: "blocked", model, errorCode: code })
      await recordAiProviderUsage({ userId: context.userId, traceId: context.traceId, provider: "voyage", operation, model, unit: "token", quantity: 0, status: "failed", errorCode: code })
      return texts.map(() => null)
    }
  }
  trace({ operation, status: "started", model })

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
    const errorCode = error?.name === "TimeoutError" ? "voyage_timeout" : "voyage_network_error"
    if (reservationId) await releaseAiCreditReservation(reservationId, errorCode).catch(() => undefined)
    context.onFailure?.(errorCode)
    await recordAiProviderUsage({ userId: context.userId, traceId: context.traceId, provider: "voyage", operation, model, unit: "token", quantity: 0, durationMs: Date.now() - startedAt, status: "failed", errorCode })
    trace({ operation, status: "failed", model, durationMs: Date.now() - startedAt, errorCode })
    return texts.map(() => null)
  }
  if (!response.ok) {
    console.error("[voyage] embedding request failed", response.status)
    const errorCode = `voyage_http_${response.status}`
    if (reservationId) await releaseAiCreditReservation(reservationId, errorCode).catch(() => undefined)
    const providerRequestId = response.headers.get("x-request-id")
    context.onFailure?.(errorCode)
    await recordAiProviderUsage({ userId: context.userId, traceId: context.traceId, provider: "voyage", operation, model, unit: "token", quantity: 0, durationMs: Date.now() - startedAt, status: "failed", providerRequestId, errorCode })
    trace({ operation, status: "failed", model, durationMs: Date.now() - startedAt, providerRequestId, errorCode })
    return texts.map(() => null)
  }
  const data: any = await response.json().catch(() => null)
  const totalTokens = Number(data?.usage?.total_tokens)
  if (!Number.isFinite(totalTokens) || totalTokens < 0) context.onFailure?.("voyage_usage_missing")
  if (Number.isFinite(totalTokens) && totalTokens >= 0) {
    if (reservationId) {
      const actualCostUsd = estimateAiProviderTokenCostUsd("voyage", String(data?.model || model), totalTokens)
      if (actualCostUsd == null) await releaseAiCreditReservation(reservationId, "ai_tariff_unavailable").catch(() => undefined)
      else await reconcileAiCreditReservation({ reservationId, actualCostUsd, inputTokens: totalTokens })
      reservationId = null
    }
    await recordAiProviderUsage({
      userId: context.userId,
      traceId: context.traceId,
      provider: "voyage",
      operation,
      model: String(data?.model || model),
      unit: "token",
      quantity: totalTokens,
      durationMs: Date.now() - startedAt,
      providerRequestId: response.headers.get("x-request-id"),
    })
    context.onUsage?.(totalTokens, String(data?.model || model))
    trace({ operation, status: "succeeded", model: String(data?.model || model), tokens: totalTokens, durationMs: Date.now() - startedAt, providerRequestId: response.headers.get("x-request-id") })
  } else {
    if (reservationId) await releaseAiCreditReservation(reservationId, "voyage_usage_missing").catch(() => undefined)
    await recordAiProviderUsage({ userId: context.userId, traceId: context.traceId, provider: "voyage", operation, model: String(data?.model || model), unit: "token", quantity: 0, durationMs: Date.now() - startedAt, status: "failed", providerRequestId: response.headers.get("x-request-id"), errorCode: "voyage_usage_missing" })
    trace({ operation, status: "failed", model: String(data?.model || model), durationMs: Date.now() - startedAt, providerRequestId: response.headers.get("x-request-id"), errorCode: "voyage_usage_missing" })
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
