import { Request, Response } from "express"
import { EmailLog } from "../models/emailLog.js"

const ONE_BY_ONE_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
  "base64"
)

export async function trackOpen(req: Request, res: Response) {
  try {
    const tid = String(req.query.tid || "")
    if (tid) {
      const now = new Date()
      const log = await EmailLog.findOne({ trackingId: tid })
        .select("_id threadId userId firstOpenAt")
        .lean()

      const update: Record<string, any> = {
        $push: { openEvents: { at: now, ip: req.ip, ua: req.get("user-agent") || "" } },
      }
      if (!log?.firstOpenAt) {
        update.$set = { firstOpenAt: now }
      }

      await EmailLog.updateOne({ trackingId: tid }, update)

      // abertura não deve interromper follow-ups
    }
  } catch (e) {
    console.error("[trackOpen] error:", e)
  } finally {
    res.setHeader("Content-Type", "image/gif")
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate")
    res.status(200).send(ONE_BY_ONE_GIF)
  }
}
