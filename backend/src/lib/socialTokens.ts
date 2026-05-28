import crypto from "crypto"

// AES-256-GCM. Key vem do env como 32 bytes em hex (gere com `openssl rand -hex 32`).
// Formato armazenado: "v1.<iv-base64>.<tag-base64>.<ciphertext-base64>"
// O prefixo "v1." permite rotação futura sem quebrar dados antigos.

const ALG = "aes-256-gcm"
const VERSION = "v1"

function getKey(): Buffer {
  const hex = (process.env.SOCIAL_TOKEN_ENC_KEY || "").trim()
  if (!hex) throw new Error("SOCIAL_TOKEN_ENC_KEY not configured")
  if (!/^[0-9a-f]{64}$/i.test(hex)) {
    throw new Error("SOCIAL_TOKEN_ENC_KEY must be 32 bytes in hex (64 hex chars)")
  }
  return Buffer.from(hex, "hex")
}

export function encryptToken(plaintext: string): string {
  if (!plaintext) return ""
  const key = getKey()
  const iv = crypto.randomBytes(12) // 96-bit IV recomendado pra GCM
  const cipher = crypto.createCipheriv(ALG, key, iv)
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${VERSION}.${iv.toString("base64")}.${tag.toString("base64")}.${ct.toString("base64")}`
}

export function decryptToken(payload: string): string {
  if (!payload) return ""
  const parts = payload.split(".")
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error("invalid token payload")
  }
  const key = getKey()
  const [, ivB64, tagB64, ctB64] = parts
  const decipher = crypto.createDecipheriv(ALG, key, Buffer.from(ivB64, "base64"))
  decipher.setAuthTag(Buffer.from(tagB64, "base64"))
  const pt = Buffer.concat([decipher.update(Buffer.from(ctB64, "base64")), decipher.final()])
  return pt.toString("utf8")
}

// Estado assinado pra OAuth (CSRF) — passamos userId + nonce, validamos no callback.
const STATE_TTL_MS = 10 * 60 * 1000 // 10min

export function signOAuthState(userId: string, platform: string): string {
  const key = getKey()
  const ts = Date.now()
  const nonce = crypto.randomBytes(8).toString("hex")
  const payload = `${userId}:${platform}:${ts}:${nonce}`
  const sig = crypto.createHmac("sha256", key).update(payload).digest("base64url")
  return Buffer.from(`${payload}:${sig}`).toString("base64url")
}

export function verifyOAuthState(raw: string): { userId: string; platform: string } | null {
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8")
    const parts = decoded.split(":")
    if (parts.length !== 5) return null
    const [userId, platform, tsStr, nonce, sig] = parts
    const key = getKey()
    const expected = crypto
      .createHmac("sha256", key)
      .update(`${userId}:${platform}:${tsStr}:${nonce}`)
      .digest("base64url")
    if (sig !== expected) return null
    const ts = Number(tsStr)
    if (!Number.isFinite(ts) || Date.now() - ts > STATE_TTL_MS) return null
    return { userId, platform }
  } catch {
    return null
  }
}
