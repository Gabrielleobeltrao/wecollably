import { createAuthClient } from "better-auth/react"

const API_BASE = (import.meta.env.VITE_API_URL ?? "http://localhost:8181").replace(/\/+$/, "")

// Keep auth on the app's origin in production. Coolify's Nginx and Vercel both
// proxy /api/auth/* to the API so Safari/PWA stores the session first-party.
// Previews and local development continue to call the API URL directly.
const hostname = typeof window === "undefined" ? "" : window.location.hostname.toLowerCase()
const isWeCollablyHost = hostname === "wecollably.com" || hostname.endsWith(".wecollably.com")
const AUTH_BASE = import.meta.env.PROD && isWeCollablyHost ? window.location.origin : API_BASE

async function authFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const requestUrl = new URL(input instanceof Request ? input.url : String(input), AUTH_BASE)
  const usesSameOriginProxy = import.meta.env.PROD
    && isWeCollablyHost
    && requestUrl.origin === AUTH_BASE
    && requestUrl.pathname.startsWith("/api/auth/")
  const requestForFallback = usesSameOriginProxy && input instanceof Request ? input.clone() : null
  const requestInit: RequestInit = { ...init, credentials: "include" }
  let response: Response

  try {
    response = await fetch(input, requestInit)
  } catch (error) {
    if (!usesSameOriginProxy) throw error
    const directUrl = new URL(`${requestUrl.pathname}${requestUrl.search}`, API_BASE)
    const fallbackRequest = requestForFallback ? new Request(directUrl, requestForFallback) : directUrl
    return fetch(fallbackRequest, requestInit)
  }

  // If a static host routes /api/auth to index.html instead of the backend,
  // fall back to the API host. This keeps login/logout available during a
  // deployment or when the host-specific proxy is not configured.
  const isStaticFallback = response.headers.get("content-type")?.toLowerCase().includes("text/html")
  const isProxyFailure = [404, 405, 502, 503, 504].includes(response.status)
  if (!usesSameOriginProxy || (!isStaticFallback && !isProxyFailure)) {
    return response
  }

  const directUrl = new URL(`${requestUrl.pathname}${requestUrl.search}`, API_BASE)
  const fallbackRequest = requestForFallback ? new Request(directUrl, requestForFallback) : directUrl
  return fetch(fallbackRequest, requestInit)
}

export const authClient = createAuthClient({
  // /api/auth/* é encaminhado pelo proxy de produção sem mudar a origem do app.
  baseURL: AUTH_BASE,
  fetchOptions: { credentials: "include", customFetchImpl: authFetch },
})

// Hooks (sempre exportados)
export const { useSession, getSession } = authClient
