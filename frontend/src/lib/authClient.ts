import { createAuthClient } from "better-auth/react"

const API_BASE = (import.meta.env.VITE_API_URL ?? "http://localhost:8181").replace(/\/+$/, "")

export const authClient = createAuthClient({
  // Better Auth é servido diretamente pelo backend em /api/auth/*.
  baseURL: API_BASE,
})

// Hooks (sempre exportados)
export const { useSession, getSession } = authClient
