import webpush from "web-push"
import { PLAN_LIMITS, User } from "../models/user.js"
import { getQuotaPeriodKey } from "../lib/quotaPeriod.js"
import { getBillableEmailUsage } from "./emailQuotaUsage.js"
import { WEB_PUSH_PREFERENCE_DEFAULTS, WebPushAlert, WebPushPreference, WebPushSubscription } from "../models/webPush.js"
import { SystemPopupConfig } from "../models/systemPopup.js"

export type WebPushCategory = keyof typeof WEB_PUSH_PREFERENCE_DEFAULTS
export type WebPushPreferences = Record<WebPushCategory, boolean>

export const DEFAULT_WEB_PUSH_PREFERENCES: WebPushPreferences = { ...WEB_PUSH_PREFERENCE_DEFAULTS }

export function getWebPushConfig() {
  const publicKey = String(process.env.WEB_PUSH_PUBLIC_KEY || "").trim()
  const privateKey = String(process.env.WEB_PUSH_PRIVATE_KEY || "").trim()
  const subject = String(process.env.WEB_PUSH_SUBJECT || "").trim()
  return { publicKey, privateKey, subject, configured: Boolean(publicKey && privateKey && subject) }
}

export function assertWebPushConfigured() {
  const config = getWebPushConfig()
  if (!config.configured) throw new Error("Web push is not configured")
  webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey)
}

export function sendWebPush(
  subscription: { endpoint: string; p256dh: string; auth: string },
  payload: string,
) {
  assertWebPushConfigured()
  return webpush.sendNotification({
    endpoint: subscription.endpoint,
    keys: { p256dh: subscription.p256dh, auth: subscription.auth },
  }, payload, { TTL: 60 * 60 * 24 })
}

/** Sends account events only to devices that explicitly subscribed. */
export async function sendPushToUsers(
  userIds: string[],
  notification: { title: string; body: string; url: string; notificationId?: string },
  category: WebPushCategory = "inbox",
) {
  if (!getWebPushConfig().configured || userIds.length === 0) return
  const uniqueUserIds = [...new Set(userIds)]
  const [subscriptions, preferences] = await Promise.all([
    WebPushSubscription.find({ userId: { $in: uniqueUserIds }, active: true }).lean(),
    WebPushPreference.find({ userId: { $in: uniqueUserIds } }).lean(),
  ])
  const enabledByUserId = new Map<string, boolean | undefined>(preferences.map(item => [
    item.userId,
    typeof item[category] === "boolean" ? Boolean(item[category]) : undefined,
  ]))
  const allowedSubscriptions = subscriptions.filter(subscription =>
    enabledByUserId.get(subscription.userId) ?? DEFAULT_WEB_PUSH_PREFERENCES[category],
  )
  if (!allowedSubscriptions.length) return
  const payload = JSON.stringify(notification)
  await Promise.all(allowedSubscriptions.map(async subscription => {
    try {
      await sendWebPush(subscription, payload)
      await WebPushSubscription.updateOne({ _id: subscription._id }, { $set: { lastUsedAt: new Date() } })
    } catch (error: any) {
      const statusCode = Number(error?.statusCode || 0)
      if (statusCode === 404 || statusCode === 410) {
        await WebPushSubscription.updateOne({ _id: subscription._id }, { $set: { active: false } }).catch(() => undefined)
      } else {
        console.warn("[webPush] transactional notification failed", statusCode || "network_error")
      }
    }
  }))
}

/** Sends one account alert at most once, even if the source event is retried. */
export async function sendPushOnce(
  userId: string,
  eventKey: string,
  category: WebPushCategory,
  notification: { title: string; body: string; url: string; notificationId?: string },
) {
  if (!getWebPushConfig().configured) return
  const usageMatch = eventKey.match(/^usage:(email|ai):.*:(70|90|100)$/)
  const notificationControlKey = usageMatch
    ? `${usageMatch[1]}_usage_${usageMatch[2]}`
    : eventKey.startsWith("billing:ending-soon:") ? "plan_ending_soon"
      : eventKey.startsWith("inbox:brand-reply:") ? "brand_reply_received"
        : eventKey.startsWith("affiliate:code-used:") ? "affiliate_code_used" : null
  if (notificationControlKey) {
    const control = await SystemPopupConfig.findOne({ popupKey: notificationControlKey }).select({ enabled: 1 }).lean()
    if (control?.enabled === false) return
  }
  const [preference, hasActiveDevice] = await Promise.all([
    WebPushPreference.findOne({ userId }).lean(),
    WebPushSubscription.exists({ userId, active: true }),
  ])
  if (!hasActiveDevice) return
  const savedPreference = preference?.[category]
  const enabled = typeof savedPreference === "boolean" ? savedPreference : DEFAULT_WEB_PUSH_PREFERENCES[category]
  if (!enabled) return
  try {
    await WebPushAlert.create({ userId, eventKey, category })
  } catch (error: any) {
    if (error?.code === 11000) return
    console.warn("[webPush] could not record alert", error?.message || error)
    return
  }
  await sendPushToUsers([userId], notification, category)
}

/** Reads persisted usage after successful sends/AI calls and warns once per period. */
export async function notifyUsageThresholdAlerts(userId: string) {
  try {
    const user = await User.findById(userId)
      .select({ plan: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1, emailUsage: 1, aiCreditsUsage: 1 })
      .lean() as any
    if (!user) return
    const plan = String(user.plan || "free") as keyof typeof PLAN_LIMITS
    const limits = PLAN_LIMITS[plan] || PLAN_LIMITS.free
    const periodKey = getQuotaPeriodKey(user)
    const emailUsed = await getBillableEmailUsage(user._id, user)
    const metrics = [
      { key: `email:${periodKey}`, label: "monthly email allowance", used: emailUsed, limit: limits.emailsPerMonth },
      { key: `ai:${periodKey}`, label: "AI credit allowance", used: periodKey === user.aiCreditsUsage?.monthKey ? Number(user.aiCreditsUsage?.used || 0) : 0, limit: limits.aiCredits },
    ]
    for (const metric of metrics) {
      if (!metric.limit || metric.limit <= 0) continue
      const percent = metric.used / metric.limit * 100
      const threshold = percent >= 100 ? 100 : percent >= 90 ? 90 : percent >= 70 ? 70 : 0
      if (!threshold) continue
      const atLimit = threshold === 100
      const eventKey = `usage:${metric.key}:${threshold}`
      await sendPushOnce(userId, eventKey, "usage", {
        title: atLimit ? "Plan limit reached" : `You've used ${threshold}% of your plan`,
        body: atLimit
          ? `You've reached your ${metric.label}. Check your plan and next reset date.`
          : `You have used ${metric.used} of ${metric.limit} ${metric.label}.`,
        url: "/profile-influencer?section=settings",
      })
    }
  } catch (error: any) {
    console.warn("[webPush] usage alert check failed", error?.message || error)
  }
}
