import { Schema, model, InferSchemaType, Types } from "mongoose"

const FollowupStepSchema = new Schema(
  {
    mode: { type: String, enum: ["manual", "template"], default: "manual" },
    templateId: { type: String, default: "" },
    body: { type: String, default: "" },
  },
  { _id: false },
)

const ConversationSchema = new Schema(
  {
    userId:  { type: Schema.Types.ObjectId, ref: "User",  required: true },
    // Canonical ownership workspace. Legacy Talent rows are backfilled from
    // talentManagerPrivate; this is additive during the compatibility period.
    workspaceType: { type: String, enum: ["creator", "talent"], default: "creator", index: true },
    // Talent sends belong to the creator identity but are private to the
    // assigned manager and must stay out of the creator Inbox and AI context.
    talentManagerPrivate: { type: Boolean, default: false, index: true },
    talentManagerUserId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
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
    categoryId: { type: Schema.Types.ObjectId, ref: "InboxCategory", default: null, index: true },
    // Talent manager's shared inbox categories are separate from the creator's
    // own inbox categories, while still tagging the same conversation.
    talentCategoryId: { type: Schema.Types.ObjectId, ref: "TalentInboxCategory", default: null, index: true },
    // Tracks only categories assigned by Manager so a new inbound reply can
    // refresh an AI-owned label without overwriting a creator's manual choice.
    managerAutoCategorizedMessageId: { type: Schema.Types.ObjectId, ref: "Message", default: null },
    managerAutoCategorizedCategoryId: { type: Schema.Types.ObjectId, ref: "InboxCategory", default: null },
    managerAutoCategoryNeedsReview: { type: Boolean, default: false, index: true },

    // Quantos inbound messages ainda não foram vistos pelo creator.
    unreadCount: { type: Number, default: 0 },

    // Setado quando o primeiro reply inbound chega (webhook). Usado pra
    // calcular o cooldown de 3 meses pós-reply (dispatcher bloqueia sends
    // pra (brand, email) com reply recente, mesmo se re-adicionado à queue).
    repliedAt: { type: Date, default: null, index: true },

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
    // Per-send snapshots allow follow-ups composed in the contact popup to
    // remain stable even if the creator later edits or deletes a template.
    followupSteps: { type: [FollowupStepSchema], default: [] },
    openedNoreplyEnabled: { type: Boolean, default: false },
    openedNoreplyDelayDays: { type: Number, default: 2 },
    openedNoreplyMode: { type: String, enum: ["manual", "template"], default: "manual" },
    openedNoreplyTemplateId: { type: String, default: "" },
    openedNoreplyBody: { type: String, default: "" },

    // Set quando o pixel de open dispara e o follow-up de abertura está habilitado.
    // followupSender consome este field paralelo ao nextFollowupAt: quando dispara
    // ONR, cancela qualquer nextFollowupAt regular (regra: open detectado → cancela
    // outros follow-ups).
    nextOnrFollowupAt:  { type: Date, default: null, index: true },
    // The exact outbound message whose actionable pixel signal scheduled ONR.
    // Legacy scheduled jobs without this reference are canceled safely.
    onrTriggerMessageId: { type: Schema.Types.ObjectId, ref: "Message", default: null },
    // Garante que ONR só dispara 1x por conv (evita re-fire em opens posteriores).
    onrSent:            { type: Boolean, default: false },

    // Soft delete — quando setado, conv vai pra "Trash". Hard delete acontece
    // automaticamente 15 dias depois via scheduler. Indexed pra varredura rápida.
    deletedAt:         { type: Date,   default: null, index: true },

    // Sinaliza se alguma mensagem da thread tem anexo (in OU out). Mantido na
    // conversa pra que o filtro "Attachments" no inbox liste sem JOIN.
    hasAttachments:    { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
)

ConversationSchema.index({ userId: 1, lastMessageAt: -1 })
// The active inbox is scoped to a user and excludes deleted threads before
// paging newest-first. Including the stable tie-breaker keeps that sort on-index.
ConversationSchema.index({ userId: 1, deletedAt: 1, lastMessageAt: -1, _id: -1 })
ConversationSchema.index({ userId: 1, brandId: 1 })
ConversationSchema.index({ userId: 1, status: 1, lastMessageAt: -1 })
ConversationSchema.index({ userId: 1, talentManagerPrivate: 1, talentManagerUserId: 1, deletedAt: 1, lastMessageAt: -1, _id: -1 })

export type ConversationDoc = InferSchemaType<typeof ConversationSchema> & {
  _id: Types.ObjectId
}
export const Conversation = model<ConversationDoc>("Conversation", ConversationSchema)
