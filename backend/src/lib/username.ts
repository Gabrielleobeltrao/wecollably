/**
 * Username único do user — usado como local-part do email:
 *   <username>@wecollably.com   (From + Reply-To)
 *
 * Regras: 3-30 chars, lowercase, [a-z0-9-], não começa/termina com hífen,
 *   sem hífens consecutivos. Reservadas algumas palavras pra evitar abuso.
 */
import { User } from "../models/user.js"
import { AdminEmailMailbox } from "../models/adminEmail.js"
import { BusinessMailbox } from "../models/businessMailbox.js"
import { getMailDomain } from "../services/adminEmail.js"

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
  const slug = (raw: string) => raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, USERNAME_MAX)
    .replace(/-+$/g, "")

  const nameCandidate = slug(`${first || ""}-${last || ""}`)
  if (validateUsername(nameCandidate).ok) return nameCandidate

  // Fallback: usa local-part do email se nome curto/reservado/inválido.
  const fromEmail = slug(emailLocal || "")
  if (validateUsername(fromEmail).ok) return fromEmail
  return "creator"
}

/** Checa colisão no DB. Retorna true se username está livre. */
export async function isUsernameAvailable(username: string, excludeUserId?: string): Promise<boolean> {
  const u = normalizeUsername(username)
  const domain = getMailDomain() || "wecollably.com"
  const conflicts = [{ username: u }, { reservedPlatformEmailHandles: u }]
  // Business team logins use the same platform domain. A public creator handle
  // must not shadow one of those account addresses in the internal mail router.
  conflicts.push({ email: `${u}@${domain}` } as any)
  const filter: any = { $or: conflicts }
  if (excludeUserId) filter._id = { $ne: excludeUserId }
  const [found, reservedMailbox, businessMailbox] = await Promise.all([
    User.findOne(filter).select({ _id: 1 }).lean(),
    AdminEmailMailbox.findOne({ localPart: u }).select({ _id: 1 }).lean(),
    BusinessMailbox.findOne({ localPart: u }).select({ _id: 1 }).lean(),
  ])
  return !found && !reservedMailbox && !businessMailbox
}

/** Garante username único acrescentando -2, -3, ... se necessário. */
export async function makeUniqueUsername(base: string, excludeUserId?: string): Promise<string> {
  const normalized = normalizeUsername(base)
  const cleaned = validateUsername(normalized).ok ? normalized : "creator"
  if (await isUsernameAvailable(cleaned, excludeUserId)) return cleaned
  for (let i = 2; i <= 9999; i++) {
    const suffix = `-${i}`
    const prefix = cleaned.slice(0, USERNAME_MAX - suffix.length).replace(/-+$/g, "")
    const candidate = `${prefix}${suffix}`
    if (validateUsername(candidate).ok && await isUsernameAvailable(candidate, excludeUserId)) return candidate
  }
  // Improvável — fallback aleatório, ainda respeitando formato e unicidade.
  for (let attempt = 0; attempt < 20; attempt++) {
    const suffix = Math.random().toString(36).slice(2, 8)
    const prefix = cleaned.slice(0, USERNAME_MAX - suffix.length - 1).replace(/-+$/g, "")
    const candidate = `${prefix}-${suffix}`
    if (validateUsername(candidate).ok && await isUsernameAvailable(candidate, excludeUserId)) return candidate
  }
  throw new Error("Could not allocate a unique platform email username")
}

/** Cria e persiste o endereço da plataforma para um Creator que ainda não tem username. */
export async function ensurePlatformEmailUsername(user: {
  _id: unknown
  username?: string | null
  firstName?: string | null
  lastName?: string | null
  name?: string | null
  email?: string | null
}): Promise<string> {
  const current = normalizeUsername(user.username || "")
  if (current) {
    await User.updateOne(
      { _id: user._id },
      { $addToSet: { reservedPlatformEmailHandles: current } },
    )
    return current
  }
  if (!user._id) throw new Error("Cannot provision platform email without a user id")

  const nameParts = String(user.name || "").trim().split(/\s+/).filter(Boolean)
  const firstName = String(user.firstName || nameParts[0] || "")
  const lastName = String(user.lastName || nameParts.slice(1).join(" "))
  const emailLocal = String(user.email || "").split("@")[0] || ""
  const base = slugifyToUsername(firstName, lastName, emailLocal)

  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = await makeUniqueUsername(base, String(user._id))
    try {
      const updated = await User.findOneAndUpdate(
        { _id: user._id, username: { $in: [null, ""] } },
        {
          $set: { username: candidate },
          $addToSet: { reservedPlatformEmailHandles: candidate },
        },
        { new: true },
      ).select({ username: 1 }).lean() as any
      if (updated?.username) return String(updated.username)

      // Outra requisição pode ter atribuído um username ao mesmo tempo.
      const latest = await User.findById(user._id).select({ username: 1 }).lean() as any
      if (latest?.username) {
        const latestUsername = normalizeUsername(String(latest.username))
        await User.updateOne(
          { _id: user._id },
          { $addToSet: { reservedPlatformEmailHandles: latestUsername } },
        )
        return latestUsername
      }
    } catch (error: any) {
      // A unique index decide colisões simultâneas entre contas diferentes;
      // tenta novamente e escolhe o próximo sufixo disponível.
      if (error?.code !== 11000) throw error
    }
  }

  throw new Error("Could not persist platform email username")
}
