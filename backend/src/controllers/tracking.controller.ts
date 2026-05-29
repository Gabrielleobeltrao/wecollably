import { Request, Response } from "express"
import { EmailLog } from "../models/emailLog.js"
import { Message } from "../models/message.js"

const ONE_BY_ONE_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
  "base64"
)

export async function trackOpen(req: Request, res: Response) {
  try {
    const tid = String(req.query.tid || "")
    if (tid) {
      const now = new Date()
      const ip  = req.ip
      const ua  = req.get("user-agent") || ""

      // Atualiza Message (mostrado na thread do /inbox) — em paralelo
      // procura também o EmailLog histórico (mantido pro admin analytics).
      const [msg, log] = await Promise.all([
        Message.findOne({ trackingId: tid }).select("_id firstOpenAt").lean(),
        EmailLog.findOne({ trackingId: tid }).select("_id firstOpenAt").lean(),
      ])

      const msgUpdate: Record<string, any> = {
        $push: { openEvents: { at: now, ip, ua } },
      }
      if (msg && !msg.firstOpenAt) msgUpdate.$set = { firstOpenAt: now }

      const logUpdate: Record<string, any> = {
        $push: { openEvents: { at: now, ip, ua } },
      }
      if (log && !log.firstOpenAt) logUpdate.$set = { firstOpenAt: now }

      await Promise.all([
        msg ? Message.updateOne({ _id: msg._id }, msgUpdate) : Promise.resolve(),
        log ? EmailLog.updateOne({ _id: log._id }, logUpdate) : Promise.resolve(),
      ])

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
