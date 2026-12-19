import { Request, Response } from "express"
import { sendSystemEmail } from "../services/mailer/system.js"

// Brand suggestions go to the product inbox. Keep this separate from SUPPORT_EMAIL,
// which is also used by other support and payout flows.
const BRAND_SUGGESTION_EMAIL = (process.env.BRAND_SUGGESTION_EMAIL || "hello@wecollab.com").trim()

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

function isEmail(value?: string) {
  if (!value) return false
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)
}

export async function suggestBrand(req: Request, res: Response) {
  try {
    const authUser = (req as any).user
    if (!authUser?._id) return res.status(401).send("unauthorized")

    const {
      brandName,
      website,
      contactEmail,
      notes,
    } = req.body as {
      brandName?: string
      website?: string
      contactEmail?: string
      notes?: string
    }

    const name = (brandName || "").replace(/[\r\n]+/g, " ").trim().slice(0, 160)
    if (name.length < 2) {
      return res.status(400).json({ error: "brand_name_required" })
    }

    const web = (website || "").trim().slice(0, 500)
    const contact = (contactEmail || "").trim().slice(0, 254)
    if (contact && !isEmail(contact)) {
      return res.status(400).json({ error: "invalid_contact_email" })
    }

    const msg = (notes || "").trim().slice(0, 5000)

    const safeName = escapeHtml(name)
    const subject = `Brand suggestion: ${name}`
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:16px;">
        <h2>Brand suggestion</h2>
        <p><strong>Brand:</strong> ${safeName}</p>
        ${web ? `<p><strong>Website:</strong> ${escapeHtml(web)}</p>` : ""}
        ${contact ? `<p><strong>Contact email:</strong> ${escapeHtml(contact)}</p>` : ""}
        ${msg ? `<p><strong>Notes:</strong><br/>${escapeHtml(msg).replace(/\n/g, "<br/>")}</p>` : ""}
        <hr/>
        <p><strong>From user:</strong> ${escapeHtml(String(authUser?.email || "unknown"))} (${escapeHtml(String(authUser?._id))})</p>
      </div>
    `

    await sendSystemEmail(BRAND_SUGGESTION_EMAIL, subject, html)
    return res.json({ ok: true })
  } catch (e: any) {
    console.error("[support suggestBrand] error:", e)
    return res.status(500).json({ error: "failed_to_send" })
  }
}
