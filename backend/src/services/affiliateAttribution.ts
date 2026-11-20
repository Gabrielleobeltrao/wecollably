import { createHash, createHmac, timingSafeEqual } from "node:crypto"

export const AFFILIATE_COOKIE_NAME = "wc_affiliate_attribution"
// Shared by the affiliate tracking endpoint and the signup endpoint so the
// server can preserve the first valid affiliate click for the attribution window.
export const AFFILIATE_COOKIE_PATH = "/"
export const AFFILIATE_LEGACY_COOKIE_PATH = "/api/auth/sign-up/email"
export const AFFILIATE_ATTRIBUTION_TTL_MS = 30 * 24 * 60 * 60 * 1000

function signingKey(): string {
  const secret = String(process.env.BETTER_AUTH_SECRET || "")
  if (!secret) throw new Error("BETTER_AUTH_SECRET is required for affiliate attribution")
  return createHmac("sha256", secret).update("wecollably:affiliate-attribution:v1").digest("hex")
}

export function hashAffiliateToken(tokenId: string): string {
  return createHash("sha256").update(tokenId).digest("hex")
}

export function signAffiliateToken(tokenId: string): string {
  const signature = createHmac("sha256", signingKey()).update(tokenId).digest("base64url")
  return `${tokenId}.${signature}`
}

export function verifyAffiliateToken(value: string | undefined | null): string | null {
  if (!value) return null
  const separator = value.lastIndexOf(".")
  if (separator <= 0) return null
  const tokenId = value.slice(0, separator)
  const supplied = value.slice(separator + 1)
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(tokenId) || !/^[A-Za-z0-9_-]{40,50}$/.test(supplied)) return null

  try {
    const expected = createHmac("sha256", signingKey()).update(tokenId).digest()
    const actual = Buffer.from(supplied, "base64url")
    return actual.length === expected.length && timingSafeEqual(actual, expected) ? tokenId : null
  } catch {
    return null
  }
}
