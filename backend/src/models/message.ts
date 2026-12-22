import { Schema, model, InferSchemaType, Types } from "mongoose"

const MessageSchema = new Schema(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true, index: true },
    userId:         { type: Schema.Types.ObjectId, ref: "User", required: true },
    // Stable actor ID: owner for Creator sends, manager for delegated Talent
    // sends, null for inbound messages. Keep the legacy Talent field populated.
    actorUserId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    // The creator remains the message owner; this records the manager who sent
    // it through an explicitly authorized Talent relationship.
    sentByTalentManagerUserId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },

    direction: { type: String, enum: ["outbound", "inbound"], required: true },

    fromAddress: { type: String, required: true, lowercase: true, trim: true },
    fromName:    { type: String, default: "" },
    toAddress:   { type: String, required: true, lowercase: true, trim: true },

    subject: { type: String, default: "" },
    html:    { type: String, default: "" },
    text:    { type: String, default: "" },

    // ===== Threading SMTP =====
    messageId:  { type: String, default: null }, // Message-Id próprio
    inReplyTo:  { type: String, default: null }, // Message-Id do anterior
    references: { type: String, default: null }, // chain completa

    // ===== Provider metadata =====
    provider:        { type: String, default: null }, // "resend" | "postmark" | etc
    providerMsgId:   { type: String, default: null }, // id retornado pelo provider
    providerReplyTo: { type: String, default: null },
    // Stable link used to make platform-internal delivery idempotent.
    internalDeliveryId: { type: String, default: null },
    // Stable provider request key for retried scheduled follow-ups. Keeping it
    // on the message lets a crashed worker retry the exact same payload.
    providerIdempotencyKey: { type: String, default: null },
    // First and latest provider attempt timestamps. The first one anchors the
    // provider idempotency retention window across worker retries.
    providerIdempotencyStartedAt: { type: Date, default: null },
    providerLastAttemptAt: { type: Date, default: null },
    // Protects legacy usage counters when both the worker response and a
    // provider webhook confirm the same accepted follow-up.
    providerUsageCountedAt: { type: Date, default: null },
    providerEvents:  [{
      type:      { type: String }, // "delivered" | "opened" | "bounced" | "complained" | "failed"
      at:        { type: Date, default: Date.now },
      raw:       { type: Schema.Types.Mixed, default: null },
    }],

    // ===== Status =====
    status: {
      type: String,
      enum: ["queued", "sent", "delivered", "bounced", "failed", "uncertain", "received"],
      default: "queued",
    },
    sentAt: { type: Date, default: null, index: true },
    error: { type: String, default: null },

    // ===== Tipo do outbound — distingue follow-up automático de reply manual =====
    // null/undefined = inicial ou reply manual; true = enviado pelo followupSender.
    isFollowup:    { type: Boolean, default: false },
    followupIndex: { type: Number,  default: null },
    // Explicit quota marker. Historical records are reconciled from threading
    // headers and follow-up flags in services/emailQuotaUsage.ts.
    countsTowardEmailQuota: { type: Boolean, default: undefined },
    // If the monthly plan allowance is already exhausted, one persistent
    // add-on email is reserved for this queued send. The balance is refunded
    // only when delivery fails before the provider accepts the message.
    emailQuotaAddonLotId: { type: Schema.Types.ObjectId, ref: "EmailQuotaAddon", default: null },
    emailQuotaAddonReleasedAt: { type: Date, default: null },

    // ===== Tracking opens (para outbound) =====
    trackingId:  { type: String, default: null, index: true },
    // firstOpenAt is the first raw pixel fetch. firstActionableOpenAt is a
    // signal that passed conservative automation heuristics; neither proves
    // that a human read the email.
    firstOpenAt: { type: Date,   default: null },
    firstActionableOpenAt: { type: Date, default: null, index: true },
    openSignalCount: { type: Number, default: 0 },
    openEvents:  [{
      at: { type: Date, default: null },
      ip: { type: String, default: "" },
      ua: { type: String, default: "" },
      classification: { type: String, enum: ["open_signal", "suspected_automated"], default: "open_signal" },
      reason: { type: String, default: "no_automation_rule_matched" },
      reasons: { type: [String], default: [] },
      secondsAfterSend: { type: Number, default: null },
      proxyHint: { type: Boolean, default: false },
    }],

    // ===== Anexos =====
    // Binário vai pro GridFS bucket "attachments"; aqui guardamos metadata +
    // ponteiro `gridfsId`. Quando `gridfsId` é null, o anexo não tem download
    // (anexos antigos pré-etapa-2 ou perdidos no provider sem armazenar).
    attachments: [{
      filename:    { type: String, required: true },
      size:        { type: Number, default: 0 },     // bytes
      contentType: { type: String, default: "" },
      gridfsId:    { type: Schema.Types.ObjectId, default: null }, // bucket "attachments"
    }],
  },
  { timestamps: true }
)

MessageSchema.index({ conversationId: 1, createdAt: 1 })
// Inbox list enrichment fetches each thread's latest message and open signals
// in batches, ordered within each conversation.
MessageSchema.index({ conversationId: 1, createdAt: -1, _id: -1 })
MessageSchema.index({ conversationId: 1, direction: 1, firstActionableOpenAt: -1, _id: -1 })
MessageSchema.index({ conversationId: 1, direction: 1, firstOpenAt: -1, createdAt: -1 })
MessageSchema.index({ userId: 1, createdAt: -1 })
MessageSchema.index({ userId: 1, direction: 1, createdAt: 1 })
MessageSchema.index({ userId: 1, direction: 1, _id: 1 })
MessageSchema.index({ sentByTalentManagerUserId: 1, userId: 1, direction: 1, createdAt: -1 })
MessageSchema.index({ messageId: 1 })
MessageSchema.index({ toAddress: 1, provider: 1, direction: 1, status: 1, updatedAt: -1 })
MessageSchema.index({ "openEvents.ip": 1, "openEvents.at": -1 })
MessageSchema.index(
  { internalDeliveryId: 1 },
  { unique: true, partialFilterExpression: { internalDeliveryId: { $type: "string" } } },
)
MessageSchema.index(
  { providerIdempotencyKey: 1 },
  { unique: true, partialFilterExpression: { providerIdempotencyKey: { $type: "string" } } },
)

export type MessageDoc = InferSchemaType<typeof MessageSchema> & {
  _id: Types.ObjectId
}
export const Message = model<MessageDoc>("Message", MessageSchema)
