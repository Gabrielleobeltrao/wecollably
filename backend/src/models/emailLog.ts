// Legacy-only storage for pre-Message email records. New sends must use
// Conversation/Message (or the dedicated Business/Admin models); this model is
// retained because replyWebhook/tracking still resolve historical records.
import { Schema, model, InferSchemaType } from "mongoose"

const EmailLogSchema = new Schema(
  {
    userId:   { type: Schema.Types.ObjectId, ref: "User", required: true },
    brandId:  { type: Schema.Types.ObjectId, ref: "Brand" },

    // destinatários / remetente
    to:       { type: String, required: true, lowercase: true, trim: true },
    from:     { type: String, required: true, lowercase: true, trim: true },
    subject:  { type: String, default: "" },

    // status de envio
    status:   { type: String, enum: ["sent", "failed"], required: true },
    error:    { type: String, default: null }, // motivo da falha (se houver)

    // --- Gmail / threading ---
    idInGmail: { type: String, default: null }, // id do Gmail (users.messages.send)
    threadId:  { type: String, default: null }, // id da conversa
    messageId: { type: String, default: null }, // SMTP Message-Id (se extraído)
    replyToId: { type: String, default: null }, // encadeamento lógico

    // --- Follow-up ---
    isFollowup:        { type: Boolean, default: false },
    followupIndex:     { type: Number,   default: 0 },
    followupMax:       { type: Number,   default: 0 },
    nextFollowupAt:    { type: Date,     default: null },
    replied:           { type: Boolean,  default: false },
    followupDelayDays: { type: Number,   default: null },
    stopReason:        { type: String,   default: null },

    // ===============================
    // Tracking de ABERTURA (pixel)
    // ===============================
    trackingId: { type: String, index: true, default: null },
    openEvents: [{
      at: { type: Date, default: null },
      ip: { type: String, default: "" },
      ua: { type: String, default: "" },
    }],
    firstOpenAt: { type: Date, default: null },

    // ===============================
    // Tracking de RESPOSTA
    // ===============================
    replyAt: { type: Date, default: null },
    lastCheckedAt: { type: Date, default: null },
  },
  { timestamps: true }
)

// ===== Índices úteis =====
EmailLogSchema.index({ userId: 1, createdAt: -1 })
EmailLogSchema.index({ threadId: 1, createdAt: 1 })
EmailLogSchema.index({ userId: 1, replied: 1, nextFollowupAt: 1 })
EmailLogSchema.index({ userId: 1, status: 1, createdAt: 1 })
EmailLogSchema.index({ userId: 1, to: 1, createdAt: -1 })
// tracking (trackingId já tem `index: true` no field acima — não duplicar)
EmailLogSchema.index({ firstOpenAt: 1 })
EmailLogSchema.index({ replyAt: 1 })

export type EmailLogDoc = InferSchemaType<typeof EmailLogSchema>
export const EmailLog = model<EmailLogDoc>("EmailLog", EmailLogSchema)
