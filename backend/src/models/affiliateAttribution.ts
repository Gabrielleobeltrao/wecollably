import { Schema, model } from "mongoose"

const AffiliateAttributionEventSchema = new Schema(
  {
    action: { type: String, enum: ["linked", "code_assigned", "admin_assigned", "reassigned", "restored", "cancelled"], required: true },
    fromReferrerUserId: { type: String, default: null },
    fromReferralCode: { type: String, default: null },
    toReferrerUserId: { type: String, default: null },
    toReferralCode: { type: String, default: null },
    performedByUserId: { type: String, required: true },
    at: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
)

/**
 * A click creates a short-lived, single-use attribution token. Once a signup
 * consumes it, expiresAt is removed and the record becomes referral history.
 */
const AffiliateAttributionSchema = new Schema(
  {
    referrerUserId: { type: String, required: true },
    referralCode: { type: String, required: true },
    tokenHash: { type: String, required: true, unique: true },
    clickedAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, default: undefined },
    referredUserId: { type: String, default: undefined },
    claimedAt: { type: Date, default: undefined },
    source: { type: String, enum: ["link", "code", "admin"], default: "link" },
    status: { type: String, enum: ["active", "cancelled"], default: "active", index: true },
    cancelledAt: { type: Date, default: undefined },
    cancelledByUserId: { type: String, default: undefined },
    history: { type: [AffiliateAttributionEventSchema], default: [] },
  },
  { timestamps: false, collection: "affiliate_attributions" },
)

AffiliateAttributionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })
AffiliateAttributionSchema.index(
  { referredUserId: 1 },
  { unique: true, partialFilterExpression: { referredUserId: { $type: "string" } } },
)
AffiliateAttributionSchema.index({ referrerUserId: 1, clickedAt: -1 })

export const AffiliateAttribution = model("AffiliateAttribution", AffiliateAttributionSchema)
