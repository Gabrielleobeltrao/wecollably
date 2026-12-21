import { model, Schema, Types } from "mongoose"

const TalentOfferSchema = new Schema({
  managerUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  creatorUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  relationshipId: { type: Schema.Types.ObjectId, ref: "TalentRelationship", required: true, index: true },
  kind: { type: String, enum: ["paid", "pr"], required: true, index: true },
  brandId: { type: Schema.Types.ObjectId, ref: "Brand", default: null },
  brandName: { type: String, required: true, trim: true, maxlength: 120 },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  briefing: { type: String, required: true, trim: true, maxlength: 12000 },
  deliverables: { type: String, default: "", trim: true, maxlength: 6000 },
  grossAmount: { type: Number, default: null, min: 0 },
  currency: { type: String, default: "USD", uppercase: true, trim: true, maxlength: 3 },
  managerCommissionPercent: { type: Number, default: 20, min: 0, max: 100 },
  managerCommissionAmount: { type: Number, default: null, min: 0 },
  creatorNetAmount: { type: Number, default: null, min: 0 },
  payoutStatus: { type: String, enum: ["unpaid", "paid", "not_applicable"], default: "unpaid", index: true },
  paidAt: { type: Date, default: null },
  paidByManagerUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  status: { type: String, enum: ["pending", "approved", "declined", "cancelled", "expired"], default: "pending", index: true },
  creatorDecisionAt: { type: Date, default: null },
  creatorDecisionNote: { type: String, default: "", trim: true, maxlength: 2000 },
  decisionByManagerUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  managerDecisionSeenAt: { type: Date, default: null },
  responseDueAt: { type: Date, default: null, index: true },
  expectedDeliveryAt: { type: Date, default: null },
  deliveryDateStatus: { type: String, enum: ["provided", "not_provided", "not_applicable"], default: "not_applicable" },
  shippingCarrier: { type: String, default: "", trim: true, maxlength: 120 },
  trackingNumber: { type: String, default: "", trim: true, maxlength: 200 },
  trackingUrl: { type: String, default: "", trim: true, maxlength: 1000 },
  shippedAt: { type: Date, default: null },
  deliveryNotes: { type: String, default: "", trim: true, maxlength: 3000 },
  managerUpdateAt: { type: Date, default: null },
  adminEvents: [{
    action: { type: String, required: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    actorType: { type: String, enum: ["manager", "creator", "admin", "system"], required: true },
    at: { type: Date, default: Date.now },
    note: { type: String, default: "", trim: true, maxlength: 2000 },
    changes: { type: Schema.Types.Mixed, default: null },
  }],
}, { timestamps: true })

TalentOfferSchema.index({ creatorUserId: 1, status: 1, updatedAt: -1 })
TalentOfferSchema.index({ managerUserId: 1, creatorUserId: 1, updatedAt: -1 })

export type TalentOfferDoc = {
  _id: Types.ObjectId
  managerUserId: Types.ObjectId
  creatorUserId: Types.ObjectId
  relationshipId: Types.ObjectId
  kind: "paid" | "pr"
  brandId: Types.ObjectId | null
  brandName: string
  title: string
  briefing: string
  deliverables: string
  grossAmount: number | null
  currency: string
  managerCommissionPercent: number
  managerCommissionAmount: number | null
  creatorNetAmount: number | null
  payoutStatus: "unpaid" | "paid" | "not_applicable"
  paidAt: Date | null
  paidByManagerUserId: Types.ObjectId | null
  status: "pending" | "approved" | "declined" | "cancelled" | "expired"
  creatorDecisionAt: Date | null
  creatorDecisionNote: string
  decisionByManagerUserId: Types.ObjectId | null
  managerDecisionSeenAt: Date | null
  responseDueAt: Date | null
  expectedDeliveryAt: Date | null
  deliveryDateStatus: "provided" | "not_provided" | "not_applicable"
  shippingCarrier: string
  trackingNumber: string
  trackingUrl: string
  shippedAt: Date | null
  deliveryNotes: string
  managerUpdateAt: Date | null
  adminEvents?: Array<{ action: string; actorUserId: Types.ObjectId | null; actorType: "manager" | "creator" | "admin" | "system"; at: Date; note: string; changes?: unknown }>
  createdAt: Date
  updatedAt: Date
}

export const TalentOffer = model<TalentOfferDoc>("TalentOffer", TalentOfferSchema)
