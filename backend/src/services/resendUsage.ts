type ResendMonthlyEmailUsage = {
  used: number
  limit: number | null
  remaining: number | null
  sent: number
  received: number
  resetsAt: string | null
}

export type ResendUsageSnapshot = {
  status: "available" | "not_configured" | "unavailable"
  fetchedAt: string | null
  monthly: ResendMonthlyEmailUsage | null
}

const CACHE_TTL_MS = 5 * 60 * 1000
const ERROR_CACHE_TTL_MS = 60 * 1000

let cached: { expiresAt: number; snapshot: ResendUsageSnapshot } | null = null
let requestInFlight: Promise<ResendUsageSnapshot> | null = null

function unavailable(status: ResendUsageSnapshot["status"]): ResendUsageSnapshot {
  return { status, fetchedAt: null, monthly: null }
}

/**
 * Read account-level monthly email quota from Resend. The API key stays on
 * the backend; this snapshot is only exposed by the admin overview endpoint.
 */
export async function getResendUsage(): Promise<ResendUsageSnapshot> {
  const now = Date.now()
  if (cached && cached.expiresAt > now) return cached.snapshot
  if (requestInFlight) return requestInFlight

  requestInFlight = (async () => {
    try {
      const apiKey = process.env.RESEND_API_KEY?.trim()
      if (!apiKey) {
        const snapshot = unavailable("not_configured")
        cached = { expiresAt: Date.now() + ERROR_CACHE_TTL_MS, snapshot }
        return snapshot
      }

      const response = await fetch("https://api.resend.com/usage", {
        method: "GET",
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(5000),
      })
      if (!response.ok) {
        console.warn(`[resendUsage] Resend usage endpoint returned HTTP ${response.status}`)
        const snapshot = unavailable("unavailable")
        cached = { expiresAt: Date.now() + ERROR_CACHE_TTL_MS, snapshot }
        return snapshot
      }

      const payload = await response.json() as any
      const monthly = payload?.emails?.monthly
      const used = Number(monthly?.used)
      const sent = Number(monthly?.sent)
      const received = Number(monthly?.received)
      const rawLimit = monthly?.limit
      const limit = rawLimit === null ? null : Number(rawLimit)

      if (
        !Number.isFinite(used)
        || !Number.isFinite(sent)
        || !Number.isFinite(received)
        || (limit !== null && !Number.isFinite(limit))
      ) {
        console.warn("[resendUsage] Resend usage response did not contain valid monthly email counts")
        const snapshot = unavailable("unavailable")
        cached = { expiresAt: Date.now() + ERROR_CACHE_TTL_MS, snapshot }
        return snapshot
      }

      const snapshot: ResendUsageSnapshot = {
        status: "available",
        fetchedAt: new Date().toISOString(),
        monthly: {
          used,
          limit,
          remaining: limit === null ? null : Math.max(0, limit - used),
          sent,
          received,
          resetsAt: monthly?.resets_at ? String(monthly.resets_at) : null,
        },
      }
      cached = { expiresAt: Date.now() + CACHE_TTL_MS, snapshot }
      return snapshot
    } catch (err: any) {
      console.warn(`[resendUsage] Failed to retrieve Resend usage: ${err?.name || "request_error"}`)
      const snapshot = unavailable("unavailable")
      cached = { expiresAt: Date.now() + ERROR_CACHE_TTL_MS, snapshot }
      return snapshot
    } finally {
      requestInFlight = null
    }
  })()

  return requestInFlight
}
