import type { EmailProvider } from "./types.js"
import { ResendProvider } from "./resendProvider.js"

let cached: EmailProvider | null = null

export function getMailer(): EmailProvider {
  if (cached) return cached
  const apiKey = process.env.RESEND_API_KEY?.trim() || ""
  cached = new ResendProvider(apiKey)
  return cached
}

export type { EmailProvider, SendEmailInput, SendEmailResult } from "./types.js"
