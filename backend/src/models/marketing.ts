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
 *   signupAfter/signupBefore    → inclusive signup calendar-date range
 *   emails: ["a@b.com"]         → exact matching user accounts only
 */
const RecipientFilterSchema = new Schema(
  {
    plans:              { type: [String], default: [] },
    accountTypes:       { type: [String], enum: ["talent_user", "talent_manager"], default: [] },
    verifiedOnly:       { type: Boolean,  default: false },
    minDaysSinceSignup: { type: Number,   default: null },
    maxDaysSinceSignup: { type: Number,   default: null },
    signupAfter:        { type: String,   default: null }, // YYYY-MM-DD, inclusive
    signupBefore:       { type: String,   default: null }, // YYYY-MM-DD, inclusive
    emails:             { type: [String], default: [] },   // exact existing account emails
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
    senderAddress: { type: String, default: null, lowercase: true, trim: true }, // alias @MAIL_FROM_DOMAIN (default noreply)
    filter:  { type: RecipientFilterSchema, default: () => ({}) },
    // Optional second destination for Creator accounts. The external account
    // email remains the primary target; this adds a separate internal inbox send.
    includeWeCollabInbox: { type: Boolean, default: false },
    // Per-campaign exclusions selected from the recipient preview.
    excludedUserIds: { type: [{ type: Schema.Types.ObjectId, ref: "User" }], default: [] },
    status:  {
      type: String,
      enum: ["draft", "scheduled", "sending", "sent", "canceled"],
      default: "draft",
      index: true,
    },
    // "absolute" = scheduledAt é instante único (atual behavior). Todos
    //              recebem ~ao mesmo tempo (UTC).
    // "user_local" = scheduledLocalDate + scheduledLocalHour interpretados
    //                em cada user.timezone individualmente. Cada user
    //                recebe na hora LOCAL dele. Fallback pro SCHEDULER_TZ
    //                quando user.timezone é null.
    deliveryMode: { type: String, enum: ["absolute", "user_local"], default: "absolute" },
    scheduledAt:        { type: Date,   default: null, index: true },  // absolute mode
    scheduledLocalDate: { type: String, default: null },                // user_local mode (YYYY-MM-DD)
    scheduledLocalHour: { type: Number, default: null },                // user_local mode (0..23)
    sentAt:      { type: Date, default: null },
    createdBy:   { type: Schema.Types.ObjectId, ref: "User", required: true },
    // Estatísticas acumuladas — atualizadas durante/após o envio.
    stats: {
      recipients:    { type: Number, default: 0 },
      accountEmailRecipients: { type: Number, default: 0 },
      wecollabInboxRecipients: { type: Number, default: 0 },
      sent:          { type: Number, default: 0 },
      resendSent:     { type: Number, default: 0 },
      internalSent:  { type: Number, default: 0 },
      wecollabInboxSent: { type: Number, default: 0 },
      failed:        { type: Number, default: 0 },
      skippedOptOut: { type: Number, default: 0 },
      opened:        { type: Number, default: 0 },
      bounced:       { type: Number, default: 0 },
      unsubscribed:  { type: Number, default: 0 },
      clicked:       { type: Number, default: 0 },  // total cliques únicos (1º clique por send)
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
// Evento de clique individual (1 entrada por clique). Mantido inline pra ser
// fácil de inspecionar (sem JOIN). Limitado naturalmente pela cardinalidade
// de cliques que um único email recebe (~baixa em quase todos os casos).
const MarketingClickSchema = new Schema(
  {
    at:  { type: Date, default: () => new Date() },
    url: { type: String, required: true },
    ip:  { type: String, default: null },
    ua:  { type: String, default: null },
  },
  { _id: false },
)

const MarketingSendSchema = new Schema(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "MarketingCampaign", index: true },
    triggerId:  { type: Schema.Types.ObjectId, ref: "EmailTrigger",      index: true },
    userId:     { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    email:      { type: String, required: true },
    recipientType: { type: String, enum: ["account_email", "wecollab_inbox"], default: "account_email" },
    deliveryMethod: { type: String, enum: ["resend", "internal"], default: "resend" },
    senderAddress: { type: String, default: null, lowercase: true, trim: true },
    sentAt:     { type: Date, default: () => new Date() },
    firstOpenAt:     { type: Date, default: null },
    bouncedAt:       { type: Date, default: null },
    unsubscribedAt:  { type: Date, default: null },
    // Click tracking: clicks[] tem o histórico completo; firstClickAt + clickCount
    // são derivados pra query/sort rápidos sem precisar agregar o array.
    firstClickAt:    { type: Date, default: null },
    clickCount:      { type: Number, default: 0 },
    clicks:          { type: [MarketingClickSchema], default: [] },
    providerMsgId:   { type: String, default: null, index: true },
    trackingId:      { type: String, default: null, index: true },
    error:           { type: String, default: null },
  },
  // The compound indexes are migrated explicitly at boot. This prevents
  // Mongoose from trying to recreate the old sparse indexes before the
  // cross-source index migration has removed them.
  { timestamps: true, collection: "marketingSends", autoIndex: false },
)

// Dedup: exatamente 1 send por destino (campaign, user, channel). Sparse compound não
// funciona aqui: como userId existe em todos os documentos, campanhas
// diferentes acabavam colidindo na chave (triggerId=null, userId), e vice-versa.
// Índices parciais isolam cada origem e só incluem documentos daquele tipo.
MarketingSendSchema.index(
  { campaignId: 1, userId: 1, recipientType: 1 },
  {
    unique: true,
    partialFilterExpression: { campaignId: { $type: "objectId" } },
    name: "marketing_campaign_user_once",
  },
)
MarketingSendSchema.index(
  { triggerId: 1, userId: 1 },
  {
    unique: true,
    partialFilterExpression: { triggerId: { $type: "objectId" } },
    name: "marketing_trigger_user_once",
  },
)

export type MarketingSendDoc = InferSchemaType<typeof MarketingSendSchema>
export const MarketingSend = model("MarketingSend", MarketingSendSchema)

/**
 * Migrate the old sparse compound indexes before any marketing sends run.
 * Those indexes treated every send without a triggerId/campaignId as the same
 * null key per user, so a send in one campaign could block a new campaign.
 */
export async function ensureMarketingSendIndexes(): Promise<void> {
  const collection = MarketingSend.collection
  let indexes: any[] = []

  try {
    indexes = await collection.indexes()
  } catch (error: any) {
    // A fresh database does not have this collection until the first index is
    // created. Other Mongo errors should still fail startup visibly.
    if (error?.code !== 26 && error?.codeName !== "NamespaceNotFound") throw error
  }

  const legacyPairs: Array<[string, string]> = [
    ["campaignId", "userId"],
    ["triggerId", "userId"],
  ]
  for (const index of indexes) {
    if (!index.unique || !index.name) continue
    const keys = Object.keys(index.key || {})
    const isLegacyPair = legacyPairs.some(([source, recipient]) =>
      keys.length === 2 && index.key[source] === 1 && index.key[recipient] === 1,
    )
    const isOldCampaignDedup = index.name === "marketing_campaign_user_once"
      && index.key?.campaignId === 1
      && index.key?.userId === 1
      && index.key?.recipientType !== 1
    if (isOldCampaignDedup || (isLegacyPair && index.sparse && !index.partialFilterExpression)) {
      await collection.dropIndex(index.name)
    }
  }

  // Existing campaign/trigger logs predate channel-aware sends. Preserve them
  // as the account-email destination before installing the expanded campaign key.
  await collection.updateMany(
    { recipientType: { $exists: false } },
    { $set: { recipientType: "account_email" } },
  )
  await collection.updateMany(
    { deliveryMethod: { $exists: false }, providerMsgId: /^internal:/ },
    { $set: { deliveryMethod: "internal" } },
  )
  await collection.updateMany(
    { deliveryMethod: { $exists: false } },
    { $set: { deliveryMethod: "resend" } },
  )

  // Builds the two partial unique indexes above plus the ordinary query
  // indexes declared on MarketingSendSchema.
  await MarketingSend.createIndexes()
}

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
    senderAddress: { type: String, default: null, lowercase: true, trim: true }, // alias @MAIL_FROM_DOMAIN (default noreply)
    // Marca o trigger como "do sistema" — gerenciado por boot/seed, admin não pode
    // deletar nem trocar a condição (só editar subject/html). Tipos system_*
    // não rodam no scheduler — são disparados direto pelos fluxos do app
    // (auth verify, reset password, etc.).
    isSystem:  { type: Boolean, default: false, index: true },
    condition: {
      type: {
        type: String,
        enum: [
          "signup_no_send",        // X dias após signup, nenhum email enviado
          "signup_no_verify",      // X dias após signup, email não verificado
          "verify_no_send",        // X dias após verify, nenhum email enviado
          "signup_no_template",    // X dias após signup, templates.length === 0
          "quota_near_limit",      // emailUsage.sent / planLimit >= quotaPercent
          "first_reply_received",  // X dias após firstReplyAt — "parabéns!" pelo 1º reply
          // ===== System (transactional) — disparado direto pelo app, não pelo scheduler =====
          "system_email_verify",   // verify email no signup
          "system_password_reset", // reset password
        ],
        required: true,
      },
      daysAfter:      { type: Number, default: 1 },     // X dias depois do evento de referência
      requireNoSend:  { type: Boolean, default: true }, // só se totalEmailsSent === 0
      quotaPercent:   { type: Number, default: 80 },    // só pra type=quota_near_limit (default 80%)
    },
    filter:    { type: RecipientFilterSchema, default: () => ({}) },
    isActive:  { type: Boolean, default: false, index: true },
    // Hora do dia (0–23) em que esse trigger pode disparar. null = sem restrição
    // (scheduler tenta a cada tick de 15min). Quando setado:
    //   sendAtMode=scheduler → hora no SCHEDULER_TZ; dispara 1x/dia
    //   sendAtMode=user_local → hora no TZ do user; loopa users e dispatcha
    //                            quando user.localHour === sendAtHour
    sendAtHour: { type: Number, default: null },
    sendAtMode: { type: String, enum: ["scheduler", "user_local"], default: "scheduler" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    stats: {
      totalSent:    { type: Number, default: 0 },
      totalOpened:  { type: Number, default: 0 },  // únicos (1º abertura por send)
      totalClicked: { type: Number, default: 0 },  // únicos (1º clique por send)
      lastRunAt:    { type: Date, default: null },
    },
  },
  { timestamps: true, collection: "emailTriggers" },
)

export type EmailTriggerDoc = InferSchemaType<typeof EmailTriggerSchema>
export const EmailTrigger = model("EmailTrigger", EmailTriggerSchema)

// ============================================================
// MarketingTemplate — corpo+subject reutilizáveis pra acelerar
// criação de broadcasts/triggers. Não dispara nada por si só.
// ============================================================
const MarketingTemplateSchema = new Schema(
  {
    name:    { type: String, required: true, trim: true },
    subject: { type: String, required: true, trim: true },
    html:    { type: String, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, collection: "marketingTemplates" },
)

export type MarketingTemplateDoc = InferSchemaType<typeof MarketingTemplateSchema>
export const MarketingTemplate = model("MarketingTemplate", MarketingTemplateSchema)
