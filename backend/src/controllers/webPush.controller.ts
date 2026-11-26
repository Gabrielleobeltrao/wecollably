import { Request, Response } from "express"
import mongoose from "mongoose"
import { User } from "../models/user.js"
import { PwaInstallation, WEB_PUSH_PREFERENCE_DEFAULTS, WebPushNotification, WebPushPreference, WebPushSubscription } from "../models/webPush.js"
import { getWebPushConfig, sendWebPush } from "../services/webPush.js"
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
  await PwaInstallation.updateOne(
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
  return res.json({ ok: true })
}

export async function getUserPushSettings(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const config = getWebPushConfig()
  const [activeSubscriptions, savedPreferences, user] = await Promise.all([
    WebPushSubscription.countDocuments({ userId, active: true }),
    WebPushPreference.findOneAndUpdate(
      { userId },
      { $setOnInsert: { userId, ...WEB_PUSH_PREFERENCE_DEFAULTS } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean(),
    User.findById(userId).select({ affiliateEnabled: 1, affiliateAccessSetByAdmin: 1 }).lean(),
  ])
  return res.json({
    configured: config.configured,
    publicKey: config.configured ? config.publicKey : null,
    subscribed: activeSubscriptions > 0,
    deviceCount: activeSubscriptions,
    affiliateAccessEnabled: isAffiliateAccessEnabled(user),
    preferences: {
      inbox: Boolean(savedPreferences?.inbox),
      usage: Boolean(savedPreferences?.usage),
      billing: Boolean(savedPreferences?.billing),
      affiliate: savedPreferences?.affiliate ?? WEB_PUSH_PREFERENCE_DEFAULTS.affiliate,
      productUpdates: Boolean(savedPreferences?.productUpdates),
    } satisfies WebPushPreferences,
  })
}

export async function updateUserPushPreferences(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const allowedKeys = Object.keys(WEB_PUSH_PREFERENCE_DEFAULTS) as Array<keyof typeof WEB_PUSH_PREFERENCE_DEFAULTS>
  const updates: Partial<WebPushPreferences> = {}
  for (const key of allowedKeys) {
    if (key === "affiliate" && req.body?.[key] === undefined) continue
    if (typeof req.body?.[key] !== "boolean") return res.status(400).json({ error: `invalid_preference_${key}` })
    updates[key] = req.body[key]
  }
  const preferences = await WebPushPreference.findOneAndUpdate(
    { userId },
    { $set: updates, $setOnInsert: { userId } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean()
  return res.json({
    preferences: {
      inbox: Boolean(preferences?.inbox),
      usage: Boolean(preferences?.usage),
      billing: Boolean(preferences?.billing),
      affiliate: preferences?.affiliate ?? WEB_PUSH_PREFERENCE_DEFAULTS.affiliate,
      productUpdates: Boolean(preferences?.productUpdates),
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

  const preferences = await WebPushPreference.findOneAndUpdate(
    { userId },
    { $set: updates, $setOnInsert: { userId } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean()
  return res.json({
    preferences: {
      inbox: Boolean(preferences?.inbox),
      usage: Boolean(preferences?.usage),
      billing: Boolean(preferences?.billing),
      affiliate: preferences?.affiliate ?? WEB_PUSH_PREFERENCE_DEFAULTS.affiliate,
      productUpdates: Boolean(preferences?.productUpdates),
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

  await WebPushSubscription.updateOne(
    { endpoint },
    { $set: { userId, endpoint, p256dh, auth, active: true, userAgent: String(req.headers["user-agent"] || "").slice(0, 500) } },
    { upsert: true },
  )
  return res.json({ ok: true })
}

export async function removeUserPushSubscription(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const endpoint = req.body?.endpoint
  if (!endpointAllowed(endpoint)) return res.status(400).json({ error: "invalid_push_subscription" })
  await WebPushSubscription.updateOne({ userId, endpoint }, { $set: { active: false } })
  return res.json({ ok: true })
}

export async function getAdminPushOverview(req: Request, res: Response) {
  const config = getWebPushConfig()
  const windowKey = String(req.query.window || "")
  const windowDays = windowKey === "24h" ? 1 : windowKey === "7d" ? 7 : windowKey === "30d" ? 30 : 0
  const rangeStart = windowDays === 1
    ? new Date(Date.now() - 24 * 60 * 60 * 1000)
    : windowDays ? new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000) : null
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
    window: windowDays ? windowKey : "all",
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
  if (!title || title.length > 70) return res.status(400).json({ error: "title_must_be_1_to_70_characters" })
  if (!body || body.length > 180) return res.status(400).json({ error: "body_must_be_1_to_180_characters" })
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

  const productUpdatePreferences = await WebPushPreference.find({ productUpdates: true }).distinct("userId")
  const subscriptions = productUpdatePreferences.length
    ? await WebPushSubscription.find({ active: true, userId: { $in: productUpdatePreferences } }).lean()
    : []
  if (!subscriptions.length) return res.status(409).json({ error: "no_active_push_subscriptions" })

  const notification = await WebPushNotification.create({
    title, body, url: internalUrl, status: "sending", target: "all_subscribed",
    subscriptions: subscriptions.length, createdBy: String((req as any).user?._id || ""),
  })
  const payload = JSON.stringify({ title, body, url: internalUrl, notificationId: String(notification._id) })
  let accepted = 0
  let failed = 0
  let expired = 0

  try {
    // Limit concurrency so a large subscriber list does not overwhelm the push providers.
    const batchSize = 25
    for (let start = 0; start < subscriptions.length; start += batchSize) {
      const batch = subscriptions.slice(start, start + batchSize)
      const results = await Promise.all(batch.map(async subscription => {
        try {
          await sendWebPush(subscription, payload)
          await WebPushSubscription.updateOne({ _id: subscription._id }, { $set: { lastUsedAt: new Date() } })
          return "accepted" as const
        } catch (error: any) {
          const statusCode = Number(error?.statusCode || 0)
          if (statusCode === 404 || statusCode === 410) {
            expired += 1
            await WebPushSubscription.updateOne({ _id: subscription._id }, { $set: { active: false } })
          }
          return "failed" as const
        }
      }))
      accepted += results.filter(result => result === "accepted").length
      failed += results.filter(result => result === "failed").length
    }

    const status = accepted === 0 ? "failed" : failed === 0 ? "sent" : "partial"
    await WebPushNotification.updateOne({ _id: notification._id }, { $set: { status, accepted, failed, sentAt: new Date() } })
    return res.json({ id: String(notification._id), status, subscriptions: subscriptions.length, accepted, failed, expired })
  } catch (error) {
    await WebPushNotification.updateOne({ _id: notification._id }, { $set: { status: "failed", accepted, failed: subscriptions.length - accepted, sentAt: new Date() } })
    console.error("[admin/push] dispatch failed:", error)
    return res.status(500).json({ error: "push_dispatch_failed" })
  }
}
