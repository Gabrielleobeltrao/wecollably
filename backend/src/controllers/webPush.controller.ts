import { Request, Response } from "express"
import { adminWindowStart } from "../lib/adminDateRange.js"
import mongoose from "mongoose"
import { User } from "../models/user.js"
import { TalentRelationship } from "../models/talentRelationship.js"
import { parseScheduledPushAudience, resolveScheduledPushAudience } from "../services/scheduledPushAudience.js"
import { AppNotificationAudit, PwaInstallation, WEB_PUSH_PREFERENCE_DEFAULTS, WebPushNotification, WebPushPreference, WebPushSubscription } from "../models/webPush.js"
import { deliverPushToSubscriptions, getWebPushConfig } from "../services/webPush.js"
import { isAffiliateAccessEnabled } from "../services/affiliateAccess.js"
import type { WebPushPreferences } from "../services/webPush.js"

function endpointAllowed(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase()
    return url.protocol === "https:" && !url.username && !url.password && (!url.port || url.port === "443") && (
      host === "fcm.googleapis.com" ||
      host.endsWith(".push.apple.com") ||
      host === "updates.push.services.mozilla.com" ||
      host === "push.services.mozilla.com" ||
      host.endsWith(".push.services.mozilla.com") ||
      host.endsWith(".notify.windows.com")
    )
  } catch { return false }
}

const NOTIFICATION_AUDIT_EVENT_TYPES = [
  "push_delivery", "pwa_install", "push_enabled", "push_disabled", "push_preferences_changed",
  "push_endpoint_expired", "in_app_popup",
] as const

async function writeNotificationAudit(event: Record<string, unknown>) {
  try {
    await AppNotificationAudit.create(event)
  } catch (error: any) {
    console.warn("[webPush] notification audit write failed:", error?.message || error)
  }
}

function notificationAuditRange(window: unknown) {
  const windowKey = String(window || "all")
  const from = adminWindowStart(windowKey)
  return { window: from ? windowKey : "all", filter: from ? { createdAt: { $gte: from } } : {} }
}

function notificationAuditTypeFilter(type: unknown) {
  const key = String(type || "all")
  if (key === "push") return { eventType: "push_delivery" }
  if (key === "account") return { eventType: { $in: ["pwa_install", "push_enabled", "push_disabled", "push_preferences_changed", "push_endpoint_expired"] } }
  if (key === "popup") return { eventType: "in_app_popup" }
  return { eventType: { $in: NOTIFICATION_AUDIT_EVENT_TYPES } }
}

async function notificationAuditMetrics(filter: Record<string, unknown>) {
  const [row] = await AppNotificationAudit.aggregate([
    { $match: filter },
    { $group: {
      _id: null,
      events: { $sum: 1 },
      pushNotifications: { $sum: { $cond: [{ $eq: ["$eventType", "push_delivery"] }, 1, 0] } },
      providerAccepted: { $sum: { $cond: [{ $gt: [{ $ifNull: ["$acceptedDevices", 0] }, 0] }, 1, 0] } },
      deviceReceipts: { $sum: { $cond: [{ $ne: [{ $ifNull: ["$receivedAt", null] }, null] }, 1, 0] } },
      clicks: { $sum: { $cond: [{ $ne: [{ $ifNull: ["$clickedAt", null] }, null] }, 1, 0] } },
      failedNotifications: { $sum: { $cond: [{ $eq: ["$deliveryStatus", "failed"] }, 1, 0] } },
      installs: { $sum: { $cond: [{ $eq: ["$eventType", "pwa_install"] }, 1, 0] } },
      pushEnabled: { $sum: { $cond: [{ $eq: ["$eventType", "push_enabled"] }, 1, 0] } },
      pushDisabled: { $sum: { $cond: [{ $eq: ["$eventType", "push_disabled"] }, 1, 0] } },
      popupShown: { $sum: { $cond: [{ $and: [{ $eq: ["$eventType", "in_app_popup"] }, { $eq: ["$popupAction", "shown"] }] }, 1, 0] } },
      popupActions: { $sum: { $cond: [{ $and: [{ $eq: ["$eventType", "in_app_popup"] }, { $ne: ["$popupAction", "shown"] }] }, 1, 0] } },
    } },
  ])
  const fields = ["events", "pushNotifications", "providerAccepted", "deviceReceipts", "clicks", "failedNotifications", "installs", "pushEnabled", "pushDisabled", "popupShown", "popupActions"] as const
  return Object.fromEntries(fields.map(key => [key, Number(row?.[key] || 0)]))
}

function serializeNotificationAudit(event: any, user?: any) {
  return {
    id: String(event._id),
    userId: String(event.userId),
    userName: user?.name || [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim() || user?.email || "Deleted account",
    userEmail: user?.email || "",
    eventType: event.eventType,
    actor: event.actor || "system",
    actorUserId: event.actorUserId || "",
    source: event.source || "",
    category: event.category || "",
    title: event.title || "",
    body: event.body || "",
    url: event.url || "",
    deliveryStatus: event.deliveryStatus || "",
    targetedDevices: Number(event.targetedDevices || 0),
    acceptedDevices: Number(event.acceptedDevices || 0),
    failedDevices: Number(event.failedDevices || 0),
    sentAt: event.sentAt || null,
    receivedAt: event.receivedAt || null,
    clickedAt: event.clickedAt || null,
    platform: event.platform || "",
    popupKey: event.popupKey || "",
    popupAction: event.popupAction || "",
    details: event.details || null,
    createdAt: event.createdAt,
  }
}

/** GET /admin/notifications/activity — paginated recipient-level app notification and device audit. */
export async function getAdminNotificationAudit(req: Request, res: Response) {
  const { window, filter: rangeFilter } = notificationAuditRange(req.query.window)
  const typeFilter = notificationAuditTypeFilter(req.query.type)
  const page = Math.max(1, Math.min(100_000, Number.parseInt(String(req.query.page || "1"), 10) || 1))
  const limit = Math.max(10, Math.min(100, Number.parseInt(String(req.query.limit || "30"), 10) || 30))
  const filter = { ...rangeFilter, ...typeFilter }
  const [total, events, metrics] = await Promise.all([
    AppNotificationAudit.countDocuments(filter),
    AppNotificationAudit.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    notificationAuditMetrics(filter),
  ])
  const userIds = [...new Set(events.map(event => String(event.userId)))].filter(mongoose.Types.ObjectId.isValid)
  const users = userIds.length
    ? await User.find({ _id: { $in: userIds.map(id => new mongoose.Types.ObjectId(id)) } }).select({ name: 1, firstName: 1, lastName: 1, email: 1 }).lean() as any[]
    : []
  const userById = new Map(users.map(user => [String(user._id), user] as const))
  return res.json({ window, type: String(req.query.type || "all"), page, limit, total, metrics, events: events.map(event => serializeNotificationAudit(event, userById.get(String(event.userId)))) })
}

/** GET /admin/users/:id/notification-history — one account's paginated notification audit. */
export async function getAdminUserNotificationAudit(req: Request, res: Response) {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "invalid_user_id" })
  const userId = String(new mongoose.Types.ObjectId(req.params.id))
  const page = Math.max(1, Math.min(100_000, Number.parseInt(String(req.query.page || "1"), 10) || 1))
  const limit = Math.max(10, Math.min(50, Number.parseInt(String(req.query.limit || "20"), 10) || 20))
  const filter = { userId }
  const [total, events, metrics] = await Promise.all([
    AppNotificationAudit.countDocuments(filter),
    AppNotificationAudit.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    notificationAuditMetrics(filter),
  ])
  const user = await User.findById(userId).select({ name: 1, firstName: 1, lastName: 1, email: 1 }).lean()
  return res.json({ page, limit, total, metrics, events: events.map(event => serializeNotificationAudit(event, user)) })
}

export async function trackPwaInstallation(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const installationId = String(req.body?.installationId || "")
  const source = String(req.body?.source || "")
  const platform = String(req.body?.platform || "other")
  if (!/^[a-z0-9-]{20,100}$/i.test(installationId)) return res.status(400).json({ error: "invalid_installation_id" })
  if (source !== "appinstalled" && source !== "standalone_launch") return res.status(400).json({ error: "invalid_install_source" })
  if (!["ios", "android", "desktop", "other"].includes(platform)) return res.status(400).json({ error: "invalid_platform" })
  const now = new Date()
  const installation = await PwaInstallation.updateOne(
    { userId, installationId },
    {
      $set: {
        source,
        platform,
        lastSeenAt: now,
      },
      $setOnInsert: { userId, installationId, firstInstalledAt: now },
    },
    { upsert: true },
  )
  if (installation.upsertedCount) {
    await writeNotificationAudit({
      userId,
      eventType: "pwa_install",
      actor: "user",
      source: "account",
      platform,
      details: { source },
    })
  }
  return res.json({ ok: true })
}

export async function getUserPushSettings(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const config = getWebPushConfig()
  const [activeSubscriptions, savedPreferences, user, talentUser] = await Promise.all([
    WebPushSubscription.countDocuments({ userId, active: true }),
    WebPushPreference.findOneAndUpdate(
      { userId },
      { $setOnInsert: { userId, ...WEB_PUSH_PREFERENCE_DEFAULTS } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean(),
    User.findById(userId).select({ affiliateEnabled: 1, affiliateAccessSetByAdmin: 1 }).lean(),
    TalentRelationship.exists({ creatorUserId: userId, status: "active" }),
  ])
  return res.json({
    configured: config.configured,
    publicKey: config.configured ? config.publicKey : null,
    subscribed: activeSubscriptions > 0,
    deviceCount: activeSubscriptions,
    affiliateAccessEnabled: isAffiliateAccessEnabled(user),
    talentUser: Boolean(talentUser),
    preferences: {
      inbox: talentUser ? false : Boolean(savedPreferences?.inbox),
      collabs: savedPreferences?.collabs ?? WEB_PUSH_PREFERENCE_DEFAULTS.collabs,
      usage: talentUser ? false : Boolean(savedPreferences?.usage),
      billing: talentUser ? false : Boolean(savedPreferences?.billing),
      affiliate: talentUser ? false : savedPreferences?.affiliate ?? WEB_PUSH_PREFERENCE_DEFAULTS.affiliate,
      productUpdates: Boolean(savedPreferences?.productUpdates),
      talentOfferCreated: savedPreferences?.talentOfferCreated ?? WEB_PUSH_PREFERENCE_DEFAULTS.talentOfferCreated,
      talentOfferManagerDecision: savedPreferences?.talentOfferManagerDecision ?? WEB_PUSH_PREFERENCE_DEFAULTS.talentOfferManagerDecision,
    } satisfies WebPushPreferences,
  })
}

export async function updateUserPushPreferences(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const talentUser = Boolean(await TalentRelationship.exists({ creatorUserId: userId, status: "active" }))
  const allKeys = Object.keys(WEB_PUSH_PREFERENCE_DEFAULTS) as Array<keyof typeof WEB_PUSH_PREFERENCE_DEFAULTS>
  const allowedKeys = talentUser
    ? allKeys.filter(key => ["collabs", "productUpdates", "talentOfferCreated", "talentOfferManagerDecision"].includes(key))
    : allKeys
  const updates: Partial<WebPushPreferences> = {}
  for (const key of allowedKeys) {
    if (key === "affiliate" && req.body?.[key] === undefined) continue
    if (typeof req.body?.[key] !== "boolean") return res.status(400).json({ error: `invalid_preference_${key}` })
    updates[key] = req.body[key]
  }
  const previous = await WebPushPreference.findOne({ userId }).lean()
  const changed = allowedKeys.flatMap(key => {
    const before = typeof previous?.[key] === "boolean" ? Boolean(previous[key]) : WEB_PUSH_PREFERENCE_DEFAULTS[key]
    const after = updates[key] ?? before
    return before !== after ? [{ category: key, from: before, to: after }] : []
  })
  const preferences = await WebPushPreference.findOneAndUpdate(
    { userId },
    { $set: updates, $setOnInsert: { userId } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean()
  if (changed.length) {
    await writeNotificationAudit({
      userId,
      eventType: "push_preferences_changed",
      actor: "user",
      source: "account",
      details: { changes: changed },
    })
  }
  return res.json({
    preferences: {
      inbox: talentUser ? false : Boolean(preferences?.inbox),
      collabs: preferences?.collabs ?? WEB_PUSH_PREFERENCE_DEFAULTS.collabs,
      usage: talentUser ? false : Boolean(preferences?.usage),
      billing: talentUser ? false : Boolean(preferences?.billing),
      affiliate: talentUser ? false : preferences?.affiliate ?? WEB_PUSH_PREFERENCE_DEFAULTS.affiliate,
      productUpdates: Boolean(preferences?.productUpdates),
      talentOfferCreated: preferences?.talentOfferCreated ?? WEB_PUSH_PREFERENCE_DEFAULTS.talentOfferCreated,
      talentOfferManagerDecision: preferences?.talentOfferManagerDecision ?? WEB_PUSH_PREFERENCE_DEFAULTS.talentOfferManagerDecision,
    } satisfies WebPushPreferences,
  })
}

/** PATCH /admin/users/:id/notification-preferences — support override for account-wide alert categories. */
export async function adminUpdateUserPushPreferences(req: Request, res: Response) {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "invalid_user_id" })
  const userId = String(new mongoose.Types.ObjectId(req.params.id))
  const userExists = await User.exists({ _id: userId })
  if (!userExists) return res.status(404).json({ error: "user_not_found" })

  const allowedKeys = Object.keys(WEB_PUSH_PREFERENCE_DEFAULTS) as Array<keyof typeof WEB_PUSH_PREFERENCE_DEFAULTS>
  const updates: Partial<WebPushPreferences> = {}
  for (const key of allowedKeys) {
    if (key === "affiliate" && req.body?.[key] === undefined) continue
    if (typeof req.body?.[key] !== "boolean") return res.status(400).json({ error: `invalid_preference_${key}` })
    updates[key] = req.body[key]
  }

  const previous = await WebPushPreference.findOne({ userId }).lean()
  const changed = allowedKeys.flatMap(key => {
    const before = typeof previous?.[key] === "boolean" ? Boolean(previous[key]) : WEB_PUSH_PREFERENCE_DEFAULTS[key]
    const after = updates[key] ?? before
    return before !== after ? [{ category: key, from: before, to: after }] : []
  })
  const preferences = await WebPushPreference.findOneAndUpdate(
    { userId },
    { $set: updates, $setOnInsert: { userId } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean()
  if (changed.length) {
    await writeNotificationAudit({
      userId,
      eventType: "push_preferences_changed",
      actor: "admin",
      actorUserId: String((req as any).user?._id || ""),
      source: "account",
      details: { changes: changed },
    })
  }
  return res.json({
    preferences: {
      inbox: Boolean(preferences?.inbox),
      collabs: preferences?.collabs ?? WEB_PUSH_PREFERENCE_DEFAULTS.collabs,
      usage: Boolean(preferences?.usage),
      billing: Boolean(preferences?.billing),
      affiliate: preferences?.affiliate ?? WEB_PUSH_PREFERENCE_DEFAULTS.affiliate,
      productUpdates: Boolean(preferences?.productUpdates),
      talentOfferCreated: preferences?.talentOfferCreated ?? WEB_PUSH_PREFERENCE_DEFAULTS.talentOfferCreated,
      talentOfferManagerDecision: preferences?.talentOfferManagerDecision ?? WEB_PUSH_PREFERENCE_DEFAULTS.talentOfferManagerDecision,
    } satisfies WebPushPreferences,
  })
}

export async function saveUserPushSubscription(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const endpoint = req.body?.endpoint
  const p256dh = String(req.body?.keys?.p256dh || "")
  const auth = String(req.body?.keys?.auth || "")
  if (!endpointAllowed(endpoint) || !p256dh || p256dh.length > 512 || !auth || auth.length > 256) {
    return res.status(400).json({ error: "invalid_push_subscription" })
  }
  if (!getWebPushConfig().configured) return res.status(503).json({ error: "web_push_not_configured" })

  // Preferences were editable before a device was subscribed. For an account's
  // first subscription, start with every category enabled as the UI now does.
  // Preserve existing choices once the account has ever had a registered device.
  const hadRegisteredDevice = await WebPushSubscription.exists({ userId })
  if (!hadRegisteredDevice) {
    await WebPushPreference.updateOne(
      { userId },
      { $set: WEB_PUSH_PREFERENCE_DEFAULTS, $setOnInsert: { userId } },
      { upsert: true, setDefaultsOnInsert: true },
    )
  }

  const previousSubscription = await WebPushSubscription.findOne({ endpoint }).lean()
  await WebPushSubscription.updateOne(
    { endpoint },
    { $set: { userId, endpoint, p256dh, auth, active: true, userAgent: String(req.headers["user-agent"] || "").slice(0, 500) } },
    { upsert: true },
  )
  if (!previousSubscription?.active || previousSubscription.userId !== userId) {
    const userAgent = String(req.headers["user-agent"] || "")
    const platform = /iphone|ipad|ipod/i.test(userAgent) ? "iOS"
      : /android/i.test(userAgent) ? "Android"
        : /mac|windows|linux/i.test(userAgent) ? "Desktop" : "Other"
    await writeNotificationAudit({ userId, eventType: "push_enabled", actor: "user", source: "account", platform })
  }
  return res.json({ ok: true })
}

export async function removeUserPushSubscription(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const endpoint = req.body?.endpoint
  if (!endpointAllowed(endpoint)) return res.status(400).json({ error: "invalid_push_subscription" })
  const disabled = await WebPushSubscription.findOneAndUpdate(
    { userId, endpoint, active: true },
    { $set: { active: false } },
    { new: true },
  ).lean()
  if (disabled) {
    const userAgent = String(disabled.userAgent || req.headers["user-agent"] || "")
    const platform = /iphone|ipad|ipod/i.test(userAgent) ? "iOS"
      : /android/i.test(userAgent) ? "Android"
        : /mac|windows|linux/i.test(userAgent) ? "Desktop" : "Other"
    await writeNotificationAudit({ userId, eventType: "push_disabled", actor: "user", source: "account", platform })
  }
  return res.json({ ok: true })
}

/** POST /user/push/receipt — service-worker acknowledgement after processing a push. */
export async function acknowledgeUserPush(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const notificationId = String(req.body?.notificationId || "")
  const action = String(req.body?.action || "received")
  if (!mongoose.Types.ObjectId.isValid(notificationId)) return res.status(400).json({ error: "invalid_notification_id" })
  if (action !== "received" && action !== "clicked") return res.status(400).json({ error: "invalid_receipt_action" })
  const field = action === "clicked" ? "clickedAt" : "receivedAt"
  const result = await AppNotificationAudit.updateOne(
    { _id: new mongoose.Types.ObjectId(notificationId), userId, eventType: "push_delivery" },
    { $set: { [field]: new Date() } },
  )
  return res.json({ ok: true, recorded: result.matchedCount > 0 })
}

export async function getAdminPushOverview(req: Request, res: Response) {
  const config = getWebPushConfig()
  const windowKey = String(req.query.window || "")
  const rangeStart = adminWindowStart(windowKey)
  const rangeFilter = rangeStart ? { createdAt: { $gte: rangeStart } } : {}
  const installRangeFilter = rangeStart ? { firstInstalledAt: { $gte: rangeStart } } : {}
  const [productUpdatePreferences, recent, installedUsers, pushEnabledUsers, registeredDevices, newInstalledUsers, deliveryTotals] = await Promise.all([
    WebPushPreference.find({ productUpdates: true }).distinct("userId"),
    WebPushNotification.find(rangeFilter).sort({ createdAt: -1 }).limit(25).lean(),
    PwaInstallation.distinct("userId"),
    WebPushSubscription.distinct("userId", { active: true }),
    WebPushSubscription.countDocuments({ active: true }),
    PwaInstallation.distinct("userId", installRangeFilter),
    WebPushNotification.aggregate([
      { $match: rangeFilter },
      { $group: {
          _id: null,
          broadcasts: { $sum: 1 },
          accepted: { $sum: { $ifNull: ["$accepted", 0] } },
          failed: { $sum: { $ifNull: ["$failed", 0] } },
        },
      },
    ]),
  ])
  const totals = deliveryTotals[0] || { broadcasts: 0, accepted: 0, failed: 0 }
  const activeSubscriptions = productUpdatePreferences.length
    ? await WebPushSubscription.countDocuments({ active: true, userId: { $in: productUpdatePreferences } })
    : 0
  return res.json({
    window: rangeStart ? windowKey : "all",
    configured: config.configured,
    activeSubscriptions,
    installedUsers: installedUsers.length,
    newlyInstalledUsers: newInstalledUsers.length,
    pushEnabledUsers: pushEnabledUsers.length,
    registeredDevices,
    metrics: {
      broadcasts: Number(totals.broadcasts) || 0,
      accepted: Number(totals.accepted) || 0,
      failed: Number(totals.failed) || 0,
    },
    recent: recent.map(item => ({
      id: String(item._id), title: item.title, body: item.body, url: item.url,
      status: item.status, subscriptions: item.subscriptions, accepted: item.accepted,
      failed: item.failed, sentAt: item.sentAt, createdAt: item.createdAt,
    })),
  })
}

export async function sendAdminPush(req: Request, res: Response) {
  const config = getWebPushConfig()
  if (!config.configured) return res.status(503).json({ error: "web_push_not_configured" })

  const title = String(req.body?.title || "").trim()
  const body = String(req.body?.body || "").trim()
  const url = String(req.body?.url || "/").trim() || "/"
  const audience = parseScheduledPushAudience(req.body?.audience ?? {})
  if (!title || title.length > 70) return res.status(400).json({ error: "title_must_be_1_to_70_characters" })
  if (!body || body.length > 180) return res.status(400).json({ error: "body_must_be_1_to_180_characters" })
  if (!audience) return res.status(400).json({ error: "invalid_push_audience" })
  let internalUrl: string
  try {
    const parsed = new URL(url, "https://wecollably.invalid")
    if (!url.startsWith("/") || url.startsWith("//") || parsed.origin !== "https://wecollably.invalid" || url.length > 500) {
      return res.status(400).json({ error: "url_must_be_an_internal_path" })
    }
    internalUrl = `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return res.status(400).json({ error: "url_must_be_an_internal_path" })
  }

  const { subscriptions } = await resolveScheduledPushAudience(audience)
  if (!subscriptions.length) return res.status(409).json({ error: "no_active_push_subscriptions" })

  const notification = await WebPushNotification.create({
    title, body, url: internalUrl, status: "sending", target: audience.accountTypes.length || audience.plans.length || audience.emails.length ? "filtered" : "all_subscribed", audience,
    subscriptions: subscriptions.length, createdBy: String((req as any).user?._id || ""),
  })
  try {
    const delivery = await deliverPushToSubscriptions(
      subscriptions,
      { title, body, url: internalUrl },
      { eventKey: `admin-broadcast:${String(notification._id)}`, source: "admin_broadcast", category: "productUpdates" },
    )
    const status = delivery.accepted === 0 ? "failed" : delivery.failed === 0 ? "sent" : "partial"
    await WebPushNotification.updateOne({ _id: notification._id }, { $set: { status, accepted: delivery.accepted, failed: delivery.failed, sentAt: new Date() } })
    return res.json({ id: String(notification._id), status, subscriptions: delivery.subscriptions, accepted: delivery.accepted, failed: delivery.failed, expired: Math.max(0, subscriptions.length - delivery.subscriptions) })
  } catch (error) {
    await WebPushNotification.updateOne({ _id: notification._id }, { $set: { status: "failed", accepted: 0, failed: subscriptions.length, sentAt: new Date() } })
    console.error("[admin/push] dispatch failed:", error)
    return res.status(500).json({ error: "push_dispatch_failed" })
  }
}
