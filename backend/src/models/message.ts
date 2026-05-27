import { Schema, model, InferSchemaType, Types } from "mongoose"

const MessageSchema = new Schema(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true, index: true },
    userId:         { type: Schema.Types.ObjectId, ref: "User", required: true },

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
    providerEvents:  [{
      type:      { type: String }, // "delivered" | "opened" | "bounced" | "complained" | "failed"
      at:        { type: Date, default: Date.now },
      raw:       { type: Schema.Types.Mixed, default: null },
    }],

    // ===== Status =====
    status: {
      type: String,
      enum: ["queued", "sent", "delivered", "bounced", "failed", "received"],
      default: "queued",
    },
    error: { type: String, default: null },

    // ===== Tipo do outbound — distingue follow-up automático de reply manual =====
    // null/undefined = inicial ou reply manual; true = enviado pelo followupSender.
    isFollowup:    { type: Boolean, default: false },
    followupIndex: { type: Number,  default: null },

    // ===== Tracking opens (para outbound) =====
    trackingId:  { type: String, default: null, index: true },
    firstOpenAt: { type: Date,   default: null },
    openEvents:  [{
      at: { type: Date, default: null },
      ip: { type: String, default: "" },
      ua: { type: String, default: "" },
    }],
  },
  { timestamps: true }
)

MessageSchema.index({ conversationId: 1, createdAt: 1 })
MessageSchema.index({ userId: 1, createdAt: -1 })
MessageSchema.index({ messageId: 1 })

export type MessageDoc = InferSchemaType<typeof MessageSchema> & {
  _id: Types.ObjectId
}
export const Message = model<MessageDoc>("Message", MessageSchema)
