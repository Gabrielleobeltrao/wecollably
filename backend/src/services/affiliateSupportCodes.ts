import { randomBytes } from "node:crypto"
import { AffiliateSupportCode } from "../models/affiliateSupportCode.js"
import { User } from "../models/user.js"

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

export function normalizeAffiliateSupportCode(raw: unknown): string {
  return String(raw || "").trim().toUpperCase().replace(/\s+/g, "-")
}

export function isValidAffiliateSupportCode(code: string): boolean {
  return code.length >= 3 && code.length <= 20 && /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(code)
}

function randomSuffix(length = 4): string {
  const bytes = randomBytes(length)
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("")
}

function namePrefix(user: any): string {
  const base = String(user?.firstName || user?.name || user?.email?.split("@")[0] || "CREATOR")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8)
  return base || "CREATOR"
}

export async function createAffiliateSupportCode(input: {
  ownerUserId: string
  createdByUserId: string
  code?: string
  label?: string
}) {
  const user = await User.findById(input.ownerUserId).select({ firstName: 1, name: 1, email: 1 }).lean() as any
  if (!user) throw new Error("user_not_found")

  const label = String(input.label || "").trim().slice(0, 50)
  const requestedCode = input.code == null || !String(input.code).trim()
    ? null
    : normalizeAffiliateSupportCode(input.code)
  if (requestedCode && !isValidAffiliateSupportCode(requestedCode)) throw new Error("invalid_affiliate_code")

  for (let attempt = 0; attempt < (requestedCode ? 1 : 8); attempt += 1) {
    const code = requestedCode || `${namePrefix(user)}-${randomSuffix()}`
    try {
      return await AffiliateSupportCode.create({
        ownerUserId: input.ownerUserId,
        createdByUserId: input.createdByUserId,
        code,
        label,
        active: true,
      })
    } catch (error: any) {
      if (error?.code === 11000) {
        if (requestedCode) throw new Error("affiliate_code_taken")
        continue
      }
      throw error
    }
  }

  throw new Error("affiliate_code_generation_failed")
}

export async function ensureAffiliateSupportCode(ownerUserId: string, createdByUserId = "system") {
  const current = await AffiliateSupportCode.findOne({ ownerUserId, active: true }).sort({ createdAt: 1 }).lean()
  if (current) return current
  return createAffiliateSupportCode({ ownerUserId, createdByUserId })
}
