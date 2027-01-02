/** Creator-facing presentation only. Authorization and persisted balances stay fractional. */
export function roundAiCreditsForDisplay(value: number): number {
  const credits = Number(value)
  return Number.isFinite(credits) ? Math.max(0, Math.round(credits)) : 0
}

export function formatAiCreditsRemaining(value: number, limit?: number): string {
  const credits = Number(value)
  if (Number.isFinite(credits) && credits > 0 && credits < 1) return "Less than 1 credit remaining"
  const display = limit === undefined ? roundAiCreditsForDisplay(credits) : roundedRemaining(credits, limit)
  return `${display} credits remaining`
}

function roundedRemaining(remaining: number, limit: number): number {
  const credits = Number(remaining)
  const allowance = roundAiCreditsForDisplay(limit)
  const rounded = roundAiCreditsForDisplay(credits)
  // Avoid rendering a partially spent allowance as completely full when the
  // nearest integer would otherwise equal the displayed limit.
  return Number.isFinite(credits) && credits < Number(limit) && rounded >= allowance
    ? Math.max(0, allowance - 1)
    : rounded
}

export function formatAiCreditsBadge(remaining: number, limit: number): string {
  const credits = Number(remaining)
  if (Number.isFinite(credits) && credits > 0 && credits < 1) return "<1 left"
  return `${roundedRemaining(credits, limit)}/${roundAiCreditsForDisplay(limit)}`
}

export function formatAiCreditsTooltip(remaining: number, limit: number): string {
  const credits = Number(remaining)
  const shownRemaining = Number.isFinite(credits) && credits > 0 && credits < 1
    ? "Less than 1 credit remaining"
    : `${roundedRemaining(credits, limit)} of ${roundAiCreditsForDisplay(limit)} credits available`
  return `${shownRemaining} this billing cycle`
}

export function formatAiCreditsCharge(value: number): string {
  const credits = Number(value)
  if (Number.isFinite(credits) && credits > 0 && credits < 1) return "Less than 1 credit"
  const shown = roundAiCreditsForDisplay(credits)
  return `${shown} credit${shown === 1 ? "" : "s"}`
}

export function formatAiCreditsAllowance(value: number): string {
  const credits = Number(value)
  if (Number.isFinite(credits) && credits > 0 && credits < 1) return "<1"
  return String(roundAiCreditsForDisplay(credits))
}

export function formatAiCreditsBalance(remaining: number, limit: number): string {
  const credits = Number(remaining)
  const displayedRemaining = Number.isFinite(credits) && credits > 0 && credits < 1
    ? "<1"
    : String(roundedRemaining(credits, limit))
  return `${displayedRemaining} / ${formatAiCreditsAllowance(limit)} credits`
}

export function formatAiCreditsUsage(used: number, limit: number): string {
  return `${roundAiCreditsForDisplay(used)} / ${formatAiCreditsAllowance(limit)} credits`
}
