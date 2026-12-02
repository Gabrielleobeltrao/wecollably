import { getMailer } from "./index.js"
import { randomUUID } from "node:crypto"
import { deliverInternalEmail, isPlatformEmailAddress } from "../internalEmail.js"

/**
 * Mailer "sistema" — emails transacionais não-outreach (reset de senha, suporte, etc).
 * Sai de noreply@MAIL_FROM_DOMAIN. Em sandbox, os overrides MAIL_FROM_ADDRESS_OVERRIDE
 * / MAIL_TO_OVERRIDE no provider entram em ação automaticamente.
 */
export async function sendSystemEmail(to: string, subject: string, html: string) {
  const MAIL_FROM_DOMAIN = (process.env.MAIL_FROM_DOMAIN || "").trim()
  if (!MAIL_FROM_DOMAIN) throw new Error("MAIL_FROM_DOMAIN not configured")

  const fromAddress = `noreply@${MAIL_FROM_DOMAIN}`
  if (isPlatformEmailAddress(to)) {
    const deliveryId = `system:${randomUUID()}`
    const delivery = await deliverInternalEmail({
      deliveryId,
      fromAddress,
      fromName: "WeCollably",
      toAddress: to,
      subject,
      html,
    })
    if (!delivery.handled || !delivery.delivered) {
      throw new Error(delivery.error || "internal_recipient_not_found")
    }
    return { providerMsgId: `internal:${deliveryId}`, messageId: null }
  }

  const mailer = getMailer()
  return mailer.send({
    from: { address: fromAddress, name: "WeCollably" },
    to,
    subject,
    html,
  })
}

export async function sendPasswordResetEmail(to: string, resetUrl: string) {
  const subject = "WeCollably - Password Reset"
  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;text-align:center;">
      <h1 style="font-size:28px;font-weight:800;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);background-clip:text;-webkit-background-clip:text;color:transparent;-webkit-text-fill-color:transparent;margin-bottom:16px;">
        WeCollably
      </h1>
      <h2 style="margin-top:0;">Password Reset</h2>
      <p>You requested to reset your password.</p>
      <p>Click the button below to create a new password. This link will expire in 30 minutes.</p>
      <p style="margin:24px 0;">
        <a href="${resetUrl}" style="display:inline-block;padding:12px 18px;text-decoration:none;border-radius:8px;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);color:#fff;font-weight:600;">
          Reset My Password
        </a>
      </p>
      <p>If you did not request this, please ignore this email.</p>
      <hr style="border:none;border-top:1px solid #eee;margin:24px 0;" />
      <p style="font-size:12px;color:#666;">Link: <a href="${resetUrl}">${resetUrl}</a></p>
    </div>
  `
  return sendSystemEmail(to, subject, html)
}
