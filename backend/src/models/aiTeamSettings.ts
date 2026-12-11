import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiTeamSettingsSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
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
  // New inbound messages may be triaged into a private Manager chat item.
  // Narrow PR replies and sharing the saved primary address are independent
  // opt-ins, both off by default.
  inboxReplyTriageEnabled: { type: Boolean, default: false },
  inboxAutoReplyGiftOnlyEnabled: { type: Boolean, default: false },
  inboxAutoSharePrimaryAddressEnabled: { type: Boolean, default: false },
  inboxArchiveEnabled: { type: Boolean, default: false },
  inboxTrashEnabled: { type: Boolean, default: false },
  inboxPermanentDeleteEnabled: { type: Boolean, default: false },
  autoCategorizeEnabled: { type: Boolean, default: false },
  autoCategorizeIntervalHours: { type: Number, enum: [1, 6, 12, 24], default: 24 },
  inboxDigestEnabled: { type: Boolean, default: false },
  inboxDigestIntervalHours: { type: Number, enum: [24, 168], default: 168 },
  // Chat sending requires a direct request in the conversation. This is
  // separate from future time- or event-triggered autonomous automations.
  brandOutreachMode: { type: String, enum: ["manual", "approval", "send_on_request", "custom"], default: "approval" },
  brandSearchEnabled: { type: Boolean, default: true },
  brandPitchDraftEnabled: { type: Boolean, default: true },
  brandFollowupDraftEnabled: { type: Boolean, default: true },
  brandOpenedNoReplyDraftEnabled: { type: Boolean, default: true },
  brandChatSendEnabled: { type: Boolean, default: false },
  timezone: { type: String, default: "UTC", maxlength: 80 },
  nextAutoCategorizeAt: { type: Date, default: null, index: true },
  nextInboxDigestAt: { type: Date, default: null, index: true },
  lastAutoCategorizeAt: { type: Date, default: null },
  lastInboxDigestAt: { type: Date, default: null },
  lastUpdatedByUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true })

export type AiTeamSettingsDoc = InferSchemaType<typeof AiTeamSettingsSchema> & { _id: Types.ObjectId }
export const AiTeamSettings = model<AiTeamSettingsDoc>("AiTeamSettings", AiTeamSettingsSchema)
