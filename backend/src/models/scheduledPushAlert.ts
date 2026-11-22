import { Schema, model } from "mongoose"

const ScheduledPushAudienceSchema = new Schema(
  {
    plans: { type: [String], enum: ["free", "pro", "plus", "max"], default: [] },
    signupWindow: { type: String, enum: ["all", "7d", "30d", "90d"], default: "all" },
    verifiedOnly: { type: Boolean, default: false },
    emails: { type: [String], default: [] },
  },
  { _id: false },
)

const ScheduledPushAlertSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 70 },
    body: { type: String, required: true, trim: true, maxlength: 180 },
    scheduledAt: { type: Date, required: true, index: true },
    timezone: { type: String, required: true, maxlength: 100 },
    audience: { type: ScheduledPushAudienceSchema, default: () => ({}) },
    estimatedAccounts: { type: Number, default: 0 },
    estimatedDevices: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["scheduled", "sending", "sent", "partial", "failed", "cancelled"],
      default: "scheduled",
      index: true,
    },
    sendingAt: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    subscriptions: { type: Number, default: 0 },
    accepted: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
    error: { type: String, default: "", maxlength: 300 },
    createdBy: { type: String, required: true, index: true },
  },
  { timestamps: true, collection: "scheduledPushAlerts" },
)

ScheduledPushAlertSchema.index({ status: 1, scheduledAt: 1 })

export const ScheduledPushAlert = model("ScheduledPushAlert", ScheduledPushAlertSchema)
