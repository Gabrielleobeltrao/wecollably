import { Request, Response } from "express"
import mongoose from "mongoose"
import { User } from "../models/user.js"
import { EmailQuotaAddon } from "../models/emailQuotaAddon.js"
import { getEmailQuotaAddonPack } from "../config/emailQuotaAddons.js"
import { getEmailQuotaAddonSummary } from "../services/emailQuotaUsage.js"

/** POST /admin/users/:id/email-addons/grant */
export async function grantAdminEmailQuotaAddon(req: Request, res: Response) {
  let userId: mongoose.Types.ObjectId
  try { userId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  const pack = getEmailQuotaAddonPack(req.body?.packKey)
  if (!pack) return res.status(400).json({ error: "invalid_email_addon_pack" })

  const user = await User.findById(userId).select({ role: 1, firstName: 1, email: 1 }).lean() as any
  if (!user) return res.status(404).json({ error: "user_not_found" })
  if (!["Creator", "Adm"].includes(String(user.role))) {
    return res.status(409).json({ error: "email_addons_are_creator_only" })
  }

  await EmailQuotaAddon.create({
    userId,
    emailsGranted: pack.emails,
    emailsRemaining: pack.emails,
    source: "admin_gift",
    packKey: pack.key,
    grantedByUserId: String((req as any).user?._id || ""),
    note: String(req.body?.note || "").trim().slice(0, 300),
  })
  await User.updateOne(
    { _id: userId },
    { $set: {
      "pendingEmailAddonNotice.emailsAdded": pack.emails,
      "pendingEmailAddonNotice.triggeredAt": new Date(),
      "pendingEmailAddonNotice.source": "admin_gift",
    } },
  )

  return res.json({ ok: true, summary: await getEmailQuotaAddonSummary(userId) })
}
