import { Schema, model } from "mongoose"

const EmailQuotaAddonSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    emailsGranted: { type: Number, required: true, min: 1 },
    emailsRemaining: { type: Number, required: true, min: 0 },
    source: { type: String, enum: ["admin_gift", "stripe_purchase"], required: true, index: true },
    packKey: { type: String, required: true },
    grantedByUserId: { type: String, default: null },
    note: { type: String, default: "", maxlength: 300 },
    stripeCheckoutSessionId: { type: String, default: undefined },
    stripePaymentIntentId: { type: String, default: null },
  },
  { timestamps: true, collection: "email_quota_addons" },
)

EmailQuotaAddonSchema.index({ userId: 1, createdAt: 1 })
EmailQuotaAddonSchema.index({ stripeCheckoutSessionId: 1 }, { unique: true, sparse: true })

export const EmailQuotaAddon = model("EmailQuotaAddon", EmailQuotaAddonSchema)
