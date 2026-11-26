import { Schema, model } from "mongoose"

const WebPushSubscriptionSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    endpoint: { type: String, required: true, unique: true },
    p256dh: { type: String, required: true },
    auth: { type: String, required: true },
    userAgent: { type: String, default: "" },
    active: { type: Boolean, default: true, index: true },
    lastUsedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "webPushSubscriptions" },
)

WebPushSubscriptionSchema.index({ userId: 1, active: 1 })

export const WebPushSubscription = model("WebPushSubscription", WebPushSubscriptionSchema)

const PwaInstallationSchema = new Schema(
  {
    userId: { type: String, required: true },
    installationId: { type: String, required: true },
    source: { type: String, enum: ["appinstalled", "standalone_launch"], required: true },
    platform: { type: String, enum: ["ios", "android", "desktop", "other"], default: "other" },
    firstInstalledAt: { type: Date, default: Date.now },
    lastSeenAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true, collection: "pwaInstallations" },
)
PwaInstallationSchema.index({ userId: 1, installationId: 1 }, { unique: true })
PwaInstallationSchema.index({ userId: 1, lastSeenAt: -1 })

/** Best-effort install signal; an actual active push subscription is tracked separately. */
export const PwaInstallation = model("PwaInstallation", PwaInstallationSchema)

export const WEB_PUSH_PREFERENCE_DEFAULTS = {
  inbox: true,
  usage: true,
  billing: true,
  affiliate: true,
  productUpdates: true,
} as const

const WebPushPreferenceSchema = new Schema(
  {
    userId: { type: String, required: true, unique: true },
    inbox: { type: Boolean, default: WEB_PUSH_PREFERENCE_DEFAULTS.inbox },
    usage: { type: Boolean, default: WEB_PUSH_PREFERENCE_DEFAULTS.usage },
    billing: { type: Boolean, default: WEB_PUSH_PREFERENCE_DEFAULTS.billing },
    affiliate: { type: Boolean, default: WEB_PUSH_PREFERENCE_DEFAULTS.affiliate },
    productUpdates: { type: Boolean, default: WEB_PUSH_PREFERENCE_DEFAULTS.productUpdates },
  },
  { timestamps: true, collection: "webPushPreferences" },
)

export const WebPushPreference = model("WebPushPreference", WebPushPreferenceSchema)

const WebPushAlertSchema = new Schema(
  {
    userId: { type: String, required: true },
    eventKey: { type: String, required: true },
    category: { type: String, enum: ["inbox", "usage", "billing", "affiliate", "productUpdates"], required: true },
  },
  { timestamps: true, collection: "webPushAlerts" },
)
WebPushAlertSchema.index({ userId: 1, eventKey: 1 }, { unique: true })

/** Idempotency ledger for automatic account alerts (quota thresholds, billing). */
export const WebPushAlert = model("WebPushAlert", WebPushAlertSchema)

const WebPushNotificationSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true, trim: true },
    url: { type: String, default: "/" },
    status: { type: String, enum: ["sending", "sent", "partial", "failed"], default: "sending", index: true },
    target: { type: String, enum: ["all_subscribed"], default: "all_subscribed" },
    subscriptions: { type: Number, default: 0 },
    accepted: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
    createdBy: { type: String, required: true, index: true },
    sentAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "webPushNotifications" },
)

export const WebPushNotification = model("WebPushNotification", WebPushNotificationSchema)
