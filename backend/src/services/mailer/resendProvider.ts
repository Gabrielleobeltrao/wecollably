import { Resend } from "resend"
import type { EmailProvider, SendEmailInput, SendEmailResult } from "./types.js"

export class ResendProvider implements EmailProvider {
  public readonly name = "resend"
  private client: Resend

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

    const res = await this.client.emails.send({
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
    } as any, input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : undefined)

    if ((res as any)?.error) {
      const err = (res as any).error
      throw new Error(`Resend send failed: ${err?.message || JSON.stringify(err)}`)
    }

    const data = (res as any)?.data || res
    return {
      providerMsgId: data?.id || "",
      // Resend não retorna SMTP Message-Id no response do send — fica null aqui
      // e é preenchido depois via webhook "email.sent" se necessário.
      messageId: null,
    }
  }
}
