/**
 * Username único do user — usado como local-part do email:
 *   <username>@wecollably.com   (From + Reply-To)
 *
 * Regras: 3-30 chars, lowercase, [a-z0-9-], não começa/termina com hífen,
 *   sem hífens consecutivos. Reservadas algumas palavras pra evitar abuso.
 */
import { User } from "../models/user.js"

export const USERNAME_MIN = 3
export const USERNAME_MAX = 30

// Palavras reservadas — não pode usar como username
const RESERVED = new Set([
  "admin", "administrator", "root", "superuser", "support", "help", "info",
  "contact", "noreply", "no-reply", "postmaster", "abuse", "security",
  "billing", "sales", "team", "system", "mail", "email", "inbox",
  "wecollably", "we-collably", "we", "collably",
  "api", "www", "ftp", "smtp", "imap", "pop", "dns",
])

const USERNAME_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])?$/
const NO_DOUBLE_HYPHEN = /^(?!.*--).*$/

export function normalizeUsername(raw: string): string {
  return String(raw || "").trim().toLowerCase()
}

export type ValidationResult = { ok: true } | { ok: false; reason: string }

export function validateUsername(raw: string): ValidationResult {
  const u = normalizeUsername(raw)
  if (!u)                       return { ok: false, reason: "empty" }
  if (u.length < USERNAME_MIN)  return { ok: false, reason: "too_short" }
  if (u.length > USERNAME_MAX)  return { ok: false, reason: "too_long" }
  if (!USERNAME_REGEX.test(u))  return { ok: false, reason: "invalid_format" }
  if (!NO_DOUBLE_HYPHEN.test(u)) return { ok: false, reason: "double_hyphen" }
  if (RESERVED.has(u))          return { ok: false, reason: "reserved" }
  return { ok: true }
}

/** Slugifica nome → username candidato (sem garantir unicidade). */
export function slugifyToUsername(first?: string, last?: string, emailLocal?: string): string {
  const base = `${first || ""}-${last || ""}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
  if (base && base.length >= USERNAME_MIN) return base.slice(0, USERNAME_MAX)
  // Fallback: usa local-part do email
  const fromEmail = (emailLocal || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-+|-+$/g, "")
  return (fromEmail || "user").slice(0, USERNAME_MAX) || "user"
}

/** Checa colisão no DB. Retorna true se username está livre. */
export async function isUsernameAvailable(username: string, excludeUserId?: string): Promise<boolean> {
  const u = normalizeUsername(username)
  const filter: any = { username: u }
  if (excludeUserId) filter._id = { $ne: excludeUserId }
  const found = await User.findOne(filter).select({ _id: 1 }).lean()
  return !found
}

/** Garante username único acrescentando -2, -3, ... se necessário. */
export async function makeUniqueUsername(base: string, excludeUserId?: string): Promise<string> {
  const cleaned = normalizeUsername(base).slice(0, USERNAME_MAX - 4) // reserva 4 chars pra "-99"
  if (!cleaned) return makeUniqueUsername("user", excludeUserId)
  if (await isUsernameAvailable(cleaned, excludeUserId)) return cleaned
  for (let i = 2; i <= 99; i++) {
    const candidate = `${cleaned}-${i}`
    if (await isUsernameAvailable(candidate, excludeUserId)) return candidate
  }
  // Improvável — fallback aleatório
  return `${cleaned}-${Date.now().toString(36).slice(-4)}`
}
