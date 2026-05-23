import { Schema, model, InferSchemaType, Types } from "mongoose"

const ConversationSchema = new Schema(
  {
    userId:  { type: Schema.Types.ObjectId, ref: "User",  required: true },
    brandId: { type: Schema.Types.ObjectId, ref: "Brand", required: true },

    // Email real da marca (protegido server-side; nunca exposto ao frontend).
    brandEmail: { type: String, required: true, lowercase: true, trim: true },

    // Endereço VERP único usado como Reply-To. Local-part = _id desta conversa.
    replyAddress: { type: String, required: true, lowercase: true, trim: true, unique: true },

    subject:       { type: String, default: "" },
    lastMessageAt: { type: Date, default: Date.now },

    status: {
      type: String,
      enum: ["open", "replied", "archived", "closed"],
      default: "open",
    },

    // Quantos inbound messages ainda não foram vistos pelo creator.
    unreadCount: { type: Number, default: 0 },

    // ===== Follow-up state (snapshot do user.followupSettings no momento do start) =====
    followupIndex:     { type: Number, default: 0 },     // quantos follow-ups já enviados
    followupMax:       { type: Number, default: 0 },     // cap
    followupDelayDays: { type: Number, default: 15 },    // delay entre FUs
    nextFollowupAt:    { type: Date,   default: null, index: true },
    stopReason:        { type: String, default: null },
  },
  { timestamps: true }
)

ConversationSchema.index({ userId: 1, lastMessageAt: -1 })
ConversationSchema.index({ userId: 1, brandId: 1 })
ConversationSchema.index({ userId: 1, status: 1, lastMessageAt: -1 })

export type ConversationDoc = InferSchemaType<typeof ConversationSchema> & {
  _id: Types.ObjectId
}
export const Conversation = model<ConversationDoc>("Conversation", ConversationSchema)
