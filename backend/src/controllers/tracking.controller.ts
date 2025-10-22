import { Request, Response } from "express"
import { EmailLog } from "../models/emailLog"

const ONE_BY_ONE_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
  "base64"
)

export async function trackOpen(req: Request, res: Response) {
  try {
    const tid = String(req.query.tid || "")
    if (tid) {
      const now = new Date()
      // log leve p/ depuração (remova em prod se quiser)
      // console.log("[trackOpen] hit", tid, req.ip, req.get("user-agent"))

      await EmailLog.updateOne(
        { trackingId: tid },
        {
          $push: { openEvents: { at: now, ip: req.ip, ua: req.get("user-agent") || "" } },
          $set: { firstOpenAt: now },
        }
      )
    }
  } catch (e) {
    console.error("[trackOpen] error:", e)
  } finally {
    res.setHeader("Content-Type", "image/gif")
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate")
    res.status(200).send(ONE_BY_ONE_GIF)
  }
}