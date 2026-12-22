import mongoose, { Schema } from "mongoose"

export type HunterReviewState = "pending" | "approved" | "rejected" | "expired" | "duplicate"

const hunterReviewSchema = new Schema({
  brandId: { type: Schema.Types.ObjectId, ref: "Brand", default: null, index: true },
  brandName: { type: String, required: true, trim: true },
  domain: { type: String, required: true, lowercase: true, trim: true, index: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  firstname: { type: String, default: "" },
  position: { type: String, default: "" },
  department: { type: String, default: "" },
  verificationStatus: { type: String, default: "" },
  confidence: { type: Number, default: null },
  source: { type: String, default: "hunter" },
  state: { type: String, enum: ["pending", "approved", "rejected", "expired", "duplicate"], default: "pending", index: true },
  fetchedAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
}, { timestamps: true })

hunterReviewSchema.index({ domain: 1, email: 1, state: 1 }, { unique: true, partialFilterExpression: { state: "pending" } })
hunterReviewSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const HunterReview = mongoose.models.HunterReview || mongoose.model("HunterReview", hunterReviewSchema)

const hunterUsageSchema = new Schema({
  month: { type: String, required: true, unique: true, index: true },
  discoverSearches: { type: Number, default: 0 },
  emailCreditsUsed: { type: Number, default: 0 },
  requests: { type: Number, default: 0 },
  lastRequestAt: { type: Date, default: null },
}, { timestamps: true })

export const HunterUsage = mongoose.models.HunterUsage || mongoose.model("HunterUsage", hunterUsageSchema)

const hunterSuppressionSchema = new Schema({
  emailHash: { type: String, required: true, unique: true, index: true },
  reason: { type: String, enum: ["bounced", "admin_rejected"], default: "bounced" },
  expiresAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
}, { timestamps: false })
hunterSuppressionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, partialFilterExpression: { expiresAt: { $type: "date" } } })

export const HunterSuppression = mongoose.models.HunterSuppression || mongoose.model("HunterSuppression", hunterSuppressionSchema)

const hunterDomainCacheSchema = new Schema({
  domain: { type: String, required: true, lowercase: true, trim: true, unique: true, index: true },
  contacts: { type: [Schema.Types.Mixed], default: [] },
  filterVersion: { type: Number, default: 1, index: true },
  fetchedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
}, { timestamps: false, collection: "hunterDomainCache" })
hunterDomainCacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const HunterDomainCache = mongoose.models.HunterDomainCache || mongoose.model("HunterDomainCache", hunterDomainCacheSchema)

const hunterRefreshLockSchema = new Schema({
  _id: { type: String, default: "automatic-refresh" },
  token: { type: String, default: "" },
  leaseUntil: { type: Date, default: () => new Date(0), index: true },
}, { versionKey: false, collection: "hunterRefreshLocks" })

export const HunterRefreshLock = mongoose.models.HunterRefreshLock || mongoose.model("HunterRefreshLock", hunterRefreshLockSchema)

const hunterDiscoverCatalogSchema = new Schema({
  category: { type: String, required: true, unique: true, index: true },
  query: { type: String, required: true },
  companies: { type: [Schema.Types.Mixed], default: [] },
  refreshedAt: { type: Date, required: true },
  lastError: { type: String, default: "" },
}, { timestamps: true, collection: "hunterDiscoverCatalog" })

export const HunterDiscoverCatalog = mongoose.models.HunterDiscoverCatalog || mongoose.model("HunterDiscoverCatalog", hunterDiscoverCatalogSchema)
