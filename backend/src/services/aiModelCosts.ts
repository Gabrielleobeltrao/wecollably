/**
 * Token estimates at the provider's published standard text rates, including
 * cached-input discounts and cache-write rates when the API reports them.
 * These estimates do not include tool-specific fees (for example web search)
 * or provider discounts, and are for internal attribution rather than billing.
 */
const AI_MODEL_RATES_USD_PER_MILLION: Record<string, { input: number; cachedInput: number; cacheWrite: number; output: number }> = {
  // GPT-6.1 Sol Standard API rates. The model is used by account-level Hub
  // overrides, so keep it in the same estimator as the platform defaults.
  "gpt-6.1-sol": { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
  "gpt-6.2-sol": { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
  "gpt-6.1-terra": { input: 1, cachedInput: 0.05, cacheWrite: 1.25, output: 5 },
  "gpt-6-luna": { input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5 },
}

export function estimateAiModelCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  cache: { cachedInputTokens?: number; cacheWriteTokens?: number } = {},
): number | null {
  const normalizedModel = String(model || "").trim()
  const rates = AI_MODEL_RATES_USD_PER_MILLION[normalizedModel]
    || Object.entries(AI_MODEL_RATES_USD_PER_MILLION).find(([id]) => normalizedModel.startsWith(`${id}-`))?.[1]
  if (!rates) return null
  const input = Math.max(0, Number(inputTokens) || 0)
  const output = Math.max(0, Number(outputTokens) || 0)
  const cachedInput = Math.min(input, Math.max(0, Number(cache.cachedInputTokens) || 0))
  const cacheWrite = Math.min(input - cachedInput, Math.max(0, Number(cache.cacheWriteTokens) || 0))
  const uncachedInput = Math.max(0, input - cachedInput - cacheWrite)
  const inputCost = uncachedInput * rates.input + cachedInput * rates.cachedInput + cacheWrite * rates.cacheWrite
  return Number(((inputCost + output * rates.output) / 1_000_000).toFixed(8))
}
