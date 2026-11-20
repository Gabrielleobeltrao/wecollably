import { Schema, model } from "mongoose"

/** A Stripe invoice confirmed as paid by a customer attributed to an affiliate. */
const AffiliatePaymentSchema = new Schema(
  {
    referrerUserId: { type: String, required: true, index: true },
    referredUserId: { type: String, required: true, index: true },
    attributionId: { type: Schema.Types.ObjectId, ref: "AffiliateAttribution", default: null },
    referralCode: { type: String, default: null },
    stripeInvoiceId: { type: String, required: true, unique: true },
    stripeSubscriptionId: { type: String, required: true },
    stripeCustomerId: { type: String, default: null },
    amountPaidCents: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, lowercase: true },
    paidAt: { type: Date, required: true },
    billingReason: { type: String, default: null },
    // Commission is intentionally unset until the program rate is configured.
    commissionRateBps: { type: Number, default: null },
    commissionAmountCents: { type: Number, default: null },
  },
  { timestamps: true, collection: "affiliate_payments" },
)

AffiliatePaymentSchema.index({ referrerUserId: 1, paidAt: -1 })

export const AffiliatePayment = model("AffiliatePayment", AffiliatePaymentSchema)
