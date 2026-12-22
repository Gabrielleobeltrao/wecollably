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
  collabs: true,
  usage: true,
  billing: true,
  affiliate: true,
  productUpdates: true,
  talentOfferCreated: true,
  talentOfferManagerDecision: true,
} as const

const WebPushPreferenceSchema = new Schema(
  {
    userId: { type: String, required: true, unique: true },
    inbox: { type: Boolean, default: WEB_PUSH_PREFERENCE_DEFAULTS.inbox },
    collabs: { type: Boolean, default: WEB_PUSH_PREFERENCE_DEFAULTS.collabs },
    usage: { type: Boolean, default: WEB_PUSH_PREFERENCE_DEFAULTS.usage },
    billing: { type: Boolean, default: WEB_PUSH_PREFERENCE_DEFAULTS.billing },
    affiliate: { type: Boolean, default: WEB_PUSH_PREFERENCE_DEFAULTS.affiliate },
    productUpdates: { type: Boolean, default: WEB_PUSH_PREFERENCE_DEFAULTS.productUpdates },
    talentOfferCreated: { type: Boolean, default: WEB_PUSH_PREFERENCE_DEFAULTS.talentOfferCreated },
    talentOfferManagerDecision: { type: Boolean, default: WEB_PUSH_PREFERENCE_DEFAULTS.talentOfferManagerDecision },
  },
  { timestamps: true, collection: "webPushPreferences" },
)

export const WebPushPreference = model("WebPushPreference", WebPushPreferenceSchema)

const WebPushAlertSchema = new Schema(
  {
    userId: { type: String, required: true },
    eventKey: { type: String, required: true },
    category: { type: String, enum: ["inbox", "collabs", "usage", "billing", "affiliate", "productUpdates", "talentOfferCreated", "talentOfferManagerDecision"], required: true },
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
    target: { type: String, enum: ["all_subscribed", "filtered"], default: "all_subscribed" },
    audience: { type: Schema.Types.Mixed, default: () => ({}) },
    subscriptions: { type: Number, default: 0 },
    accepted: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
    createdBy: { type: String, required: true, index: true },
    sentAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "webPushNotifications" },
)

export const WebPushNotification = model("WebPushNotification", WebPushNotificationSchema)

const AppNotificationAuditSchema = new Schema(
  {
    userId: { type: String, required: true },
    eventType: {
      type: String,
      enum: ["push_delivery", "pwa_install", "push_enabled", "push_disabled", "push_preferences_changed", "push_endpoint_expired", "in_app_popup"],
      required: true,
    },
    actor: { type: String, enum: ["user", "admin", "system"], default: "system" },
    actorUserId: { type: String, default: "" },
    eventKey: { type: String, default: undefined },
    source: { type: String, enum: ["automatic", "admin_broadcast", "scheduled", "account", "popup", ""], default: "" },
    category: { type: String, enum: ["inbox", "collabs", "usage", "billing", "affiliate", "productUpdates", "talentOfferCreated", "talentOfferManagerDecision", ""], default: "" },
    title: { type: String, default: "", maxlength: 70 },
    body: { type: String, default: "", maxlength: 180 },
    url: { type: String, default: "", maxlength: 500 },
    deliveryStatus: { type: String, enum: ["sending", "accepted", "partial", "failed", ""], default: "" },
    targetedDevices: { type: Number, default: 0 },
    acceptedDevices: { type: Number, default: 0 },
    failedDevices: { type: Number, default: 0 },
    sentAt: { type: Date, default: null },
    receivedAt: { type: Date, default: null },
    clickedAt: { type: Date, default: null },
    platform: { type: String, default: "" },
    popupKey: { type: String, default: "" },
    popupAction: { type: String, default: "" },
    details: { type: Schema.Types.Mixed, default: undefined },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "appNotificationAudit" },
)
AppNotificationAuditSchema.index({ userId: 1, createdAt: -1 })
AppNotificationAuditSchema.index({ eventType: 1, createdAt: -1 })
AppNotificationAuditSchema.index(
  { userId: 1, eventKey: 1 },
  { unique: true, partialFilterExpression: { eventKey: { $type: "string" } } },
)

/** Audit trail for push attempts/receipts, PWA signals, preference changes and app pop-ups. */
export const AppNotificationAudit = model("AppNotificationAudit", AppNotificationAuditSchema)
