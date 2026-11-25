import { Resend } from "resend"
import type { EmailProvider, SendEmailInput, SendEmailResult } from "./types.js"

export class ResendProvider implements EmailProvider {
  public readonly name = "resend"
  private client: Resend
  private static nextRequestAt = 0
  private static readonly MIN_REQUEST_INTERVAL_MS = 125 // 8 req/s; leaves room under Resend's 10 req/s limit.
  private static readonly MAX_RATE_LIMIT_RETRIES = 5

  constructor(apiKey: string) {
    if (!apiKey) throw new Error("ResendProvider: missing API key")
    this.client = new Resend(apiKey)
  }

  async send(input: SendEmailInput): Promise<SendEmailResult> {
    // ===== Sandbox overrides =====
    // Resend free tier (sem domínio verificado) exige:
    //   FROM = onboarding@resend.dev
    //   TO   = email da conta Resend
    // Setar esses env vars permite testar o circuito antes de comprar domínio.
    // Never let test overrides redirect production mail. This guard matters
    // especially for campaigns with an explicitly selected recipient.
    const production = process.env.NODE_ENV === "production"
    const fromOverride = production ? "" : (process.env.MAIL_FROM_ADDRESS_OVERRIDE || "").trim()
    const toOverride   = production ? "" : (process.env.MAIL_TO_OVERRIDE || "").trim()
    if (production && (process.env.MAIL_FROM_ADDRESS_OVERRIDE || process.env.MAIL_TO_OVERRIDE)) {
      console.warn("[mailer] Sandbox address overrides ignored in production.")
    }

    const effectiveFromAddress = fromOverride || input.from.address
    const effectiveTo          = toOverride   || input.to

    const fromHeader = input.from.name
      ? `${input.from.name} <${effectiveFromAddress}>`
      : effectiveFromAddress

    const headers: Record<string, string> = { ...(input.headers || {}) }
    if (input.inReplyTo)  headers["In-Reply-To"]  = input.inReplyTo
    if (input.references) headers["References"]   = input.references

    const attachments = (input.attachments || []).map(a => ({
      filename:    a.filename,
      content:     a.content,        // Resend aceita base64 string direto
      contentType: a.contentType,
    }))

    const payload = {
      from:    fromHeader,
      to:      effectiveTo,
      replyTo: input.replyTo,
      subject: input.subject,
      html:    input.html,
      text:    input.text,
      headers,
      tags: input.tags
        ? Object.entries(input.tags).map(([name, value]) => ({ name, value }))
        : undefined,
      ...(attachments.length > 0 ? { attachments } : {}),
    }

    for (let attempt = 0; ; attempt++) {
      await this.waitForRequestSlot()
      const res: any = await this.client.emails.send(
        payload as any,
        input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : undefined,
      )

      if (!res?.error) {
        const data = res?.data || res
        return {
          providerMsgId: data?.id || "",
          // Resend não retorna SMTP Message-Id no response do send — fica null aqui
          // e é preenchido depois via webhook "email.sent" se necessário.
          messageId: null,
        }
      }

      const providerError = res.error
      const statusCode = Number(providerError?.statusCode) || null
      const code = String(providerError?.name || "")
      const message = String(providerError?.message || JSON.stringify(providerError))
      const rateLimited = statusCode === 429 || code === "rate_limit_exceeded"

      if (rateLimited && attempt < ResendProvider.MAX_RATE_LIMIT_RETRIES) {
        const retryAfterMs = this.retryAfterMs(res.headers)
        const exponentialDelayMs = Math.min(30_000, 500 * (2 ** attempt))
        const jitterMs = Math.floor(Math.random() * 250)
        const delayMs = retryAfterMs ?? (exponentialDelayMs + jitterMs)
        console.warn(`[mailer] Resend rate limit; retry ${attempt + 1}/${ResendProvider.MAX_RATE_LIMIT_RETRIES} in ${delayMs}ms`)
        await new Promise(resolve => setTimeout(resolve, delayMs))
        continue
      }

      const error = new Error(`Resend send failed${statusCode ? ` (HTTP ${statusCode})` : ""}: ${message}`)
      Object.assign(error, {
        code,
        statusCode,
        retryAfter: res.headers?.["retry-after"] || res.headers?.["Retry-After"] || null,
      })
      throw error
    }
  }

  /** Pace every Resend call in this backend process, not only broadcasts. */
  private async waitForRequestSlot() {
    const now = Date.now()
    const scheduledAt = Math.max(now, ResendProvider.nextRequestAt)
    ResendProvider.nextRequestAt = scheduledAt + ResendProvider.MIN_REQUEST_INTERVAL_MS
    if (scheduledAt > now) {
      await new Promise(resolve => setTimeout(resolve, scheduledAt - now))
    }
  }

  private retryAfterMs(headers: Record<string, string> | null | undefined): number | null {
    const raw = headers?.["retry-after"] || headers?.["Retry-After"]
    if (!raw) return null
    const seconds = Number(raw)
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
    const dateMs = Date.parse(raw)
    return Number.isFinite(dateMs) ? Math.max(0, dateMs - Date.now()) : null
  }
}
