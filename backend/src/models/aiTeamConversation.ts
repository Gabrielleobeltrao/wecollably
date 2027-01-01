import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiTeamMessageSchema = new Schema({
  role: { type: String, enum: ["user", "assistant"], required: true },
  // Complete conversational responses are preserved. Input limits, task fields,
  // and operational payloads remain bounded independently.
  content: { type: String, required: true },
  executionId: { type: Schema.Types.ObjectId, ref: "AiTeamExecution", default: null },
  // Small structured UI result payloads (brand recommendations, saved draft
  // links, profile update summary). Never used as trusted execution input.
  metadata: { type: Schema.Types.Mixed, default: null },
  model: { type: String, default: null, maxlength: 80 },
  inputTokens: { type: Number, min: 0, default: 0 },
  outputTokens: { type: Number, min: 0, default: 0 },
  creditsCharged: { type: Number, min: 0, default: 0 },
  estimatedCostUsd: { type: Number, min: 0, default: null },
  createdAt: { type: Date, default: Date.now },
}, { timestamps: false })

const AiTeamBrandSendBatchItemSchema = new Schema({
  brandId: { type: Schema.Types.ObjectId, ref: "Brand", required: true },
  brandName: { type: String, required: true, maxlength: 160 },
  subject: { type: String, default: "", maxlength: 180 },
  html: { type: String, default: "", maxlength: 12000 },
  text: { type: String, default: "", maxlength: 6000 },
  eligibleContactEmails: { type: [String], default: [] },
}, { _id: false })

const AiTeamConversationOriginSchema = new Schema({
  workflowId: { type: String, required: true, maxlength: 100 },
  sourceType: { type: String, enum: ["inbox_email", "brand_opportunity", "campaign", "manager_handoff"], required: true },
  sourceId: { type: String, required: true, maxlength: 180 },
}, { _id: false })

const AiTeamTaskDecisionSchema = new Schema({
  key: { type: String, required: true, maxlength: 60 },
  value: { type: String, required: true, maxlength: 180 },
}, { _id: false })
const AiTeamTaskQuestionSchema = new Schema({
  key: { type: String, required: true, maxlength: 60 },
  question: { type: String, required: true, maxlength: 240 },
}, { _id: false })
const AiTeamTaskCheckpointSchema = new Schema({
  taskId: { type: String, default: null, maxlength: 48 },
  objective: { type: String, default: "", maxlength: 400 },
  decisions: { type: [AiTeamTaskDecisionSchema], default: [] },
  openQuestions: { type: [AiTeamTaskQuestionSchema], default: [] },
  nextStep: { type: String, default: "", maxlength: 240 },
  updatedAt: { type: Date, default: Date.now },
}, { _id: false })
// Operational task state is server-owned. Recipient addresses stay here (and
// in pendingActions) only; they are never copied into Hub memory.
const AiTeamTaskOperationalStateSchema = new Schema({
  taskId: { type: String, default: null, maxlength: 48 },
  stage: { type: String, default: "understanding", maxlength: 60 },
  brandIds: { type: [Schema.Types.ObjectId], ref: "Brand", default: [] },
  templateId: { type: Schema.Types.ObjectId, default: null },
  objective: { type: String, default: "", maxlength: 800 },
  writingMode: { type: String, enum: ["unspecified", "saved_template", "ai_personalized", "manual"], default: "unspecified" },
  recipients: { type: [String], default: [] },
  recipientCount: { type: Number, min: 0, default: 0 },
  updatedAt: { type: Date, default: Date.now },
}, { _id: false })
const AiTeamHubTaskMemorySchema = new Schema({
  taskId: { type: String, default: null, maxlength: 48 },
  status: { type: String, enum: ["active", "awaiting_user", "ready", "completed"], default: "active" },
  domain: { type: String, default: "other", maxlength: 40 },
  objective: { type: String, default: "", maxlength: 400 },
  decisions: { type: [AiTeamTaskDecisionSchema], default: [] },
  openQuestions: { type: [AiTeamTaskQuestionSchema], default: [] },
  nextStep: { type: String, default: "", maxlength: 240 },
  updatedAt: { type: Date, default: Date.now },
}, { _id: false })

// Server-owned lifecycle for the current multi-turn task. This is deliberately
// separate from hubTaskMemory: model-produced memory is useful context, but it
// must not decide whether a pending action is live or authorized.
const AiTeamActiveWorkflowSchema = new Schema({
  taskId: { type: String, required: true, maxlength: 48 },
  version: { type: Number, min: 1, default: 1 },
  status: { type: String, enum: ["active", "awaiting_input", "awaiting_confirmation", "paused", "completed", "cancelled", "failed", "blocked", "superseded"], required: true },
  domain: { type: String, default: "other", maxlength: 40 },
  action: { type: String, default: "", maxlength: 80 },
  objective: { type: String, default: "", maxlength: 400 },
  interactionKind: { type: String, default: null, maxlength: 60 },
  pendingActionId: { type: String, default: null, maxlength: 48 },
  operationalState: { type: AiTeamTaskOperationalStateSchema, default: null },
  // Canonical conversational checkpoint for this task. It can help resume
  // intent, but only pendingActions authorize writes or sends.
  checkpoint: { type: AiTeamTaskCheckpointSchema, default: null },
  lastExecutionId: { type: Schema.Types.ObjectId, ref: "AiTeamExecution", default: null },
  lastErrorCode: { type: String, default: null, maxlength: 100 },
  resumeRequested: { type: Boolean, default: false },
  checklist: { type: [{ key: { type: String, maxlength: 60 }, label: { type: String, maxlength: 120 }, state: { type: String, enum: ["pending", "current", "complete"] } }], default: [] },
  startedAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
  completedAt: { type: Date, default: null },
}, { _id: false })

const AiTeamPendingActionSchema = new Schema({
  actionId: { type: String, required: true, maxlength: 48 },
  // Associates a pending operation with one workflow task. Old records may be
  // null; new actions must never be adopted by a different task.
  workflowTaskId: { type: String, default: null, maxlength: 48 },
  type: { type: String, enum: ["username_change", "affiliate_support_change", "template_change", "brand_email_send", "brand_email_batch_send", "inbox_action", "workflow_settings"], required: true },
  status: { type: String, enum: ["pending", "processing", "confirmed", "cancelled", "expired", "conflict", "failed"], default: "pending" },
  currentUsername: { type: String, default: null, maxlength: 30 },
  requestedUsername: { type: String, default: null, maxlength: 30 },
  currentCode: { type: String, default: null, maxlength: 20 },
  requestedCode: { type: String, default: null, maxlength: 20 },
  requestedOwnerName: { type: String, default: null, maxlength: 120 },
  templateOperation: { type: String, enum: ["create", "update", "delete", null], default: null },
  templateId: { type: Schema.Types.ObjectId, default: null },
  templateUpdatedAt: { type: Date, default: null },
  templateType: { type: String, enum: ["initial", "followup", "opened_noreply", "signature", null], default: null },
  templateName: { type: String, default: null, maxlength: 120 },
  templateSignatureKey: { type: String, default: null, maxlength: 60 },
  templateTitle: { type: String, default: null, maxlength: 180 },
  templateBody: { type: String, default: null, maxlength: 12000 },
  brandId: { type: Schema.Types.ObjectId, ref: "Brand", default: null },
  brandSendGoal: { type: String, default: null, maxlength: 800 },
  brandSendLanguage: { type: String, enum: ["pt", "en", null], default: null },
  brandSendManualSubject: { type: String, default: null, maxlength: 180 },
  brandSendManualBody: { type: String, default: null, maxlength: 2400 },
  brandSendSubject: { type: String, default: null, maxlength: 180 },
  brandSendText: { type: String, default: null, maxlength: 6000 },
  brandSendContactEmails: { type: [String], default: [] },
  // Stable task context for multi-turn, multi-brand outreach. Recipient
  // addresses remain server-side and are never included in Hub context.
  brandSendOriginalPrompt: { type: String, default: null, maxlength: 1200 },
  // Follow-up facts are kept with the pending action so a Hub reroute or
  // temporary topic detour cannot discard details the creator already gave.
  brandSendUserNotes: { type: [{ type: String, maxlength: 1200 }], default: [] },
  brandSendBrandNames: { type: [String], default: [] },
  brandSendBrandIds: { type: [Schema.Types.ObjectId], ref: "Brand", default: [] },
  brandSendSearchTerms: { type: [String], default: [] },
  brandSendCategories: { type: [String], default: [] },
  brandSendExcludeContacted: { type: Boolean, default: false },
  // Zero represents all matching directory brands; no fixed batch cap.
  brandSendResultLimit: { type: Number, default: 0, min: 0 },
  brandSendTemplateId: { type: Schema.Types.ObjectId, default: null },
  brandSendTemplateUpdatedAt: { type: Date, default: null },
  brandSendTemplateName: { type: String, default: null, maxlength: 120 },
  brandSendWritingMode: { type: String, enum: ["unspecified", "saved_template", "ai_personalized", "manual", null], default: null },
  brandSendAllContacts: { type: Boolean, default: false },
  brandSendBatchItems: { type: [AiTeamBrandSendBatchItemSchema], default: [] },
  brandSendUnavailableNames: { type: [String], default: [] },
  inboxOperation: { type: String, enum: ["reply", "compose", "archive", "unarchive", "trash", "restore", "delete_permanently", "categorize"], default: null },
  inboxConversationId: { type: Schema.Types.ObjectId, ref: "Conversation", default: null },
  inboxRecipients: { type: [String], default: [] },
  inboxSubject: { type: String, default: null, maxlength: 180 },
  inboxHtml: { type: String, default: null, maxlength: 16000 },
  inboxText: { type: String, default: null, maxlength: 12000 },
  inboxDraftPurpose: { type: String, enum: ["followup", "opened_noreply", null], default: null },
  inboxDraftSourceMessageId: { type: Schema.Types.ObjectId, ref: "Message", default: null },
  inboxCategoryId: { type: Schema.Types.ObjectId, ref: "InboxCategory", default: null },
  inboxCategoryName: { type: String, default: null, maxlength: 40 },
  workflowAutomationId: { type: String, default: null, maxlength: 80 },
  workflowStatus: { type: String, enum: ["active", "paused", null], default: null },
  workflowSettings: { type: Schema.Types.Mixed, default: null },
  workflowPermissionChanges: { type: [String], default: [] },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  completedAt: { type: Date, default: null },
}, { _id: false })

const AiTeamConversationSchema = new Schema({
  demoSeedId: { type: String, default: null, maxlength: 80 },
  demoSeedKey: { type: String, default: null, maxlength: 120 },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  // A scoped Manager chat keeps a server-validated Collab boundary. General
  // conversations remain null for backward compatibility.
  collabId: { type: String, default: null, maxlength: 80 },
  title: { type: String, required: true, trim: true, maxlength: 80, default: "New conversation" },
  messages: { type: [AiTeamMessageSchema], default: [] },
  // Progressive semantic summary for model context. Full messages remain the
  // durable conversation record and are never replaced by this summary.
  conversationSummary: { type: String, default: "", maxlength: 5000 },
  conversationSummaryThroughMessageCount: { type: Number, min: 0, default: 0 },
  // A compact, per-conversation working memory for the active Hub task.
  // Durable creator preferences live separately in the account memory store.
  hubTaskMemory: { type: AiTeamHubTaskMemorySchema, default: null },
  activeWorkflow: { type: AiTeamActiveWorkflowSchema, default: null },
  // Bounded checkpoints let a user pause one objective, ask about something
  // else, and later resume the original task without trusting model memory.
  workflowTasks: { type: [AiTeamActiveWorkflowSchema], default: [] },
  // Pending chat workflows. Account mutations use explicit confirmation;
  // brand sends wait for an explicit set of eligible contact selections when needed.
  pendingActions: { type: [AiTeamPendingActionSchema], default: [] },
  unreadCount: { type: Number, min: 0, default: 0 },
  // Automation-created threads have stable keys so a scheduler never creates
  // duplicates on retries. Case chats use a key per workflow and source item.
  systemKey: { type: String, default: null, maxlength: 380 },
  origin: { type: AiTeamConversationOriginSchema, default: null },
}, { timestamps: true })

AiTeamConversationSchema.index({ userId: 1, updatedAt: -1 })
AiTeamConversationSchema.index(
  { userId: 1, systemKey: 1 },
  { unique: true, partialFilterExpression: { systemKey: { $type: "string" } } },
)
// A Collab can have many independent conversations per account. Keep this
// non-unique index for loading a creator's chats by Collab without coupling
// their message histories.
AiTeamConversationSchema.index(
  { userId: 1, collabId: 1 },
  { partialFilterExpression: { collabId: { $type: "string" } } },
)

/** Drop the former one-conversation-per-Collab unique index before creating
 * the current indexes. Existing conversation documents remain untouched. */
export async function ensureAiTeamConversationIndexes() {
  const indexes = await AiTeamConversation.collection.indexes().catch((error: any) => {
    if (error?.code === 26 || error?.codeName === "NamespaceNotFound") return []
    throw error
  })
  const legacyScopeIndex = indexes.find((index: any) => index.unique === true
    && index.key?.userId === 1 && index.key?.collabId === 1)
  if (legacyScopeIndex?.name) await AiTeamConversation.collection.dropIndex(legacyScopeIndex.name)
  await AiTeamConversation.createIndexes()
}

export type AiTeamConversationDoc = InferSchemaType<typeof AiTeamConversationSchema> & { _id: Types.ObjectId }
export const AiTeamConversation = model<AiTeamConversationDoc>("AiTeamConversation", AiTeamConversationSchema)
