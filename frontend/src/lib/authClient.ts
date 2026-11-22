import { createAuthClient } from "better-auth/react"

const API_BASE = (import.meta.env.VITE_API_URL ?? "http://localhost:8181").replace(/\/+$/, "")

// Safari can treat auth requests to a sibling API host as a separate cookie
// context in an installed PWA. Use the Vercel same-origin auth proxy on our
// production domains; keep previews and local development on the API URL.
const hostname = typeof window === "undefined" ? "" : window.location.hostname.toLowerCase()
const isWeCollablyHost = hostname === "wecollably.com" || hostname.endsWith(".wecollably.com")
const AUTH_BASE = import.meta.env.PROD && isWeCollablyHost ? window.location.origin : API_BASE

export const authClient = createAuthClient({
  // frontend/vercel.json encaminha /api/auth/* ao backend sem mudar a origem
  // visível ao navegador, para o cookie ser tratado como first-party.
  baseURL: AUTH_BASE,
  fetchOptions: { credentials: "include" },
})

// Hooks (sempre exportados)
export const { useSession, getSession } = authClient
