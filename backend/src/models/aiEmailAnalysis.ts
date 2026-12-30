import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiEmailAnalysisSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  // Atlas Vector Search filters use this scalar tenant key. It duplicates the
  // owner ID in a format that is straightforward to configure as a filter field.
  userScope: { type: String, required: true, maxlength: 40 },
  conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true, index: true },
  messageId: { type: Schema.Types.ObjectId, ref: "Message", required: true, index: true },
  contentHash: { type: String, required: true, maxlength: 64 },
  analysisVersion: { type: String, required: true, maxlength: 80 },
  // Hash of the bounded prior thread messages used for reply-risk context.
  // Empty-thread analyses can be reused for first messages; reply assessments
  // are refreshed if their available thread context differs.
  replyTriageContextHash: { type: String, default: "", maxlength: 64 },
  // Category suggestions depend on the live category set and create permission;
  // semantic metadata and reply triage remain reusable when this hash changes.
  categoryDecisionContextHash: { type: String, default: "", maxlength: 64 },
  analysisLeaseId: { type: String, default: null, maxlength: 80, select: false },
  analysisLeaseUntil: { type: Date, default: null, select: false },
  provider: { type: String, required: true, maxlength: 40 },
  model: { type: String, required: true, maxlength: 100 },
  intent: { type: String, default: "other", maxlength: 60 },
  suggestedCategory: { type: String, default: "", maxlength: 40 },
  confidence: { type: Number, min: 0, max: 1, default: 0 },
  reason: { type: String, default: "", maxlength: 240 },
  summary: { type: String, default: "", maxlength: 500 },
  requestedAction: { type: String, default: "", maxlength: 300 },
  urgency: { type: String, enum: ["low", "normal", "high", "unknown"], default: "unknown" },
  sentiment: { type: String, enum: ["positive", "neutral", "negative", "mixed", "unknown"], default: "unknown" },
  // Safety metadata is produced by the same account-scoped Inbox Classifier
  // analysis as intent/category metadata. The server alone applies permissions
  // and decides whether any reply may be sent.
  replyTriage: {
    triageVersion: { type: Number, default: 0, min: 0 },
    responseType: { type: String, enum: ["human", "automated", "unknown"], default: "unknown" },
    route: { type: String, enum: ["marketing", "simple_question", "creator_decision", "brand_opportunity", "out_of_office", "other"], default: "other" },
    isBulkMarketing: { type: Boolean, default: false },
    commercialNature: { type: String, enum: ["paid", "pr_gifting", "opportunity", "marketing", "other", "unknown"], default: "unknown" },
    importance: { type: String, enum: ["low", "normal", "high", "critical", "unknown"], default: "unknown" },
    needsReply: { type: Boolean, default: false },
    requestsRate: { type: Boolean, default: false },
    requestsCounterproposal: { type: Boolean, default: false },
    hasContentApprovalOrRevision: { type: Boolean, default: false },
    deadlineConfidence: { type: Number, min: 0, max: 1, default: 0 },
    isOutOfOffice: { type: Boolean, default: false },
    proposedFollowupDate: { type: String, default: "", maxlength: 10 },
    followupDateNeedsYearConfirmation: { type: Boolean, default: false },
    asksForPublicSocialHandle: { type: Boolean, default: false },
    requestedSocialPlatforms: { type: [{ type: String, enum: ["instagram", "tiktok", "youtube"] }], default: [] },
    giftedProductOffer: { type: Boolean, default: false },
    noObligationDetected: { type: Boolean, default: false },
    hasCollaborationProposal: { type: Boolean, default: false },
    requestsShippingAddress: { type: Boolean, default: false },
    hasPaymentOrCompensation: { type: Boolean, default: false },
    hasRequiredContentDeliverable: { type: Boolean, default: false },
    hasContractOrLegalTerms: { type: Boolean, default: false },
    hasUsageRightsOrExclusivity: { type: Boolean, default: false },
    hasDeadlineOrCommitment: { type: Boolean, default: false },
    requiresCreatorAction: { type: Boolean, default: false },
    confidence: { type: Number, min: 0, max: 1, default: 0 },
    responseLanguage: { type: String, enum: ["pt", "en"], default: "en" },
    reason: { type: String, default: "", maxlength: 220 },
  },
  entities: {
    brands: { type: [String], default: [] },
    products: { type: [String], default: [] },
    dates: { type: [String], default: [] },
  },
  analyzedAt: { type: Date, default: Date.now },
  embedding: { type: [Number], default: undefined, select: false },
  embeddingProvider: { type: String, default: null, maxlength: 40 },
  embeddingModel: { type: String, default: null, maxlength: 100 },
  embeddingDimensions: { type: Number, default: null, min: 1 },
  embeddedAt: { type: Date, default: null },
  embeddingStatus: { type: String, enum: ["pending", "processing", "succeeded", "failed", "not_requested"], default: "pending" },
  embeddingAttempts: { type: Number, min: 0, default: 0 },
  embeddingLastAttemptAt: { type: Date, default: null },
  embeddingNextAttemptAt: { type: Date, default: null },
  embeddingLastError: { type: String, default: null, maxlength: 100 },
  embeddingLeaseId: { type: String, default: null, maxlength: 80, select: false },
  embeddingLeaseUntil: { type: Date, default: null, index: true, select: false },
}, { timestamps: true })

// A message/content/model version is analyzed once per account. Reprocessing a
// message after a body change or an intentional model-version upgrade creates
// a separate immutable analysis record instead of silently rewriting history.
AiEmailAnalysisSchema.index({ userId: 1, messageId: 1, contentHash: 1, analysisVersion: 1 }, { unique: true })
AiEmailAnalysisSchema.index({ userId: 1, analysisVersion: 1, messageId: 1 })
AiEmailAnalysisSchema.index({ userId: 1, analysisVersion: 1, embeddingStatus: 1, embeddingNextAttemptAt: 1, _id: 1 })
AiEmailAnalysisSchema.index({ userId: 1, conversationId: 1, analyzedAt: -1 })
AiEmailAnalysisSchema.index({ userId: 1, intent: 1, analyzedAt: -1 })
AiEmailAnalysisSchema.index({ "replyTriage.route": 1, "replyTriage.confidence": 1, analyzedAt: -1 })
AiEmailAnalysisSchema.index({ "replyTriage.responseType": 1, analyzedAt: -1 })

export type AiEmailAnalysisDoc = InferSchemaType<typeof AiEmailAnalysisSchema> & { _id: Types.ObjectId }
export const AiEmailAnalysis = model<AiEmailAnalysisDoc>("AiEmailAnalysis", AiEmailAnalysisSchema)
