import { Schema, model, InferSchemaType, Types } from "mongoose"

const ConversationSchema = new Schema(
  {
    userId:  { type: Schema.Types.ObjectId, ref: "User",  required: true },
    // brandId é opcional: emails inbound de senders desconhecidos criam conv sem brand.
    // Nesses casos brandEmail é usado como display name no UI.
    brandId: { type: Schema.Types.ObjectId, ref: "Brand", default: null },

    // Email real da marca (protegido server-side; nunca exposto ao frontend).
    brandEmail: { type: String, required: true, lowercase: true, trim: true },

    // Reply-To header. Em convos novas = `${username}@wecollably.com` (compartilhado
    // entre convos do mesmo user — roteamento via In-Reply-To header). Em legacy:
    // VERP único em reply.wecollably.com.
    replyAddress: { type: String, required: true, lowercase: true, trim: true },
    // Token curto mantido pra compat de webhook legacy.
    replyToken:   { type: String, default: null, index: true },

    subject:       { type: String, default: "" },
    lastMessageAt: { type: Date, default: Date.now },

    status: {
      type: String,
      enum: ["open", "replied", "archived", "closed"],
      default: "open",
    },

    // Quantos inbound messages ainda não foram vistos pelo creator.
    unreadCount: { type: Number, default: 0 },

    // ===== Follow-up state (snapshot ao iniciar o outreach) =====
    followupIndex:       { type: Number, default: 0 },   // quantos follow-ups já enviados
    followupMax:         { type: Number, default: 0 },   // cap
    followupDelayDays:   { type: Number, default: 15 },  // delay entre FUs
    nextFollowupAt:      { type: Date,   default: null, index: true },
    stopReason:          { type: String, default: null },
    // IDs dos templates de follow-up na ordem de envio (FU#1 = [0], FU#2 = [1], ...).
    // Cada outreach captura os templates escolhidos no popup de contato — substituiu
    // o uso de user.followupTemplates (global).
    followupTemplateIds: { type: [String], default: [] },

    // Soft delete — quando setado, conv vai pra "Trash". Hard delete acontece
    // automaticamente 15 dias depois via scheduler. Indexed pra varredura rápida.
    deletedAt:         { type: Date,   default: null, index: true },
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
