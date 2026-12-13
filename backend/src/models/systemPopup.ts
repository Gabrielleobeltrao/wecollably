import { Schema, model } from "mongoose"

export const SYSTEM_POPUP_CATALOG = [
  {
    key: "push_activation_nudge",
    name: "App install & notification opt-in",
    description: "Floating, non-modal reminder on the creator Home page for accounts without an active push subscription. On the first installed-app launch after login it appears immediately; on iOS before installation it guides app setup. Otherwise its button requests notification permission and registers the device directly. This pop-up is listed here for pause controls and appearance/action metrics.",
    enabledByDefault: true,
  },
] as const

/** Built-in automated app alerts, each with its own pause switch and metrics. */
export const SYSTEM_PUSH_ALERT_CATALOG = [
  {
    key: "brand_reply_received", name: "Brand inbox · new email",
    description: "Triggered when an inbound email from a brand is saved to a creator's inbox. Requires an active device and the creator's Brand inbox messages preference.",
    previewTitle: "{Brand} - {First name, if available}",
    previewBody: "New message waiting in your inbox. Tap to view it in WeCollably.", enabledByDefault: true,
  },
  {
    key: "email_usage_70", name: "Email allowance · 70%",
    description: "Sent when a creator reaches 70% of their monthly email allowance.",
    previewTitle: "You've used 70% of your plan",
    previewBody: "You have used {used} of {limit} monthly email allowance.", enabledByDefault: true,
  },
  {
    key: "email_usage_90", name: "Email allowance · 90%",
    description: "Sent when a creator reaches 90% of their monthly email allowance.",
    previewTitle: "You've used 90% of your plan",
    previewBody: "You have used {used} of {limit} monthly email allowance.", enabledByDefault: true,
  },
  {
    key: "email_usage_100", name: "Email allowance · reached",
    description: "Sent when a creator reaches their monthly email limit.",
    previewTitle: "Plan limit reached",
    previewBody: "You've reached your monthly email allowance. Check your plan and next reset date.", enabledByDefault: true,
  },
  {
    key: "ai_credits_70", name: "Plus AI credits · 70%",
    description: "Sent when a Plus creator uses 70% of the monthly AI credit allowance.",
    previewTitle: "You've used 70% of your plan",
    previewBody: "You have used {used} of {limit} AI credit allowance.", enabledByDefault: true,
  },
  {
    key: "ai_credits_90", name: "Plus AI credits · 90%",
    description: "Sent when a Plus creator uses 90% of the monthly AI credit allowance.",
    previewTitle: "You've used 90% of your plan",
    previewBody: "You have used {used} of {limit} AI credit allowance.", enabledByDefault: true,
  },
  {
    key: "ai_credits_100", name: "Plus AI credits · reached",
    description: "Sent when a Plus creator uses the monthly AI credit allowance.",
    previewTitle: "Plan limit reached",
    previewBody: "You've reached your AI credit allowance. Check your plan and next reset date.", enabledByDefault: true,
  },
  {
    key: "plan_ending_soon", name: "Plan ending · 7 days",
    description: "Sent seven days before a paid subscription or gifted plan is due to end.",
    previewTitle: "Your plan is ending soon",
    previewBody: "Your paid or gifted plan ends in 7 days. Review your plan if you want to keep access.", enabledByDefault: true,
  },
  {
    key: "affiliate_code_used", name: "Affiliate · supporter code used",
    description: "Sent to an affiliate-enabled creator when a new account selects their supporter code. Does not include the referred creator’s name or email. Requires an active device and the creator’s Affiliate activity preference.",
    previewTitle: "Someone used your creator code",
    previewBody: "A creator selected your code. They’ll appear in your Affiliate dashboard until their first confirmed payment.", enabledByDefault: true,
  },
] as const

export type SystemPushAlertKey = typeof SYSTEM_PUSH_ALERT_CATALOG[number]["key"]

export type SystemPopupKey = typeof SYSTEM_POPUP_CATALOG[number]["key"]
export type SystemPopupEventAction = "shown" | "cta_click" | "close" | "not_now"

const SystemPopupConfigSchema = new Schema(
  {
    popupKey: { type: String, required: true, unique: true, index: true },
    enabled: { type: Boolean, default: true, index: true },
    updatedBy: { type: String, default: null },
  },
  { timestamps: true, collection: "systemPopupConfigs" },
)

export const SystemPopupConfig = model("SystemPopupConfig", SystemPopupConfigSchema)

const SystemPopupEventSchema = new Schema(
  {
    popupKey: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    displayId: { type: String, required: true },
    action: { type: String, enum: ["shown", "cta_click", "close", "not_now"], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "systemPopupEvents" },
)

// Makes event recording idempotent if a frontend retry or React dev remount
// submits the same action for the same popup display more than once.
SystemPopupEventSchema.index({ userId: 1, popupKey: 1, displayId: 1, action: 1 }, { unique: true })
SystemPopupEventSchema.index({ popupKey: 1, createdAt: -1 })

export const SystemPopupEvent = model("SystemPopupEvent", SystemPopupEventSchema)
