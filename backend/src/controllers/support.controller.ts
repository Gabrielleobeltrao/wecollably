import { Request, Response } from "express"
import { sendSystemEmail } from "../services/mailer/system.js"

const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || "wecollably@gmail.com"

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

    const name = (brandName || "").trim()
    if (name.length < 2) {
      return res.status(400).json({ error: "brand_name_required" })
    }

    const web = (website || "").trim()
    const contact = (contactEmail || "").trim()
    if (contact && !isEmail(contact)) {
      return res.status(400).json({ error: "invalid_contact_email" })
    }

    const msg = (notes || "").trim()

    const subject = `Brand suggestion: ${name}`
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:16px;">
        <h2>Brand suggestion</h2>
        <p><strong>Brand:</strong> ${name}</p>
        ${web ? `<p><strong>Website:</strong> ${web}</p>` : ""}
        ${contact ? `<p><strong>Contact email:</strong> ${contact}</p>` : ""}
        ${msg ? `<p><strong>Notes:</strong><br/>${msg.replace(/\n/g, "<br/>")}</p>` : ""}
        <hr/>
        <p><strong>From user:</strong> ${authUser?.email || "unknown"} (${authUser?._id})</p>
      </div>
    `

    await sendSystemEmail(SUPPORT_EMAIL, subject, html)
    return res.json({ ok: true })
  } catch (e: any) {
    console.error("[support suggestBrand] error:", e)
    return res.status(500).json({ error: "failed_to_send" })
  }
}
