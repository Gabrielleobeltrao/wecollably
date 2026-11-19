/**
 * Campaign delivery is blocked outside production so the UI and schedule can
 * be previewed without contacting brands. Production can still be explicitly
 * disabled with CAMPAIGN_EMAILS_ENABLED=false.
 */
export function isCampaignEmailSendingEnabled(): boolean {
  if (process.env.NODE_ENV !== "production") return false
  const appBaseUrl = String(process.env.APP_BASE_URL || "").trim()
  try {
    const hostname = new URL(appBaseUrl).hostname.toLowerCase()
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") return false
  } catch {}
  const override = String(process.env.CAMPAIGN_EMAILS_ENABLED || "").trim().toLowerCase()
  if (override === "false") return false
  return true
}
