/**
 * Versioned internal provider tariff catalogue. Rates are USD per million
 * tokens. `reasoning` tokens are included in provider-reported output tokens;
 * callers must never add them a second time.
 *
 * Tariff refresh reviewed 2026-12-29 against OpenAI's public API pricing page.
 * Keep the version on every usage event so historic estimates remain stable.
 */
export const AI_TARIFF_VERSION = "2026-12-29.1"

export type AiTokenUsage = {
  inputTokens: number
  outputTokens: number
  cachedInputTokens?: number
  cacheWriteTokens?: number
}

type TokenRates = { input: number; cachedInput: number; cacheWrite: number; output: number }

const OPENAI_RATES_USD_PER_MILLION: Record<string, TokenRates> = {
  "gpt-6.1-sol": { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
  "gpt-6.2-sol": { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
  "gpt-6.1-terra": { input: 1, cachedInput: 0.05, cacheWrite: 1.25, output: 5 },
  "gpt-6-luna": { input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5 },
}

const VOYAGE_EMBEDDING_USD_PER_MILLION: Record<string, number> = {
  "voyage-4": 0.06,
  "voyage-4-lite": 0.02,
  "voyage-3": 0.06,
  "voyage-3-lite": 0.02,
  "voyage-code-3": 0.18,
}
const OPENAI_METERED_RATES_USD: Record<string, number> = { "gpt-transcribe:minute": 0.0045 }

function tokenRates(provider: string, model: string): TokenRates | null {
  if (provider !== "openai") return null
  const normalized = String(model || "").trim()
  return OPENAI_RATES_USD_PER_MILLION[normalized]
    || Object.entries(OPENAI_RATES_USD_PER_MILLION).find(([id]) => normalized.startsWith(`${id}-`))?.[1]
    || null
}

export function estimateAiModelCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  cache: { cachedInputTokens?: number; cacheWriteTokens?: number } = {},
  provider = "openai",
): number | null {
  const rates = tokenRates(provider, model)
  if (!rates) return null
  const input = Math.max(0, Number(inputTokens) || 0)
  const output = Math.max(0, Number(outputTokens) || 0)
  const cachedInput = Math.min(input, Math.max(0, Number(cache.cachedInputTokens) || 0))
  const cacheWrite = Math.min(input - cachedInput, Math.max(0, Number(cache.cacheWriteTokens) || 0))
  const uncachedInput = Math.max(0, input - cachedInput - cacheWrite)
  const inputCost = uncachedInput * rates.input + cachedInput * rates.cachedInput + cacheWrite * rates.cacheWrite
  return Number(((inputCost + output * rates.output) / 1_000_000).toFixed(10))
}

export function estimateAiProviderTokenCostUsd(provider: string, model: string, tokens: number): number | null {
  if (provider === "openai") return estimateAiModelCostUsd(model, tokens, 0, {}, provider)
  if (provider === "voyage") {
    const rate = VOYAGE_EMBEDDING_USD_PER_MILLION[String(model || "").toLowerCase()]
    return rate === undefined ? null : Number((Math.max(0, Number(tokens) || 0) * rate / 1_000_000).toFixed(10))
  }
  return null
}

export function estimateAiProviderMeteredCostUsd(provider: string, model: string, unit: "minute" | "token", quantity: number): number | null {
  if (provider === "voyage" && unit === "token") return estimateAiProviderTokenCostUsd(provider, model, quantity)
  const rate = OPENAI_METERED_RATES_USD[`${model}:${unit}`]
  return rate === undefined ? null : Number((Math.max(0, Number(quantity) || 0) * rate).toFixed(10))
}

export function getAiTariffCatalogue() {
  return {
    version: AI_TARIFF_VERSION,
    openai: { ...OPENAI_RATES_USD_PER_MILLION },
    voyage: { ...VOYAGE_EMBEDDING_USD_PER_MILLION },
    metered: { ...OPENAI_METERED_RATES_USD },
  }
}
