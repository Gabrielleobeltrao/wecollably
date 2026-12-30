import webpush from "web-push"
import { PLAN_LIMITS, User } from "../models/user.js"
import { TalentRelationship } from "../models/talentRelationship.js"
import { getQuotaPeriodKey } from "../lib/quotaPeriod.js"
import { getBillableEmailUsage, hasActiveTalentUserEmailAccess } from "./emailQuotaUsage.js"
import { AppNotificationAudit, WEB_PUSH_PREFERENCE_DEFAULTS, WebPushAlert, WebPushPreference, WebPushSubscription } from "../models/webPush.js"
import { SystemPopupConfig } from "../models/systemPopup.js"
import { getPublicApiBaseUrl } from "./publicApiUrl.js"

export type WebPushCategory = keyof typeof WEB_PUSH_PREFERENCE_DEFAULTS
export type WebPushPreferences = Record<keyof typeof WEB_PUSH_PREFERENCE_DEFAULTS, boolean>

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

export type PushDeliverySource = "automatic" | "admin_broadcast" | "scheduled"
export type PushDeliverySummary = { subscriptions: number; accepted: number; failed: number }

/**
 * Delivers one logical push to a set of subscriptions and records one audit row
 * per account. Per-account payload IDs let the service worker acknowledge the
 * notification without exposing another user's delivery record.
 */
export async function deliverPushToSubscriptions(
  subscriptions: Array<{ _id: any; userId: string; endpoint: string; p256dh: string; auth: string; userAgent?: string }>,
  notification: { title: string; body: string; url: string },
  options: { eventKey: string; source: PushDeliverySource; category: WebPushCategory },
): Promise<PushDeliverySummary> {
  if (!subscriptions.length) return { subscriptions: 0, accepted: 0, failed: 0 }
  const grouped = new Map<string, typeof subscriptions>()
  for (const subscription of subscriptions) {
    const userId = String(subscription.userId || "")
    if (!userId) continue
    const group = grouped.get(userId) || []
    group.push(subscription)
    grouped.set(userId, group)
  }
  const recipients = [...grouped.entries()].map(([userId, devices]) => ({ userId, devices }))
  if (!recipients.length) return { subscriptions: 0, accepted: 0, failed: 0 }

  const operations = recipients.map(({ userId, devices }) => ({
    updateOne: {
      filter: { userId, eventKey: options.eventKey },
      update: { $setOnInsert: {
        userId,
        eventKey: options.eventKey,
        eventType: "push_delivery" as const,
        actor: "system" as const,
        source: options.source,
        category: options.category,
        title: notification.title,
        body: notification.body,
        url: notification.url,
        deliveryStatus: "sending" as const,
        targetedDevices: devices.length,
      } },
      upsert: true,
    },
  }))

  // The unique (userId, eventKey) index makes retries idempotent. Only accounts
  // whose audit row was just created are sent this notification.
  const writeResult = await AppNotificationAudit.bulkWrite(operations, { ordered: false })
  const insertedIndexes = new Set(Object.keys(writeResult.upsertedIds || {}).map(Number))
  const newUserIds = new Set([...insertedIndexes].map(index => recipients[index]?.userId).filter(Boolean))
  const newRecipients = recipients.filter(recipient => newUserIds.has(recipient.userId))
  const auditRows = newRecipients.length
    ? await AppNotificationAudit.find({ eventKey: options.eventKey, userId: { $in: newRecipients.map(item => item.userId) } }).lean()
    : []
  const auditByUser = new Map(auditRows.map(item => [String(item.userId), item] as const))
  const countsByUser = new Map(newRecipients.map(({ userId, devices }) => [userId, { targeted: devices.length, accepted: 0, failed: 0 }]))
  const sendTargets = newRecipients.flatMap(({ userId, devices }) => devices.map(device => ({ userId, device })))
  const batchSize = 25

  for (let start = 0; start < sendTargets.length; start += batchSize) {
    const batch = sendTargets.slice(start, start + batchSize)
    await Promise.all(batch.map(async ({ userId, device }) => {
      const audit = auditByUser.get(userId)
      try {
        await sendWebPush(device, JSON.stringify({
          ...notification,
          notificationId: audit ? String(audit._id) : undefined,
          receiptUrl: `${getPublicApiBaseUrl()}/user/push/receipt`,
        }))
        await WebPushSubscription.updateOne({ _id: device._id }, { $set: { lastUsedAt: new Date() } })
        const counts = countsByUser.get(userId)
        if (counts) counts.accepted += 1
      } catch (error: any) {
        const statusCode = Number(error?.statusCode || 0)
        if (statusCode === 404 || statusCode === 410) {
          const expired = await WebPushSubscription.updateOne({ _id: device._id, active: true }, { $set: { active: false } }).catch(() => null)
          if (expired?.modifiedCount) {
            const userAgent = String(device.userAgent || "")
            const platform = /iphone|ipad|ipod/i.test(userAgent) ? "iOS"
              : /android/i.test(userAgent) ? "Android"
                : /mac|windows|linux/i.test(userAgent) ? "Desktop" : "Other"
            await AppNotificationAudit.create({ userId, eventType: "push_endpoint_expired", actor: "system", source: "account", platform }).catch(() => undefined)
          }
        } else {
          console.warn("[webPush] transactional notification failed", statusCode || "network_error")
        }
        const counts = countsByUser.get(userId)
        if (counts) counts.failed += 1
      }
    }))
  }

  const sentAt = new Date()
  await Promise.all(newRecipients.map(async ({ userId }) => {
    const counts = countsByUser.get(userId)
    const audit = auditByUser.get(userId)
    if (!counts || !audit) return
    const deliveryStatus = counts.accepted === 0 ? "failed" : counts.failed === 0 ? "accepted" : "partial"
    await AppNotificationAudit.updateOne(
      { _id: audit._id, userId },
      { $set: { deliveryStatus, targetedDevices: counts.targeted, acceptedDevices: counts.accepted, failedDevices: counts.failed, sentAt } },
    )
  }))

  const totals = [...countsByUser.values()].reduce((sum, item) => ({
    subscriptions: sum.subscriptions + item.targeted,
    accepted: sum.accepted + item.accepted,
    failed: sum.failed + item.failed,
  }), { subscriptions: 0, accepted: 0, failed: 0 })
  return totals
}

/** Sends account events only to devices that explicitly subscribed. */
export async function sendPushToUsers(
  userIds: string[],
  notification: { title: string; body: string; url: string; notificationId?: string },
  category: WebPushCategory,
  options: { eventKey: string; source: PushDeliverySource },
) {
  if (!getWebPushConfig().configured || userIds.length === 0) return { subscriptions: 0, accepted: 0, failed: 0 }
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
  if (!allowedSubscriptions.length) return { subscriptions: 0, accepted: 0, failed: 0 }
  return deliverPushToSubscriptions(allowedSubscriptions, notification, { ...options, category })
}

/** Sends one account alert at most once, even if the source event is retried. */
export async function sendPushOnce(
  userId: string,
  eventKey: string,
  category: WebPushCategory,
  notification: { title: string; body: string; url: string; notificationId?: string },
  preferenceKey: keyof typeof WEB_PUSH_PREFERENCE_DEFAULTS = category,
) {
  if (!getWebPushConfig().configured) return
  // Talent Users do not have a creator inbox. Talent-managed brand replies
  // are routed to the manager, so don't send unrelated inbox pushes to them.
  if (category === "inbox" && await TalentRelationship.exists({ creatorUserId: userId, status: "active" })) return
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
  const savedPreference = preference?.[preferenceKey]
  const enabled = typeof savedPreference === "boolean" ? savedPreference : DEFAULT_WEB_PUSH_PREFERENCES[preferenceKey]
  if (!enabled) return
  try {
    await WebPushAlert.create({ userId, eventKey, category })
  } catch (error: any) {
    if (error?.code === 11000) return
    console.warn("[webPush] could not record alert", error?.message || error)
    return
  }
  await sendPushToUsers([userId], notification, category, { eventKey, source: "automatic" })
}

/** Reads persisted usage after successful sends/AI calls and warns once per period. */
export async function notifyUsageThresholdAlerts(userId: string) {
  try {
    const user = await User.findById(userId)
      .select({ plan: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1, emailUsage: 1, aiCreditsUsage: 1, aiCreditsPolicy: 1 })
      .lean() as any
    if (!user) return
    if (await hasActiveTalentUserEmailAccess(userId)) return
    const plan = String(user.plan || "free") as keyof typeof PLAN_LIMITS
    const limits = PLAN_LIMITS[plan] || PLAN_LIMITS.free
    const periodKey = getQuotaPeriodKey(user)
    const emailUsed = await getBillableEmailUsage(user._id, user)
    const policyActive = !user.aiCreditsPolicy?.expiresAt || new Date(user.aiCreditsPolicy.expiresAt).getTime() > Date.now()
    const configuredAiLimit = policyActive && user.aiCreditsPolicy?.monthlyLimit != null
      ? Math.max(0, Number(user.aiCreditsPolicy.monthlyLimit) || 0)
      : limits.aiCredits
    const bonusActive = user.aiCreditsUsage?.schemeVersion === 2 && user.aiCreditsUsage?.monthKey === periodKey
      && (!user.aiCreditsUsage?.bonusExpiresAt || new Date(user.aiCreditsUsage.bonusExpiresAt).getTime() > Date.now())
    const aiLimit = (typeof configuredAiLimit === "number" ? configuredAiLimit : 0)
      + (bonusActive ? Math.max(0, Number(user.aiCreditsUsage?.bonusCredits) || 0) : 0)
    const aiUsed = user.aiCreditsUsage?.schemeVersion === 2 && periodKey === user.aiCreditsUsage?.monthKey
      ? Math.max(0, Number(user.aiCreditsUsage?.used) || 0) : 0
    const metrics = [
      { key: `email:${periodKey}`, label: "monthly email allowance", used: emailUsed, limit: limits.emailsPerMonth },
      { key: `ai:${periodKey}`, label: "AI credit allowance", used: aiUsed, limit: aiLimit },
    ]
    for (const metric of metrics) {
      if (metric.limit == null || metric.limit <= 0) continue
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
