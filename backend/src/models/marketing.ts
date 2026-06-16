import { Schema, model, InferSchemaType } from "mongoose"

// ============================================================
// Email Marketing — broadcasts manuais + triggers automáticos
// ============================================================

/**
 * Filtro de destinatários — usado em campaigns (broadcasts) E triggers.
 * Tudo opcional: campo ausente = "qualquer valor".
 *   plans: ["pro","plus"]      → user.plan ∈ array
 *   verifiedOnly: true          → emailVerified === true
 *   minDaysSinceSignup: 7       → user.createdAt <= now - 7d
 *   maxDaysSinceSignup: 30      → user.createdAt >= now - 30d
 */
const RecipientFilterSchema = new Schema(
  {
    plans:              { type: [String], default: [] },
    verifiedOnly:       { type: Boolean,  default: false },
    minDaysSinceSignup: { type: Number,   default: null },
    maxDaysSinceSignup: { type: Number,   default: null },
  },
  { _id: false },
)

/**
 * MarketingCampaign — uma campanha manual (broadcast). Admin compõe
 * subject + body, escolhe filtro de destinatários, e envia imediatamente
 * OU agenda pra uma data futura.
 *
 * Status:
 *   draft     — rascunho, admin pode editar
 *   scheduled — agendado, scheduler vai disparar quando chegar a hora
 *   sending   — em processo (loop de sends acontecendo agora)
 *   sent      — concluído
 *   canceled  — admin cancelou antes de enviar
 */
const MarketingCampaignSchema = new Schema(
  {
    name:    { type: String, required: true, trim: true },     // label interno
    subject: { type: String, required: true, trim: true },     // linha de assunto
    html:    { type: String, required: true },                 // Tiptap output
    filter:  { type: RecipientFilterSchema, default: () => ({}) },
    status:  {
      type: String,
      enum: ["draft", "scheduled", "sending", "sent", "canceled"],
      default: "draft",
      index: true,
    },
    scheduledAt: { type: Date, default: null, index: true },   // null = enviar agora
    sentAt:      { type: Date, default: null },
    createdBy:   { type: Schema.Types.ObjectId, ref: "User", required: true },
    // Estatísticas acumuladas — atualizadas durante/após o envio.
    stats: {
      recipients:    { type: Number, default: 0 },
      sent:          { type: Number, default: 0 },
      failed:        { type: Number, default: 0 },
      skippedOptOut: { type: Number, default: 0 },
      opened:        { type: Number, default: 0 },
      bounced:       { type: Number, default: 0 },
      unsubscribed:  { type: Number, default: 0 },
    },
  },
  { timestamps: true, collection: "marketingCampaigns" },
)

export type MarketingCampaignDoc = InferSchemaType<typeof MarketingCampaignSchema>
export const MarketingCampaign = model("MarketingCampaign", MarketingCampaignSchema)

/**
 * MarketingSend — log per-destinatário. Serve pra:
 *   1) dedup (não enviar a mesma campanha pro mesmo user 2x se um retry rolar)
 *   2) tracking (firstOpenAt, bouncedAt, unsubscribedAt por destinatário)
 *   3) métricas agregadas
 *
 * Index composto único: (campaignId, userId) — garante 1 send por par.
 */
const MarketingSendSchema = new Schema(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "MarketingCampaign", index: true },
    triggerId:  { type: Schema.Types.ObjectId, ref: "EmailTrigger",      index: true },
    userId:     { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    email:      { type: String, required: true },
    sentAt:     { type: Date, default: () => new Date() },
    firstOpenAt:     { type: Date, default: null },
    bouncedAt:       { type: Date, default: null },
    unsubscribedAt:  { type: Date, default: null },
    providerMsgId:   { type: String, default: null, index: true },
    trackingId:      { type: String, default: null, index: true },
    error:           { type: String, default: null },
  },
  { timestamps: true, collection: "marketingSends" },
)

// Dedup: exatamente 1 send por (campaign|trigger, user). Sparse pra que
// docs de campaign (sem trigger) e docs de trigger (sem campaign) coexistam.
MarketingSendSchema.index({ campaignId: 1, userId: 1 }, { unique: true, sparse: true })
MarketingSendSchema.index({ triggerId: 1,  userId: 1 }, { unique: true, sparse: true })

export type MarketingSendDoc = InferSchemaType<typeof MarketingSendSchema>
export const MarketingSend = model("MarketingSend", MarketingSendSchema)

// ============================================================
// Phase 2 — EmailTrigger
// ============================================================

/**
 * EmailTrigger — regra automática "quando usuário {condição} → envia email".
 *
 * Condição é uma combinação de:
 *   type: tipo de evento de referência (signup / verify / etc.)
 *   daysAfter: quantos dias depois do evento dispara
 *   requireNoSend: se true, só dispara se user.totalEmailsSent === 0
 *
 * O trigger é aplicado contra o filtro (mesma estrutura das campaigns) —
 * útil pra "Free users que cadastraram há 3 dias e ainda não verificaram".
 *
 * Dedup: o TriggerSend garante 1 envio por (trigger, user). Idempotente.
 */
const EmailTriggerSchema = new Schema(
  {
    name:    { type: String, required: true, trim: true },
    subject: { type: String, required: true, trim: true },
    html:    { type: String, required: true },
    condition: {
      type: {
        type: String,
        enum: ["signup_no_send", "signup_no_verify", "verify_no_send", "quota_threshold"],
        required: true,
      },
      daysAfter:      { type: Number, default: 1 },     // X dias depois do evento de referência
      requireNoSend:  { type: Boolean, default: true }, // só se totalEmailsSent === 0
      quotaPercent:   { type: Number, default: null },  // só pra type=quota_threshold
    },
    filter:    { type: RecipientFilterSchema, default: () => ({}) },
    isActive:  { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    stats: {
      totalSent:    { type: Number, default: 0 },
      lastRunAt:    { type: Date, default: null },
    },
  },
  { timestamps: true, collection: "emailTriggers" },
)

export type EmailTriggerDoc = InferSchemaType<typeof EmailTriggerSchema>
export const EmailTrigger = model("EmailTrigger", EmailTriggerSchema)
