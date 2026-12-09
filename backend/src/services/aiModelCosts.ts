/**
 * Token-only estimates at the provider's published standard text rates.
 * These estimates do not include tool-specific fees (for example web search)
 * or provider discounts, and are for internal attribution rather than billing.
 */
const AI_MODEL_RATES_USD_PER_MILLION: Record<string, { input: number; output: number }> = {
  "gpt-6.2-sol": { input: 2, output: 10 },
  "gpt-6.1-terra": { input: 1, output: 5 },
  "gpt-6-luna": { input: 0.1, output: 0.5 },
}

export function estimateAiModelCostUsd(model: string, inputTokens: number, outputTokens: number): number | null {
  const normalizedModel = String(model || "").trim()
  const rates = AI_MODEL_RATES_USD_PER_MILLION[normalizedModel]
    || Object.entries(AI_MODEL_RATES_USD_PER_MILLION).find(([id]) => normalizedModel.startsWith(`${id}-`))?.[1]
  if (!rates) return null
  const input = Math.max(0, Number(inputTokens) || 0)
  const output = Math.max(0, Number(outputTokens) || 0)
  return Number(((input * rates.input + output * rates.output) / 1_000_000).toFixed(8))
}
