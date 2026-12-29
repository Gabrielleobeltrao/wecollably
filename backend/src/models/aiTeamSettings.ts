import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiTeamSettingsSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
  // Account-level kill switch for scheduled/event workflows; Manager chat stays independent.
  automationsEnabled: { type: Boolean, default: true },
  // Controls only the visual inbox presence cue; it never pauses inbox workflows.
  collabsPresenceEnabled: { type: Boolean, default: true },
  // Presentation only: the main Hub keeps its tools and permissions while
  // the account may choose another existing Collab mascot for its UI.
  hubVisualAgentId: { type: String, default: "general-manager", maxlength: 80 },
  // Per-account monotonic cursor for persisted Collabs SSE activity.
  collabsActivitySequence: { type: Number, min: 0, default: 0 },
  // Max initializes this read permission with the included background search
  // feature; the account owner can pause it in Manager settings. Other inbox
  // workflows still require their separate permissions below.
  inboxReadEnabled: { type: Boolean, default: false },
  // Separate consent for sending message-derived text to Voyage AI for semantic
  // search. Read permission alone does not authorize third-party embeddings.
  inboxEmbeddingEnabled: { type: Boolean, default: false },
  // Max includes an account-scoped metadata backfill and ongoing indexing.
  // The user can pause it; a paid-plan downgrade pauses processing without
  // deleting the saved index so an upgrade can resume from its cursor.
  inboxAutoIndexEnabled: { type: Boolean, default: false },
  // AI may read/index only inbound messages received from the start of the
  // account's current continuous Max entitlement. A new Max period resets it.
  maxInboxDataEligibleSince: { type: Date, default: null, index: true },
  inboxAutoIndexUserDisabled: { type: Boolean, default: false },
  inboxAutoIndexInitializedAt: { type: Date, default: null },
  inboxAutoIndexCursorMessageId: { type: Schema.Types.ObjectId, ref: "Message", default: null },
  inboxAutoIndexIndexedCount: { type: Number, min: 0, default: 0 },
  nextInboxAutoIndexAt: { type: Date, default: null, index: true },
  inboxAutoIndexLeaseId: { type: String, default: null, maxlength: 80 },
  inboxAutoIndexLeaseUntil: { type: Date, default: null, index: true },
  lastInboxAutoIndexAt: { type: Date, default: null },
  lastInboxAutoIndexError: { type: String, default: null, maxlength: 100 },
  inboxCategoryWriteEnabled: { type: Boolean, default: false },
  // Manager inbox actions are individually consented. Outbound messages and
  // irreversible deletion remain off until the account owner enables them.
  inboxReplyEnabled: { type: Boolean, default: false },
  inboxComposeEnabled: { type: Boolean, default: false },
  inboxArchiveEnabled: { type: Boolean, default: false },
  inboxTrashEnabled: { type: Boolean, default: false },
  inboxPermanentDeleteEnabled: { type: Boolean, default: false },
  autoCategorizeEnabled: { type: Boolean, default: false },
  // When false, the category workflow can only choose from existing labels.
  autoCategorizeCreateCategoriesEnabled: { type: Boolean, default: true },
  // Each downstream workflow consumes only classifier events for its route.
  inboxReplyWorkflowEnabled: { type: Boolean, default: false },
  inboxReplyResponseMode: { type: String, enum: ["summarize", "prepare_draft"], default: "prepare_draft" },
  autoReplyPublicSocialEnabled: { type: Boolean, default: false },
  brandOpportunityWorkflowEnabled: { type: Boolean, default: false },
  brandOpportunityResponseMode: { type: String, enum: ["summarize", "prepare_options"], default: "prepare_options" },
  // Keep each brand's opportunities together, or collect every opportunity
  // in one account-level Maven chat. Separate by brand is the default.
  brandOpportunityChatMode: { type: String, enum: ["per_brand", "single_chat"], default: "per_brand" },
  brandOpportunityGuidance: { type: String, default: "", maxlength: 1200 },
  outreachFollowupWorkflowEnabled: { type: Boolean, default: false },
  // An explicit return date may create a scheduled follow-up suggestion; sending always has its own approval gate.
  outOfOfficeFollowupSchedulingEnabled: { type: Boolean, default: false },
  // Brand discovery runs on a creator-selected cadence. It only proposes
  // account-visible brands; all contact and email actions stay creator-led.
  brandDiscoveryEnabled: { type: Boolean, default: false },
  brandDiscoveryCategories: { type: [String], default: [] },
  brandDiscoveryUseProfile: { type: Boolean, default: true },
  brandDiscoveryExcludeContacted: { type: Boolean, default: true },
  brandDiscoveryMaxResults: { type: Number, enum: [3, 5, 10], default: 5 },
  brandDiscoveryIntervalHours: { type: Number, enum: [168, 336, 720], default: 168 },
  brandDiscoveryNextRunAt: { type: Date, default: null, index: true },
  autoCategorizeBackfillInitializedAt: { type: Date, default: null },
  autoCategorizeBackfillLeaseId: { type: String, default: null, maxlength: 80 },
  autoCategorizeBackfillLeaseUntil: { type: Date, default: null, index: true },
  // Chat sending requires a direct request in the conversation. This is
  // separate from future time- or event-triggered autonomous automations.
  brandOutreachMode: { type: String, enum: ["manual", "approval", "send_on_request", "custom"], default: "approval" },
  brandSearchEnabled: { type: Boolean, default: true },
  brandPitchDraftEnabled: { type: Boolean, default: true },
  brandFollowupDraftEnabled: { type: Boolean, default: true },
  brandOpenedNoReplyDraftEnabled: { type: Boolean, default: true },
  brandChatSendEnabled: { type: Boolean, default: false },
  // Temporary server-managed test override; deliberately excluded from user settings APIs.
  hubModelOverride: { type: String, enum: ["gpt-6.1-sol", null], default: null },
  hubReasoningEffortOverride: { type: String, enum: ["medium", null], default: null },
  hubModelOverrideExpiresAt: { type: Date, default: null },
  timezone: { type: String, default: "UTC", maxlength: 80 },
  lastUpdatedByUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true })

export type AiTeamSettingsDoc = InferSchemaType<typeof AiTeamSettingsSchema> & { _id: Types.ObjectId }
export const AiTeamSettings = model<AiTeamSettingsDoc>("AiTeamSettings", AiTeamSettingsSchema)
