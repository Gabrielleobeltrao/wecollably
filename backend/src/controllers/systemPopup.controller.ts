import { Request, Response } from "express"
import mongoose from "mongoose"
import { User } from "../models/user.js"
import {
  SYSTEM_POPUP_CATALOG,
  SYSTEM_PUSH_ALERT_CATALOG,
  SystemPopupConfig,
  SystemPopupEvent,
  type SystemPushAlertKey,
  type SystemPopupEventAction,
  type SystemPopupKey,
} from "../models/systemPopup.js"
import { AppNotificationAudit, WebPushAlert } from "../models/webPush.js"

function catalogItem(value: unknown) {
  return SYSTEM_POPUP_CATALOG.find(item => item.key === String(value || ""))
}

async function ensurePopupConfig(popupKey: SystemPopupKey) {
  const item = catalogItem(popupKey)!
  return SystemPopupConfig.findOneAndUpdate(
    { popupKey },
    { $setOnInsert: { popupKey, enabled: item.enabledByDefault } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean()
}

async function ensurePushAlertConfig(alertKey: SystemPushAlertKey) {
  const item = SYSTEM_PUSH_ALERT_CATALOG.find(alert => alert.key === alertKey)!
  return SystemPopupConfig.findOneAndUpdate(
    { popupKey: alertKey },
    { $setOnInsert: { popupKey: alertKey, enabled: item.enabledByDefault } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean()
}

/** GET /user/notification-popups/status — active switches for built-in in-app notices. */
export async function getUserPopupStatus(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const configs = await Promise.all(SYSTEM_POPUP_CATALOG.map(item => ensurePopupConfig(item.key)))
  return res.json({
    popups: Object.fromEntries(configs.map((config, index) => [
      SYSTEM_POPUP_CATALOG[index].key,
      Boolean(config?.enabled),
    ])),
  })
}

/** POST /user/notification-popups/events — records impressions and user actions against their authenticated account. */
export async function recordUserPopupEvent(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const item = catalogItem(req.body?.popupKey)
  const displayId = String(req.body?.displayId || "")
  const action = String(req.body?.action || "") as SystemPopupEventAction
  if (!item) return res.status(400).json({ error: "invalid_popup_key" })
  if (!/^[a-z0-9-]{16,80}$/i.test(displayId)) return res.status(400).json({ error: "invalid_display_id" })
  if (!["shown", "cta_click", "close", "not_now"].includes(action)) return res.status(400).json({ error: "invalid_popup_action" })

  try {
    const recorded = await SystemPopupEvent.updateOne(
      { userId, popupKey: item.key, displayId, action },
      { $setOnInsert: { userId, popupKey: item.key, displayId, action } },
      { upsert: true },
    )
    if (recorded.upsertedCount) {
      try {
        await AppNotificationAudit.create({
          userId,
          eventType: "in_app_popup",
          actor: "user",
          source: "popup",
          popupKey: item.key,
          popupAction: action,
          details: { displayId },
        })
      } catch (error: any) {
        console.warn("[notifications] popup audit write failed:", error?.message || error)
      }
    }
  } catch (error: any) {
    if (error?.code !== 11000) throw error
  }
  return res.json({ ok: true })
}

/** GET /admin/notifications/popups — built-in popup controls plus outcome analytics. */
export async function getAdminSystemPopups(req: Request, res: Response) {
  const windowKey = String(req.query.window || "")
  const windowDays = windowKey === "24h" ? 1 : windowKey === "7d" ? 7 : windowKey === "30d" ? 30 : 0
  const rangeStart = windowDays === 1
    ? new Date(Date.now() - 24 * 60 * 60 * 1000)
    : windowDays ? new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000) : null
  const rangeFilter = rangeStart ? { createdAt: { $gte: rangeStart } } : {}
  await Promise.all([
    ...SYSTEM_POPUP_CATALOG.map(item => ensurePopupConfig(item.key)),
    ...SYSTEM_PUSH_ALERT_CATALOG.map(item => ensurePushAlertConfig(item.key)),
  ])
  const configKeys = [
    ...SYSTEM_POPUP_CATALOG.map(item => item.key),
    ...SYSTEM_PUSH_ALERT_CATALOG.map(item => item.key),
  ]
  const [configs, recentEvents, recentPushEvents] = await Promise.all([
    SystemPopupConfig.find({ popupKey: { $in: configKeys } }).lean(),
    SystemPopupEvent.find({ popupKey: { $in: SYSTEM_POPUP_CATALOG.map(item => item.key) }, ...rangeFilter })
      .sort({ createdAt: -1 }).limit(100).lean(),
    WebPushAlert.find({ $or: [
      { eventKey: { $regex: "^usage:(email|ai):.*:(70|90|100)$" } },
      { eventKey: { $regex: "^billing:ending-soon:" } },
      { eventKey: { $regex: "^inbox:brand-reply:" } },
      { eventKey: { $regex: "^affiliate:code-used:" } },
    ], ...rangeFilter }).sort({ createdAt: -1 }).limit(100).lean(),
  ])
  const configByKey = new Map(configs.map(config => [config.popupKey, config] as const))

  const popups = await Promise.all(SYSTEM_POPUP_CATALOG.map(async item => {
    const [actions, uniqueViewers, lastShown] = await Promise.all([
      SystemPopupEvent.aggregate([
        { $match: { popupKey: item.key, ...rangeFilter } },
        { $group: { _id: "$action", count: { $sum: 1 } } },
      ]),
      SystemPopupEvent.distinct("userId", { popupKey: item.key, action: "shown", ...rangeFilter }),
      SystemPopupEvent.findOne({ popupKey: item.key, action: "shown", ...rangeFilter }).sort({ createdAt: -1 }).select({ createdAt: 1 }).lean(),
    ])
    const count = (action: SystemPopupEventAction) => Number(actions.find(row => row._id === action)?.count || 0)
    const config = configByKey.get(item.key)
    return {
      key: item.key,
      name: item.name,
      description: item.description,
      enabled: config?.enabled ?? item.enabledByDefault,
      updatedAt: config?.updatedAt || null,
      metrics: {
        impressions: count("shown"),
        uniqueViewers: uniqueViewers.length,
        ctaClicks: count("cta_click"),
        dismissals: count("close") + count("not_now"),
        closed: count("close"),
        notNow: count("not_now"),
        lastShownAt: lastShown?.createdAt || null,
      },
    }
  }))

  const pushAlerts = await Promise.all(SYSTEM_PUSH_ALERT_CATALOG.map(async item => {
    let pattern: string
    if (item.key === "brand_reply_received") {
      pattern = "^inbox:brand-reply:"
    } else if (item.key === "plan_ending_soon") {
      pattern = "^billing:ending-soon:"
    } else if (item.key === "affiliate_code_used") {
      pattern = "^affiliate:code-used:"
    } else {
      const [, metric, threshold] = item.key.match(/^(email|ai)_usage_(70|90|100)$/) || []
      const metricKey = metric === "email" ? "email" : "ai"
      pattern = `^usage:${metricKey}:.*:${threshold}$`
    }
    const filter = { eventKey: { $regex: pattern }, ...rangeFilter }
    const [attempts, uniqueUsers, lastTriggered] = await Promise.all([
      WebPushAlert.countDocuments(filter),
      WebPushAlert.distinct("userId", filter),
      WebPushAlert.findOne(filter).sort({ createdAt: -1 }).select({ createdAt: 1 }).lean(),
    ])
    const config = configByKey.get(item.key)
    return {
      key: item.key,
      name: item.name,
      description: item.description,
      previewTitle: item.previewTitle,
      previewBody: item.previewBody,
      enabled: config?.enabled ?? item.enabledByDefault,
      updatedAt: config?.updatedAt || null,
      metrics: {
        attempts,
        uniqueUsers: uniqueUsers.length,
        lastTriggeredAt: lastTriggered?.createdAt || null,
      },
    }
  }))

  const userIds = [...new Set([
    ...recentEvents.map(event => String(event.userId)),
    ...recentPushEvents.map(event => String(event.userId)),
  ])].filter(id => mongoose.Types.ObjectId.isValid(id))
  const users = userIds.length
    ? await User.find({ _id: { $in: userIds.map(id => new mongoose.Types.ObjectId(id)) } })
      .select({ name: 1, firstName: 1, lastName: 1, email: 1 }).lean() as any[]
    : []
  const userById = new Map(users.map(user => [String(user._id), user] as const))
  const recent = recentEvents.map(event => {
    const user: any = userById.get(String(event.userId))
    return {
      id: String(event._id),
      popupKey: event.popupKey,
      displayId: event.displayId,
      action: event.action,
      userId: String(event.userId),
      userName: user?.name || [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim() || user?.email || "Deleted account",
      userEmail: user?.email || "",
      createdAt: event.createdAt,
    }
  })
  const recentPushAlerts = recentPushEvents.map(event => {
    const match = event.eventKey.match(/^usage:(email|ai):.*:(70|90|100)$/)
    const key = event.eventKey.startsWith("inbox:brand-reply:")
      ? "brand_reply_received"
      : event.eventKey.startsWith("billing:ending-soon:")
        ? "plan_ending_soon"
        : event.eventKey.startsWith("affiliate:code-used:")
          ? "affiliate_code_used"
          : match ? `${match[1]}_usage_${match[2]}` : ""
    const item = SYSTEM_PUSH_ALERT_CATALOG.find(alert => alert.key === key)
    const user: any = userById.get(String(event.userId))
    return {
      id: String(event._id),
      key,
      name: item?.name || "Automatic app alert",
      userId: String(event.userId),
      userName: user?.name || [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim() || user?.email || "Deleted account",
      userEmail: user?.email || "",
      createdAt: event.createdAt,
    }
  })
  return res.json({ window: windowDays ? windowKey : "all", popups, pushAlerts, recentPushAlerts, recent })
}

/** PATCH /admin/notifications/popups/:popupKey — fast global pause/resume. */
export async function setAdminSystemPopup(req: Request, res: Response) {
  const popup = catalogItem(req.params.popupKey)
  const pushAlert = SYSTEM_PUSH_ALERT_CATALOG.find(item => item.key === req.params.popupKey)
  const item = popup || pushAlert
  if (!item) return res.status(404).json({ error: "notification_not_found" })
  if (typeof req.body?.enabled !== "boolean") return res.status(400).json({ error: "enabled_must_be_boolean" })
  const config = await SystemPopupConfig.findOneAndUpdate(
    { popupKey: item.key },
    {
      $set: { enabled: req.body.enabled, updatedBy: String((req as any).user?._id || "") },
      $setOnInsert: { popupKey: item.key },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean()
  return res.json({ key: item.key, enabled: Boolean(config?.enabled), updatedAt: config?.updatedAt || null })
}
