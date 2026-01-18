import { Request, Response } from "express"
import dayjs from "dayjs"
import { Types } from "mongoose"
import { EmailLog } from "../models/emailLog.js"
import { Brand } from "../models/brand.js"

type ActivityType = "sent" | "followup" | "failed" | "replied" | "opened"

export type ActivityItem = {
  id: string
  logId: string
  type: ActivityType
  title: string
  subtitle?: string
  at: string // ISO
  brandId?: string
  brandName?: string
  firstOpenAt?: string | null
  openCount?: number
  replyAt?: string | null
  stopReason?: string | null
}

type EmailLogLean = {
  _id: any
  brandId?: any
  to: string
  subject?: string
  status: "sent" | "failed"
  error?: string | null
  isFollowup?: boolean
  followupIndex?: number
  replied?: boolean
  createdAt: Date
  updatedAt: Date
  firstOpenAt?: Date | null
  openEvents?: { at?: Date | null; ip?: string; ua?: string }[]
  replyAt?: Date | null
  stopReason?: string | null
}

/** GET /activity/recent?limit=30&before=ISO&type=(sent|followup|failed|replied|opened) */
export async function listRecentActivity(req: Request, res: Response) {
  try {
    const authUser = (req as any).user
    if (!authUser?._id) return res.status(401).send("unauthorized")

    const userId = authUser._id
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30))
    const before = typeof req.query.before === "string" ? req.query.before : undefined
    const typeFilter = typeof req.query.type === "string" ? (req.query.type as ActivityType) : undefined

    const q: any = { userId }
    if (before) q.createdAt = { $lt: new Date(before) }

    if (typeFilter === "failed") {
      q.status = "failed"
    } else if (typeFilter === "replied") {
      q.replied = true
    } else if (typeFilter === "followup") {
      q.status = "sent"; q.isFollowup = true; q.replied = false
    } else if (typeFilter === "sent") {
      q.status = "sent"; q.isFollowup = { $in: [false, null] }; q.replied = false
    } else if (typeFilter === "opened") {
      q.status = "sent"; q.replied = false
      q.$or = [
        { firstOpenAt: { $ne: null } },
        { openEvents: { $exists: true, $not: { $size: 0 } } },
      ]
    }

    const rawLogs = await EmailLog.find(q)
      .select("_id brandId to subject status error isFollowup followupIndex replied createdAt updatedAt firstOpenAt openEvents replyAt stopReason")
      .sort({ createdAt: -1 })
      .limit(limit * 2)
      .lean()
      .exec()

    const logs = rawLogs as unknown as EmailLogLean[]

    const brandIds = Array.from(new Set(
      logs.map(l => (l.brandId ? String(l.brandId) : null)).filter(Boolean) as string[]
    ))
    const brandMap: Record<string, string> = {}
    if (brandIds.length) {
      const brands = await Brand.find({ _id: { $in: brandIds } }, { name: 1 }).lean()
      for (const b of brands) brandMap[String(b._id)] = b.name
    }

    const items: ActivityItem[] = []

    for (const l of logs) {
      const brandId = l.brandId ? String(l.brandId) : undefined
      const brandName = brandId ? brandMap[brandId] : undefined
      const who = brandName || l.to || ""

      let cleanSubject = (l.subject || "").trim()
      if (cleanSubject) cleanSubject = cleanSubject.replace(/^(re|fwd|fw):\s*/i, "").trim()
      const subject = cleanSubject ? `“${cleanSubject}”` : null
      const subtitle = [subject, l.to ? `to ${l.to}` : null].filter(Boolean).join(" • ") || undefined

      const firstOpenAtIso = l.firstOpenAt ? new Date(l.firstOpenAt).toISOString() : null
      const openCount = Array.isArray(l.openEvents) ? l.openEvents.length : 0
      const wasOpened = !!firstOpenAtIso || openCount > 0

      const replyAtIso = l.replyAt
        ? new Date(l.replyAt).toISOString()
        : (l.replied ? new Date(l.updatedAt).toISOString() : null)

      let type: ActivityType = "sent"
      if (l.status === "failed") type = "failed"
      else if (l.replied)       type = "replied"
      else if (wasOpened)       type = "opened"
      else if (l.isFollowup)    type = "followup"
      else                      type = "sent"

      const title =
        type === "failed"   ? `Failed to ${who}` :
        type === "replied"  ? `Replied from ${l.to}` :
        type === "opened"   ? `Opened by ${l.to}` :
        type === "followup" ? `Follow-up #${l.followupIndex || 1} sent${brandName ? ` to ${brandName}` : ""}` :
                              `Email sent${brandName ? ` to ${brandName}` : ""}`

      const at =
        type === "failed"   ? new Date(l.createdAt).toISOString()
      : type === "replied"  ? (replyAtIso || new Date(l.updatedAt).toISOString())
      : type === "opened"   ? (firstOpenAtIso || new Date(l.createdAt).toISOString())
      : /* followup/sent */    new Date(l.createdAt).toISOString()

      items.push({
        id:
          type === "failed"   ? `failed:${l._id}` :
          type === "replied"  ? `replied:${l._id}` :
          type === "opened"   ? `opened:${l._id}` :
          type === "followup" ? `followup:${l._id}` :
                                `sent:${l._id}`,
        logId: String(l._id),
        type,
        title,
        subtitle,
        at,
        brandId,
        brandName,
        firstOpenAt: firstOpenAtIso,
        openCount,
        replyAt: replyAtIso,
        stopReason: l.stopReason ?? null,
      })
    }

    items.sort((a, b) => +new Date(b.at) - +new Date(a.at))
    const sliced = items.slice(0, limit)
    const nextBefore = sliced.length ? dayjs(sliced[sliced.length - 1].at).toISOString() : null

    return res.json({ items: sliced, nextBefore })
  } catch (e: any) {
    console.error("[activity] error:", e)
    return res.status(500).json({ error: "failed_to_list_activity" })
  }
}

/** POST /activity/mark-replied */
export async function markReplied(req: Request, res: Response) {
  try {
    const authUser = (req as any).user
    if (!authUser?._id) return res.status(401).send("unauthorized")

    const { logId } = req.body as { logId?: string }
    if (!logId || !Types.ObjectId.isValid(logId)) {
      return res.status(400).json({ error: "invalid_log_id" })
    }

    const log = await EmailLog.findOne({ _id: logId, userId: authUser._id })
      .select("_id threadId userId")
      .lean()
    if (!log) return res.status(404).json({ error: "log_not_found" })

    const now = new Date()

    if (log.threadId) {
      await EmailLog.updateMany(
        { userId: authUser._id, threadId: log.threadId },
        {
          $set: {
            replyAt: now,
            nextFollowupAt: null,
            stopReason: "manual_replied",
          },
        }
      )
    } else {
      await EmailLog.updateOne(
        { _id: logId, userId: authUser._id },
        {
          $set: {
            replyAt: now,
            nextFollowupAt: null,
            stopReason: "manual_replied",
          },
        }
      )
    }

    return res.json({ ok: true })
  } catch (e: any) {
    console.error("[activity mark-replied] error:", e)
    return res.status(500).json({ error: "failed_to_mark_replied" })
  }
}
