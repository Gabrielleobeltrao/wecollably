type StripeJson = Record<string, any>

const STRIPE_V2_BASE = "https://api.stripe.com/v2"

export function isStripeGlobalPayoutsConfigured(): boolean {
  return Boolean(process.env.STRIPE_GLOBAL_PAYOUTS_API_KEY?.trim())
}

export function isStripeGlobalPayoutsWebhookConfigured(): boolean {
  return Boolean(process.env.STRIPE_GLOBAL_PAYOUTS_WEBHOOK_SECRET?.trim())
}

function apiKey(): string {
  const value = process.env.STRIPE_GLOBAL_PAYOUTS_API_KEY?.trim()
  if (!value) throw new Error("stripe_global_payouts_not_configured")
  return value
}

function apiVersion(path: string): string {
  if (path.startsWith("/money_management/")) {
    return process.env.STRIPE_GLOBAL_PAYOUTS_MONEY_API_VERSION?.trim() || "2026-11-18.preview"
  }
  return process.env.STRIPE_GLOBAL_PAYOUTS_CORE_API_VERSION?.trim()
    || process.env.STRIPE_GLOBAL_PAYOUTS_API_VERSION?.trim()
    || "2026-11-18.endive"
}

async function stripeV2Request(path: string, init: RequestInit = {}): Promise<StripeJson> {
  const response = await fetch(`${STRIPE_V2_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey()}`,
      "Stripe-Version": apiVersion(path),
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {}),
    },
  })
  const data = await response.json().catch(() => ({})) as StripeJson
  if (!response.ok) {
    const code = String(data?.error?.code || data?.error?.type || "stripe_request_failed")
    const error = new Error(code) as Error & { status?: number }
    error.status = response.status
    throw error
  }
  return data
}

export async function createGlobalPayoutRecipient(input: {
  userId: string
  email: string
  displayName: string
  country: string
  entityType: "individual" | "company"
}) {
  const country = input.country.trim().toUpperCase()
  const eurozone = new Set(["AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"])
  const bankRail = country === "US" ? "ach" : country === "GB" ? "fps" : eurozone.has(country) ? "sepa" : "local"
  return stripeV2Request("/core/accounts", {
    method: "POST",
    headers: { "Idempotency-Key": `wc-affiliate-recipient-${input.userId}` },
    body: JSON.stringify({
      contact_email: input.email,
      display_name: input.displayName.slice(0, 128),
      identity: { country: country.toLowerCase(), entity_type: input.entityType },
      configuration: {
        recipient: {
          capabilities: { bank_accounts: { [bankRail]: { requested: true } } },
        },
      },
      metadata: { wecollably_user_id: input.userId, integration: "affiliate_withdrawals" },
      include: ["identity", "configuration.recipient", "requirements"],
    }),
  })
}

export async function createGlobalPayoutAccountLink(input: {
  accountId: string
  returnUrl: string
  refreshUrl: string
  update?: boolean
}) {
  const type = input.update ? "account_update" : "account_onboarding"
  return stripeV2Request("/core/account_links", {
    method: "POST",
    body: JSON.stringify({
      account: input.accountId,
      use_case: input.update
        ? { type, account_update: { return_url: input.returnUrl, refresh_url: input.refreshUrl } }
        : { type, account_onboarding: { return_url: input.returnUrl, refresh_url: input.refreshUrl } },
    }),
  })
}

export async function retrieveGlobalPayoutRecipient(accountId: string) {
  const query = new URLSearchParams()
  query.append("include[]", "configuration.recipient")
  query.append("include[]", "requirements")
  return stripeV2Request(`/core/accounts/${encodeURIComponent(accountId)}?${query.toString()}`)
}

export async function retrieveGlobalPayoutIntent(payoutIntentId: string) {
  return stripeV2Request(`/money_management/payout_intents/${encodeURIComponent(payoutIntentId)}`)
}

export async function retrieveGlobalOutboundPayment(outboundPaymentId: string) {
  return stripeV2Request(`/money_management/outbound_payments/${encodeURIComponent(outboundPaymentId)}`)
}

export function recipientOnboardingState(account: StripeJson): "pending" | "restricted" | "complete" {
  const capabilities = account?.configuration?.recipient?.capabilities?.bank_accounts || {}
  const statuses = Object.values(capabilities).map((entry: any) => String(entry?.status || ""))
  if (statuses.includes("active")) return "complete"
  if (statuses.includes("restricted") || statuses.includes("inactive")) return "restricted"
  return "pending"
}
