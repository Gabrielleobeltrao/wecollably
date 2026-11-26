import { trackAffiliateClick } from "./api"

const CODE_KEY = "wecollably.affiliate.referral-code"
const TRACKED_KEY = "wecollably.affiliate.tracked-code"
const CODE_PATTERN = /^[a-f0-9]{24}$/

let pendingCode: string | null = null
let pendingRequest: Promise<void> | null = null

export function captureAffiliateCode(rawCode: string): Promise<void> {
  const code = String(rawCode || "").trim().toLowerCase()
  if (!CODE_PATTERN.test(code)) return Promise.resolve()

  try { sessionStorage.setItem(CODE_KEY, code) } catch { /* signup can proceed without browser storage */ }
  try {
    if (sessionStorage.getItem(TRACKED_KEY) === code) return Promise.resolve()
  } catch { /* continue and track this visit */ }

  if (pendingCode === code && pendingRequest) return pendingRequest
  pendingCode = code
  pendingRequest = trackAffiliateClick(code)
    .then(() => {
      try { sessionStorage.setItem(TRACKED_KEY, code) } catch { /* cookie is already set */ }
    })
    .finally(() => {
      if (pendingCode === code) {
        pendingCode = null
        pendingRequest = null
      }
    })
  return pendingRequest
}

export async function ensureAffiliateAttributionBeforeSignup(): Promise<void> {
  let code = ""
  try { code = sessionStorage.getItem(CODE_KEY) || "" } catch { return }
  if (!CODE_PATTERN.test(code)) return
  // Wait for the initial click registration, then ask the backend to re-issue
  // any still-valid attribution cookie with the shared production domain. This
  // also migrates links captured before the cookie-domain fix without extending
  // the original 30-day referral window.
  await captureAffiliateCode(code)
  await trackAffiliateClick(code, true)
}

export function clearAffiliateAttribution(): void {
  try {
    sessionStorage.removeItem(CODE_KEY)
    sessionStorage.removeItem(TRACKED_KEY)
  } catch { /* best effort */ }
}
