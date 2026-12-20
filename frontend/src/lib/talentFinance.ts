import type { TalentOffer } from "./api"

export type TalentFinancePeriod = "lifetime" | "month" | "week"
type MoneyTotals = Record<string, number>
export type TalentFinanceTotals = {
  creatorPotential: MoneyTotals
  creatorPending: MoneyTotals
  creatorReceived: MoneyTotals
  feePending: MoneyTotals
  feeReceived: MoneyTotals
}

export function inTalentFinancePeriod(offer: TalentOffer, period: TalentFinancePeriod) {
  if (period === "lifetime") return true
  const timestamp = offer.payoutStatus === "paid" && offer.paidAt
    ? offer.paidAt
    : offer.creatorDecisionAt || offer.createdAt
  const date = new Date(timestamp).getTime()
  if (!Number.isFinite(date)) return false
  const age = Date.now() - date
  return age >= 0 && age <= (period === "week" ? 7 : 30) * 24 * 60 * 60 * 1000
}

export function summarizeTalentFinance(offers: TalentOffer[]): TalentFinanceTotals {
  const totals: TalentFinanceTotals = { creatorPotential: {}, creatorPending: {}, creatorReceived: {}, feePending: {}, feeReceived: {} }
  for (const offer of offers) {
    if (offer.kind !== "paid") continue
    const currency = String(offer.currency || "USD").toUpperCase()
    const grossAmount = Number(offer.grossAmount || 0)
    const feeAmount = offer.managerCommissionAmount == null
      ? Math.round(grossAmount * Number(offer.managerCommissionPercent || 0)) / 100
      : Number(offer.managerCommissionAmount)
    const creatorAmount = offer.creatorNetAmount == null ? grossAmount - feeAmount : Number(offer.creatorNetAmount)
    if (offer.status === "pending") {
      totals.creatorPotential[currency] = (totals.creatorPotential[currency] || 0) + creatorAmount
      continue
    }
    if (offer.status !== "approved") continue
    const isPaid = offer.payoutStatus === "paid"
    const creatorKey = isPaid ? "creatorReceived" : "creatorPending"
    const feeKey = isPaid ? "feeReceived" : "feePending"
    totals[creatorKey][currency] = (totals[creatorKey][currency] || 0) + creatorAmount
    totals[feeKey][currency] = (totals[feeKey][currency] || 0) + feeAmount
  }
  return totals
}

export function formatTalentMoney(totals: MoneyTotals) {
  const entries = Object.entries(totals).filter(([, amount]) => Number.isFinite(amount) && amount !== 0)
  if (!entries.length) return new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(0)
  return entries.map(([currency, amount]) => {
    try { return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(amount) }
    catch { return `${currency} ${amount.toFixed(2)}` }
  }).join(" · ")
}
