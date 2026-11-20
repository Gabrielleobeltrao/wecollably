import { stripe } from "../lib/stripe.js"

export type StripeLifetimeRevenue = {
  source: "stripe"
  fetchedAt: Date
  byCurrency: Array<{ currency: string; amountCents: number; paidInvoices: number }>
}

let cached: { value: StripeLifetimeRevenue; expiresAt: number } | null = null
const CACHE_TTL_MS = 5 * 60 * 1000

function hasSubscription(invoice: any): boolean {
  const subscription = invoice.subscription ?? invoice.parent?.subscription_details?.subscription
  return typeof subscription === "string" || typeof subscription?.id === "string"
}

/** Gross amount collected from paid subscription invoices, grouped by currency. */
export async function getStripeLifetimeRevenue(force = false): Promise<StripeLifetimeRevenue | null> {
  if (!force && cached && cached.expiresAt > Date.now()) return cached.value

  try {
    const totals = new Map<string, { amountCents: number; paidInvoices: number }>()
    for await (const invoice of stripe.invoices.list({ status: "paid", limit: 100 })) {
      if (!hasSubscription(invoice) || invoice.amount_paid <= 0) continue
      const currency = String(invoice.currency || "usd").toUpperCase()
      const current = totals.get(currency) || { amountCents: 0, paidInvoices: 0 }
      current.amountCents += invoice.amount_paid
      current.paidInvoices += 1
      totals.set(currency, current)
    }

    const value: StripeLifetimeRevenue = {
      source: "stripe",
      fetchedAt: new Date(),
      byCurrency: [...totals.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([currency, total]) => ({ currency, ...total })),
    }
    cached = { value, expiresAt: Date.now() + CACHE_TTL_MS }
    return value
  } catch (error) {
    console.error("[stripeLifetimeRevenue] failed:", error)
    return null
  }
}

export function invalidateStripeLifetimeRevenueCache() {
  cached = null
}
