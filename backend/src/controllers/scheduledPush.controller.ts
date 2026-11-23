import { Request, Response } from "express"
import mongoose from "mongoose"
import { ScheduledPushAlert } from "../models/scheduledPushAlert.js"
import { parseScheduledPushAudience, resolveScheduledPushAudience } from "../services/scheduledPushAudience.js"
import { runScheduledPushAlerts } from "../scheduler/scheduledPushAlerts.js"
import { getWebPushConfig } from "../services/webPush.js"

function toAdminAlert(alert: any) {
  return {
    id: String(alert._id),
    title: alert.title,
    body: alert.body,
    scheduledAt: alert.scheduledAt,
    timezone: alert.timezone,
    audience: alert.audience || { plans: [], signupWindow: "all", verifiedOnly: false, emails: [] },
    estimatedAccounts: Number(alert.estimatedAccounts || 0),
    estimatedDevices: Number(alert.estimatedDevices || 0),
    status: alert.status,
    sentAt: alert.sentAt || null,
    subscriptions: Number(alert.subscriptions || 0),
    accepted: Number(alert.accepted || 0),
    failed: Number(alert.failed || 0),
    error: alert.error || "",
    createdAt: alert.createdAt,
  }
}

/** GET /admin/notifications/scheduled — custom date-triggered push alerts and their history. */
export async function listScheduledPushAlerts(_req: Request, res: Response) {
  const alerts = await ScheduledPushAlert.find()
    .sort({ createdAt: -1 })
    .limit(100)
    .lean()
  return res.json({ alerts: alerts.map(toAdminAlert) })
}

/** POST /admin/notifications/scheduled/preview — current matching opted-in accounts and devices. */
export async function previewScheduledPushAudience(req: Request, res: Response) {
  const audience = parseScheduledPushAudience(req.body?.audience)
  if (!audience) return res.status(400).json({ error: "invalid_scheduled_push_audience" })
  try {
    const resolved = await resolveScheduledPushAudience(audience)
    return res.json({ accounts: resolved.userIds.length, devices: resolved.subscriptions.length })
  } catch (error) {
    console.error("[scheduledPushAlerts] audience preview failed:", error)
    return res.status(500).json({ error: "failed_to_preview_scheduled_push_audience" })
  }
}

/** POST /admin/notifications/scheduled — schedule a one-time push for opted-in app users. */
export async function createScheduledPushAlert(req: Request, res: Response) {
  if (!getWebPushConfig().configured) {
    return res.status(503).json({ error: "web_push_not_configured" })
  }

  const title = String(req.body?.title || "").trim()
  const body = String(req.body?.body || "").trim()
  const sendNow = req.body?.sendNow === true
  const scheduledAt = sendNow ? new Date(Date.now() - 1_000) : new Date(String(req.body?.scheduledAt || ""))
  const timezone = String(req.body?.timezone || "").trim()
  const audience = parseScheduledPushAudience(req.body?.audience ?? {})

  if (!title || title.length > 70) return res.status(400).json({ error: "title_must_be_1_to_70_characters" })
  if (!body || body.length > 180) return res.status(400).json({ error: "body_must_be_1_to_180_characters" })
  if (!Number.isFinite(scheduledAt.getTime())) return res.status(400).json({ error: "invalid_scheduled_at" })
  if (!sendNow && scheduledAt.getTime() <= Date.now()) return res.status(400).json({ error: "scheduled_at_must_be_in_the_future" })
  if (!audience) return res.status(400).json({ error: "invalid_scheduled_push_audience" })
  if (timezone.length > 100) return res.status(400).json({ error: "invalid_timezone" })
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(scheduledAt)
  } catch {
    return res.status(400).json({ error: "invalid_timezone" })
  }

  const resolvedAudience = await resolveScheduledPushAudience(audience)
  const alert = await ScheduledPushAlert.create({
    title,
    body,
    scheduledAt,
    timezone,
    audience,
    estimatedAccounts: resolvedAudience.userIds.length,
    estimatedDevices: resolvedAudience.subscriptions.length,
    createdBy: String((req as any).user?._id || ""),
  })
  if (sendNow) {
    void runScheduledPushAlerts().catch(error => console.error("[scheduledPushAlerts] immediate run failed:", error))
  }
  return res.status(201).json({ alert: toAdminAlert(alert) })
}

/** POST /admin/notifications/scheduled/:id/cancel — cancel only before delivery starts. */
export async function cancelScheduledPushAlert(req: Request, res: Response) {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "invalid_alert_id" })
  const alert = await ScheduledPushAlert.findOneAndUpdate(
    { _id: req.params.id, status: "scheduled" },
    { $set: { status: "cancelled" } },
    { new: true },
  ).lean()
  if (alert) return res.json({ alert: toAdminAlert(alert) })

  const existing = await ScheduledPushAlert.findById(req.params.id).select({ status: 1 }).lean()
  if (!existing) return res.status(404).json({ error: "scheduled_alert_not_found" })
  return res.status(409).json({ error: "scheduled_alert_can_no_longer_be_cancelled", status: existing.status })
}
