import mongoose from "mongoose"
import { AiProviderUsage } from "../models/aiProviderUsage.js"

type Provider = "voyage" | "openai"
type Unit = "token" | "minute"

/**
 * Persist metered provider usage that is not represented by an LLM agent step.
 * These are rate-based estimates, not invoice data. Never pass prompt/audio text.
 */
export async function recordAiProviderUsage(input: {
  userId?: string | null
  traceId?: string | null
  provider: Provider
  operation: string
  model: string
  unit: Unit
  quantity: number
  durationMs?: number
  status?: "succeeded" | "failed"
  providerRequestId?: string | null
  errorCode?: string | null
}) {
  try {
    const quantity = Number(input.quantity)
    if (!Number.isFinite(quantity) || quantity < 0) return

    const voyageOverride = process.env.VOYAGE_COST_PER_MILLION_TOKENS_USD?.trim()
    const voyageModel = String(input.model || "").toLowerCase()
    const defaultVoyageRatePerMillion = voyageModel.includes("lite") ? 0.02 : voyageModel === "voyage-4" ? 0.06 : 0.12
    const configuredRate = input.provider === "voyage"
      ? Number(voyageOverride || defaultVoyageRatePerMillion) / 1_000_000
      : Number(process.env.OPENAI_TRANSCRIPTION_COST_PER_MINUTE_USD?.trim() || 0.0045)
    const rate = Number.isFinite(configuredRate) && configuredRate >= 0 ? configuredRate : null
    const estimatedCostUsd = rate == null ? null : quantity * rate
    const rawUserId = String(input.userId || "")

    await AiProviderUsage.create({
      userId: mongoose.isValidObjectId(rawUserId) ? new mongoose.Types.ObjectId(rawUserId) : null,
      traceId: String(input.traceId || "").replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 80) || null,
      provider: input.provider,
      operation: String(input.operation || "provider_usage").slice(0, 100),
      model: String(input.model || "unknown").slice(0, 100),
      unit: input.unit,
      quantity,
      unitRateUsd: rate,
      estimatedCostUsd,
      durationMs: Math.max(0, Number(input.durationMs) || 0),
      status: input.status || "succeeded",
      providerRequestId: String(input.providerRequestId || "").replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 120) || null,
      errorCode: String(input.errorCode || "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 100) || null,
      createdAt: new Date(),
    })
  } catch (error: any) {
    // Usage recording must not make a provider-backed feature fail.
    console.error("[ai-provider-usage] could not persist usage", input.provider, error?.name || "database_error")
  }
}
