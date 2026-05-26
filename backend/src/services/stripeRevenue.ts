import { stripe } from "../lib/stripe.js"

/**
 * Real-time revenue snapshot do Stripe. Cacheado em memória pra não
 * estourar rate limit — chamadas síncronas no /admin/overview podem
 * disparar várias vezes em sequência.
 */
export type StripeRevenue = {
  source:              "stripe"
  fetchedAt:           Date
  currency:            string
  mrr:                 number   // soma de price.unit_amount × quantity (recorrência mensal normalizada)
  arr:                 number   // mrr × 12
  activeSubscriptions: number   // status === "active" (sem trialing)
  trialing:            number
  pastDue:             number
  canceled:            number
  totalCounted:        number   // total de subs varridas
  byInterval: {
    month: number
    year:  number
    week:  number
    day:   number
    other: number
  }
}

type Cached = { value: StripeRevenue; expiresAt: number }
let cache: Cached | null = null
const TTL_MS = 5 * 60 * 1000 // 5 min

function normalizeMonthlyAmount(unitAmount: number, interval: string, intervalCount: number): number {
  // unitAmount em cents — converte pra valor mensal equivalente
  const amount = unitAmount / 100
  const n = Math.max(1, intervalCount || 1)
  switch (interval) {
    case "year":  return amount / (12 * n)
    case "month": return amount / n
    case "week":  return (amount * 52) / (12 * n)
    case "day":   return (amount * 365) / (12 * n)
    default:      return amount / n
  }
}

export async function getStripeRevenue(force = false): Promise<StripeRevenue | null> {
  if (!force && cache && cache.expiresAt > Date.now()) {
    return cache.value
  }
  try {
    const byInterval = { month: 0, year: 0, week: 0, day: 0, other: 0 }
    let mrr = 0
    let activeSubs = 0
    let trialing   = 0
    let pastDue    = 0
    let canceled   = 0
    let totalCounted = 0
    let currency = "usd"

    // 1) ACTIVE — somam pro MRR
    for await (const sub of stripe.subscriptions.list({ status: "active", limit: 100, expand: ["data.items"] })) {
      activeSubs++
      totalCounted++
      for (const item of sub.items.data) {
        const price = item.price
        if (!price?.unit_amount || !price.recurring) continue
        currency = price.currency
        const qty = item.quantity || 1
        const interval = price.recurring.interval
        const intervalCount = price.recurring.interval_count || 1
        const monthly = normalizeMonthlyAmount(price.unit_amount, interval, intervalCount) * qty
        mrr += monthly
        if (interval === "month" || interval === "year" || interval === "week" || interval === "day") {
          byInterval[interval] += monthly
        } else {
          byInterval.other += monthly
        }
      }
    }
    // 2) TRIALING — conta separado, não soma MRR (ainda não é receita)
    for await (const _ of stripe.subscriptions.list({ status: "trialing", limit: 100 })) {
      void _
      trialing++; totalCounted++
    }
    // 3) PAST DUE
    for await (const _ of stripe.subscriptions.list({ status: "past_due", limit: 100 })) {
      void _
      pastDue++; totalCounted++
    }
    // 4) CANCELED (lifetime — pode ser caro; limitar)
    for await (const _ of stripe.subscriptions.list({ status: "canceled", limit: 100 })) {
      void _
      canceled++; totalCounted++
      if (canceled >= 500) break // safety cap
    }

    const value: StripeRevenue = {
      source:              "stripe",
      fetchedAt:           new Date(),
      currency:            currency.toUpperCase(),
      mrr:                 Math.round(mrr * 100) / 100,
      arr:                 Math.round(mrr * 12 * 100) / 100,
      activeSubscriptions: activeSubs,
      trialing,
      pastDue,
      canceled,
      totalCounted,
      byInterval: {
        month: Math.round(byInterval.month * 100) / 100,
        year:  Math.round(byInterval.year  * 100) / 100,
        week:  Math.round(byInterval.week  * 100) / 100,
        day:   Math.round(byInterval.day   * 100) / 100,
        other: Math.round(byInterval.other * 100) / 100,
      },
    }
    cache = { value, expiresAt: Date.now() + TTL_MS }
    return value
  } catch (err) {
    console.error("[stripeRevenue] failed:", err)
    return null
  }
}

export function invalidateStripeRevenueCache() {
  cache = null
}
