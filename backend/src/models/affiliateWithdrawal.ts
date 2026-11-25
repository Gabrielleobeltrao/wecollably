import { Schema, model } from "mongoose"

export const WITHDRAWAL_OPEN_STATUSES = ["pending_approval", "approved_pending_payment", "processing"] as const

const WithdrawalHistorySchema = new Schema(
  {
    status: { type: String, required: true },
    action: { type: String, required: true },
    actorUserId: { type: String, default: null },
    note: { type: String, default: null, maxlength: 500 },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
)

const AffiliateWithdrawalSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    requestKey: { type: String, required: true },
    referenceCode: { type: String, required: true, unique: true },
    amountCents: { type: Number, required: true, min: 1 },
    feeCents: { type: Number, required: true, min: 0 },
    netCents: { type: Number, required: true, min: 1 },
    currency: { type: String, required: true, lowercase: true, default: "usd" },
    feeRateBps: { type: Number, required: true, min: 0, max: 10_000 },
    feeFixedCents: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ["pending_approval", "approved_pending_payment", "processing", "paid", "rejected", "failed", "canceled", "returned"],
      required: true,
      index: true,
    },
    // This is an atomic per-user reservation lock: at most one unresolved
    // manual Dashboard payout can exist per creator, preventing ambiguous webhook matching.
    openLock: { type: Boolean, default: true },
    payoutAccountId: { type: String, required: true },
    stripePayoutIntentId: { type: String, default: null, index: true },
    stripeOutboundPaymentId: { type: String, default: null, index: true },
    stripeFeeCents: { type: Number, default: null, min: 0 },
    stripeFeeCurrency: { type: String, default: null, lowercase: true },
    requestedAt: { type: Date, default: Date.now, index: true },
    approvedAt: { type: Date, default: null },
    rejectedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null, index: true },
    failureReason: { type: String, default: null, maxlength: 500 },
    notificationStatus: { type: String, enum: ["pending", "sent", "failed"], default: "pending" },
    notificationError: { type: String, default: null, maxlength: 500 },
    history: { type: [WithdrawalHistorySchema], default: [] },
  },
  { timestamps: true, collection: "affiliate_withdrawals" },
)

AffiliateWithdrawalSchema.index({ userId: 1, requestKey: 1 }, { unique: true })
AffiliateWithdrawalSchema.index({ userId: 1, requestedAt: -1 })
AffiliateWithdrawalSchema.index({ payoutAccountId: 1, status: 1 })
AffiliateWithdrawalSchema.index(
  { userId: 1, openLock: 1 },
  { unique: true, partialFilterExpression: { openLock: true } },
)

const AffiliatePayoutSettingsSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "primary" },
    withdrawalsEnabled: { type: Boolean, default: false },
    minimumWithdrawalCents: { type: Number, default: 2_500, min: 2_500, max: 10_000_000 },
    affiliateFeeRateBps: { type: Number, default: 25, min: 0, max: 5_000 },
    affiliateFeeFixedCents: { type: Number, default: 25, min: 0, max: 10_000 },
    // Estimate only. Global Payouts pricing is contract/method dependent; this
    // value is configurable and must be reconciled against Stripe invoices.
    estimatedMonthlyActiveAccountCostCents: { type: Number, default: 200, min: 0, max: 10_000 },
    estimatedPayoutFeeRateBps: { type: Number, default: 25, min: 0, max: 5_000 },
    estimatedPayoutFeeFixedCents: { type: Number, default: 25, min: 0, max: 10_000 },
    updatedBy: { type: String, default: null },
  },
  { timestamps: true, collection: "affiliate_payout_settings" },
)

const StripePayoutEventSchema = new Schema(
  {
    stripeEventId: { type: String, required: true, unique: true },
    eventType: { type: String, required: true, index: true },
    stripeObjectId: { type: String, default: null, index: true },
    processingStatus: { type: String, enum: ["processed", "unmatched", "ignored"], default: "processed" },
    withdrawalId: { type: Schema.Types.ObjectId, ref: "AffiliateWithdrawal", default: null },
    processedAt: { type: Date, default: Date.now },
  },
  { timestamps: false, collection: "stripe_payout_webhook_events" },
)

export const AffiliateWithdrawal = model("AffiliateWithdrawal", AffiliateWithdrawalSchema)
export const AffiliatePayoutSettings = model("AffiliatePayoutSettings", AffiliatePayoutSettingsSchema)
export const StripePayoutEvent = model("StripePayoutEvent", StripePayoutEventSchema)
