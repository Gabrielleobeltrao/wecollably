const CANONICAL_API_ORIGIN = "https://api.wecollably.com"
const LEGACY_RENDER_API_HOST = "wecollably-api.onrender.com"

/**
 * Public origin used in URLs embedded in outbound emails. The old Render
 * hostname no longer has a running service and responds with Render's 404.
 */
export function getPublicApiBaseUrl(): string {
  const fallback = process.env.NODE_ENV === "development"
    ? "http://localhost:8181"
    : CANONICAL_API_ORIGIN
  const configured = (process.env.PUBLIC_API_BASE_URL || process.env.APP_BASE_URL || fallback).trim()

  try {
    const parsed = new URL(configured)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return fallback

    const hostname = parsed.hostname.toLowerCase()
    if (
      hostname === LEGACY_RENDER_API_HOST ||
      hostname === "wecollably.com" ||
      hostname === "www.wecollably.com"
    ) return CANONICAL_API_ORIGIN

    // Tracking endpoints are mounted at the API root (/t/open.gif, /t/click).
    return parsed.origin
  } catch {
    return fallback
  }
}
