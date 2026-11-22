import { createAuthClient } from "better-auth/react"

const API_BASE = (import.meta.env.VITE_API_URL ?? "http://localhost:8181").replace(/\/+$/, "")

// Safari/iOS can be stricter about auth cookies when the installed app calls
// an API on another origin. In production on our own domain, route Better Auth
// through Vercel's same-origin proxy so the browser stores and restores the
// HttpOnly session cookie as a first-party cookie. Preview deployments and
// local development keep using the configured API URL.
const hostname = typeof window === "undefined" ? "" : window.location.hostname.toLowerCase()
const isWeCollablyProductionHost = hostname === "wecollably.com" || hostname.endsWith(".wecollably.com")
const AUTH_BASE = import.meta.env.PROD && isWeCollablyProductionHost
  ? window.location.origin
  : API_BASE

export const authClient = createAuthClient({
  // Em produção, frontend/vercel.json encaminha /api/auth/* ao backend.
  // Isso torna o cookie de sessão first-party no Safari e no PWA instalado.
  baseURL: AUTH_BASE,
  fetchOptions: { credentials: "include" },
})

// Hooks (sempre exportados)
export const { useSession, getSession } = authClient
