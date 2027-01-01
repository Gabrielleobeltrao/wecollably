import { Schema, model, InferSchemaType } from "mongoose"
import { getQuotaPeriodKey, getNextResetDate } from "../lib/quotaPeriod.js"
import {
  PLAN_CATALOG,
  PLAN_LIMITS,
  PLAN_TIER_ORDER,
  getPlanFeatures,
  hasPlanFeature,
  normalizePlan,
  type PlanName,
} from "../config/planCatalog.js"

export {
  PLAN_CATALOG,
  PLAN_FEATURES,
  PLAN_LIMITS,
  PLAN_TIER_ORDER,
  getPlanFeatures,
  hasPlanFeature,
  normalizePlan,
  type PlanName,
} from "../config/planCatalog.js"

/** True se o plano tem auto follow-ups (time-based) liberados. */
export function hasFollowups(plan: string | null | undefined): boolean {
  return hasPlanFeature(plan, "followups")
}

/** True se o plano libera ONR (Opened But No Reply) follow-up — conditional
 *  follow-up que só dispara quando o open pixel detectar abertura. Separado
 *  de hasFollowups pra deixar explícito que é uma decisão de tier própria. */
export function hasOpenedNoReply(plan: string | null | undefined): boolean {
  return hasPlanFeature(plan, "openedNoReply")
}

/** True se o plano libera multi-send no popup de contato. */
export function hasMultiSend(plan: string | null | undefined): boolean {
  return hasPlanFeature(plan, "multiSend")
}

/** True se o plano libera PRO contacts (emailList items com pro:true). */
export function hasProContacts(plan: string | null | undefined): boolean {
  return hasPlanFeature(plan, "proContacts")
}

// ===== Ordem de tier — usada pra detectar "upgrade" =====
// free < pro < plus < max. Subir → mostra popup de welcome do novo tier.
/** True se a transição é um upgrade (sobe de tier). Downgrade/same não conta.
 *  Usado pelo admin update e Stripe webhook pra setar pendingPlanWelcome. */
export function isPlanUpgrade(from: string | null | undefined, to: string | null | undefined): boolean {
  const f = PLAN_TIER_ORDER[normalizePlan(from)]
  const t = PLAN_TIER_ORDER[normalizePlan(to)]
  return t > f
}

// ===== Templates do envio inicial =====
const TemplateAttachmentSchema = new Schema(
  {
    filename:    { type: String, required: true },
    contentType: { type: String, default: "application/octet-stream" },
    content:     { type: String, required: true }, // base64
    size:        { type: Number, default: 0 },     // tamanho binário, pra UI
  },
  { _id: false }
)

const TemplateSchema = new Schema(
  {
    name:  { type: String, required: true, trim: true },
    title: { type: String, default: "", trim: true },   // só obrigatório pra "initial" (validado no controller)
    body:  { type: String, required: true },
    // "initial"        = primeiro contato (subject obrigatório)
    // "followup"       = ping na thread (subject opcional, regular time-based)
    // "opened_noreply" = ping específico pra quem ABRIU mas não respondeu
    //                    (subject opcional — fire condicional, requer open tracking)
    // "signature"      = reusable email footer, referenced by a named variable
    type:  { type: String, enum: ["initial", "followup", "opened_noreply", "signature"], default: "initial", index: true },
    signatureKey: { type: String, default: "", trim: true },
    attachments: { type: [TemplateAttachmentSchema], default: [] },
  },
  { timestamps: true }
)

// ===== Templates EXCLUSIVOS de follow-up (MINIMAL: apenas body) =====
const FollowupTemplateSchema = new Schema(
  {
    body: { type: String, required: true }, // HTML do follow-up
  },
  { timestamps: true }
)

// ===== Subdocumento Stripe =====
const StripeSchema = new Schema(
  {
    customerId:        { type: String, default: null },
    subscriptionId:    { type: String, default: null },
    priceId:           { type: String, default: null },
    status:            { type: String, default: null }, // trialing | active | past_due | canceled | unpaid | incomplete | incomplete_expired | paused (se usar)
    currentPeriodStart: { type: Date,  default: null }, // âncora pro reset de quotas (Pro: usa o dia do pagamento)
    currentPeriodEnd:  { type: Date,   default: null }, // para saber quando expira
    cancelAtPeriodEnd: { type: Boolean, default: false },
    trialEnd:          { type: Date,   default: null },
    firstActiveAt:     { type: Date,   default: null }, // 1ª vez que a sub virou active/trialing — usado para "New Pro in range"
  },
  { _id: false }
)

// Subdoc legado — usado por user.address (single). Mantido pra backward compat.
const AddressSchema = new Schema(
  {
    street:       { type: String, default: "" },
    number:       { type: String, default: "" },
    complement:   { type: String, default: "" },
    neighborhood: { type: String, default: "" },
    state:        { type: String, default: "" },
    zipCode:      { type: String, default: "" },
  },
  { _id: false }
)

// Entry no novo array `addresses[]`. Inclui country + city por entry — esse é o
// ponto: creators usam mailbox forwarders em outros países pra brands shiparem
// localmente. Cada entry tem um label pra identificar ("Brazil home", "US forwarder").
const AddressEntrySchema = new Schema(
  {
    label:        { type: String, default: "" },         // "Brazil home" / "US forwarder"
    country:      { type: String, default: "" },         // CRITICO — fonte da multiplicidade
    city:         { type: String, default: "" },
    street:       { type: String, default: "" },
    number:       { type: String, default: "" },
    complement:   { type: String, default: "" },
    neighborhood: { type: String, default: "" },
    state:        { type: String, default: "" },
    zipCode:      { type: String, default: "" },
    isPrimary:    { type: Boolean, default: false },
    showOnProfile:{ type: Boolean, default: false },
  },
  { _id: true, timestamps: true },
)

// ===== Subdoc social — modo dual: "manual" (creator preenche) ou "oauth"
// (autenticado direto na plataforma → recebe selo "Verified"). Tokens são
// armazenados criptografados via lib/socialTokens.ts e NUNCA expostos no toJSON.
//
// DESIGN NOTE (pra quando OAuth reativar): hoje os campos métricos (followers,
// avgViews, etc.) são UM conjunto só — modo manual e OAuth gravam no mesmo
// lugar. Quando reativar OAuth, refatorar pra separar:
//   { manual: {...}, oauth: {...} }
// E buildSocialVars escolhe manual primeiro (creator preferiu números próprios)
// com fallback pra OAuth. Assim creator pode ter conta conectada (selo Verified)
// SEM forçar o uso dos números fetched.
const SocialAccountSchema = new Schema(
  {
    connected:        { type: Boolean, default: false },
    source:           { type: String, enum: ["manual", "oauth", null], default: null },
    verified:         { type: Boolean, default: false }, // true só quando source === "oauth"
    handle:           { type: String, default: null },   // @username
    followers:        { type: Number, default: 0 },
    // OAuth-only fields (não populados em modo manual)
    accountId:        { type: String, default: null },   // ID externo da plataforma
    accessToken:      { type: String, default: null },   // encriptado
    refreshToken:     { type: String, default: null },   // encriptado (TikTok/YT)
    tokenExpiresAt:   { type: Date,   default: null },
    lastSyncedAt:     { type: Date,   default: null },
    // Métricas extras (variam por plataforma)
    mediaCount:       { type: Number, default: 0 },      // IG: posts; TikTok: videos; YT: videos
    likesCount:       { type: Number, default: 0 },      // TikTok
    viewsCount:       { type: Number, default: 0 },      // YouTube
    accountType:      { type: String, default: null },   // IG: BUSINESS/CREATOR/PERSONAL
    connectedAt:      { type: Date,   default: null },
    // ===== Performance & audience (manual ou OAuth Insights/Analytics) =====
    avgViews:               { type: Number, default: 0 },     // média de views por post/vídeo
    engagementRate:         { type: Number, default: 0 },     // % (0-100), ex: 4.5
    likeRatio:              { type: Number, default: 0 },     // % likes/views — TikTok-specific
    platformVerified:       { type: Boolean, default: false }, // selo oficial (TT blue check, IG verified)
    topCountry:             { type: String, default: null },  // país da AUDIÊNCIA (ex: "US")
    ageRange:               { type: String, default: null },  // ex: "18-34"
    genderSplit:             { type: String, default: null },  // ex: "70% F / 30% M"
    // ===== Snippet/perfil =====
    bio:                    { type: String, default: null },  // bio/description do canal
    country:                { type: String, default: null },  // país do CANAL (snippet.country)
    topics:                 { type: [String], default: [] },  // categorias/temas
    channelCreatedAt:       { type: Date,   default: null },  // quando o canal foi criado
    lastUploadAt:           { type: Date,   default: null },  // último upload (atividade)
    // ===== Métricas computadas a partir de vídeos =====
    avgLikes:               { type: Number, default: 0 },     // avg likes/vídeo
    avgComments:            { type: Number, default: 0 },     // avg comentários/vídeo
    // ===== YouTube Analytics =====
    watchTimeMinutes:       { type: Number, default: 0 },     // últimos 28d
    avgViewDurationSeconds: { type: Number, default: 0 },     // seg.
    subsGained30d:          { type: Number, default: 0 },     // inscritos ganhos últimos 30d
  },
  { _id: false }
)

const SocialAccountsSchema = new Schema(
  {
    instagram: { type: SocialAccountSchema, default: () => ({}) },
    tiktok:    { type: SocialAccountSchema, default: () => ({}) },
    youtube:   { type: SocialAccountSchema, default: () => ({}) },
  },
  { _id: false }
)

const CreatorFeaturedWorkSchema = new Schema(
  {
    url: { type: String, required: true, maxlength: 500 },
    platform: { type: String, enum: ["youtube", "tiktok", "instagram"], required: true },
    videoId: { type: String, required: true, maxlength: 64 },
    caption: { type: String, default: "", maxlength: 280 },
    visible: { type: Boolean, default: true },
    // Creator-submitted links are never verified. A future trusted social
    // connection may set both fields from server-side code only.
    source: { type: String, enum: ["creator_link", "official_connection"], default: "creator_link" },
    verified: { type: Boolean, default: false },
  },
  { _id: true, timestamps: { createdAt: true, updatedAt: false } },
)

const userSchema = new Schema({
  firstName: { type: String, minlength: 2 },
  lastName:  { type: String, minlength: 2 },
  email:     { type: String, required: true, unique: true, lowercase: true, trim: true },
  recoveryEmail: { type: String, default: null, lowercase: true, trim: true, select: false },
  // Business inbox sidebar badge: total across mailboxes the member can read,
  // or only the member's own primary mailbox.
  businessInboxUnreadBadgeScope: { type: String, enum: ["all", "primary"], default: "all" },
  emailVerified: { type: Boolean, default: false },
  mustChangePassword: { type: Boolean, default: false },
  initialAccessCodeDigest: { type: String, default: null, select: false },
  // Onboarding product tours — mapa por chave de tour (home/brands/templates/
  // inbox). Cada tour dispara só uma vez por user (Date setado quando termina
  // ou pula). Strict:false porque queremos permitir novas keys no futuro sem
  // migração de schema.
  toursCompleted: { type: Schema.Types.Mixed, default: () => ({}) },
  // Guia de primeiro pitch: criado como pending somente para contas novas.
  // Os usuários antigos sem esse campo não recebem o onboarding retroativo.
  firstPitchTutorial: { type: String, enum: ["pending", "completed", "skipped", null], default: null },
  // Marketing emails — opt-out por user. Quando true, broadcasts/triggers
  // skipam esse user (transacionais como verify/reset continuam funcionando).
  // unsubscribeToken é random 32-char usado na URL /unsub?token=... pra
  // identificar o user sem precisar de login. Gerado lazily na primeira
  // vez que recebem um marketing email.
  marketingEmailsOptOut: { type: Boolean, default: false },
  unsubscribeToken:      { type: String, default: null, sparse: true, index: true, unique: true },
  // Timestamp da PRIMEIRA reply de brand recebida por esse user. Setado uma
  // vez no replyWebhook quando uma conv transiciona pra "replied" e essa
  // flag ainda é null. Usado pelo trigger `first_reply_received` pra mandar
  // email de parabéns / momento mágico depois do primeiro sucesso.
  firstReplyAt: { type: Date, default: null, index: true },
  // Popup de welcome do novo plano. Seta quando o user sobe de tier
  // (admin ou Stripe). Frontend lê isso no boot, mostra o popup, e chama
  // /user/plan-welcome/dismiss pra limpar. Null = sem popup pendente.
  pendingPlanWelcome: {
    fromPlan:    { type: String, default: null },
    toPlan:      { type: String, default: null },
    triggeredAt: { type: Date,   default: null },
    source:      { type: String, enum: ["admin", "stripe", null], default: null },
  },
  // Welcome notice after an email add-on purchase or an administrator gift.
  // The source selects the matching creator-facing popup; the plan quota stays separate.
  pendingEmailAddonNotice: {
    emailsAdded: { type: Number, default: null },
    triggeredAt: { type: Date, default: null },
    source: { type: String, enum: ["admin_gift", "stripe_purchase", null], default: null },
  },
  // IANA timezone do user (ex: "America/Sao_Paulo", "America/New_York").
  // Capturado no frontend via Intl.DateTimeFormat()…timeZone e enviado pro
  // PATCH /user/timezone. Usado pelos marketing dispatchers em modo
  // user_local pra mandar email na hora local do user. Null = fallback
  // pro SCHEDULER_TZ.
  timezone: { type: String, default: null },
  // Username único — vira local-part do email <username>@wecollably.com.
  // Opcional no schema pra permitir backfill incremental (legacy users ainda não têm).
  // Quando preenchido, deve ser único e seguir regex (validado em lib/username.ts).
  username:  { type: String, default: null, lowercase: true, trim: true, sparse: true, index: true, unique: true },
  // Permanent reservations for every creator-facing platform email handle this
  // account has used. Includes the current username as well as historical
  // handles, so a change never makes an old address available to another user.
  reservedPlatformEmailHandles: { type: [String], default: undefined, select: false },
  // Self-service handle changes are limited; administrator changes do not
  // consume this allowance. Legacy users start with two changes remaining.
  platformEmailChangeCount: { type: Number, default: 0, min: 0 },
  // Public non-guessable affiliate code. Generated lazily by the affiliate API.
  affiliateReferralCode: { type: String, default: undefined, trim: true },
  // Affiliate tools require explicit admin approval; new and legacy users default to locked.
  affiliateEnabled: { type: Boolean, default: false },
  affiliateAccessSetByAdmin: { type: Boolean, default: false },
  // Payout onboarding is deliberately opt-in per creator. Missing legacy values
  // are treated as disabled by every endpoint until an admin enables them.
  affiliateWithdrawalsEnabled: { type: Boolean, default: false, index: true },
  stripeGlobalPayoutsAccountId: { type: String, default: null, select: false },
  stripeGlobalPayoutsCountry: { type: String, default: null },
  stripeGlobalPayoutsEntityType: { type: String, enum: ["individual", "company", null], default: null },
  stripeGlobalPayoutsOnboardingStatus: { type: String, enum: ["not_started", "pending", "restricted", "complete"], default: "not_started" },
  stripeGlobalPayoutsUpdatedAt: { type: Date, default: null },
  // Admin can set a creator-specific affiliate rate; old accounts inherit the 20% program default.
  affiliateCommissionRateBps: { type: Number, min: 0, max: 10_000, default: 2_000 },
  passwordHash: { type: String },
  birthday:  { type: String },
  phone:     { type: String },
  country:   { type: String },
  city:      { type: String },
  address:   { type: AddressSchema, default: {} },              // legado (1 endereço, com city+country no topo do user)
  addresses: { type: [AddressEntrySchema], default: [] },        // novo: lista de endereços por país (cada um self-contained)
  role:      { type: String, required: true },

  // Controle de acesso principal do app
  plan: { type: String, enum: ["free", "pro", "plus", "max"], default: "free", required: true },
  // Admin may hide the conversational Manager for an individual account.
  // Missing legacy values are interpreted as enabled; the Max entitlement is
  // still checked separately by the AI Team API.
  managerChatEnabledByAdmin: { type: Boolean, default: true },
  // Grant temporário do admin — quando setado, o `plan` acima fica válido só
  // até essa data. Um job horário (adminGrantExpiry scheduler) varre os
  // expirados e reverte plan→free + zera essa data. Null = grant permanente
  // (admin mudou o plano sem prazo). Não é setado por billing real (Stripe).
  planExpiresAt: { type: Date, default: null, index: true },
  // Data em que o admin concedeu o grant atual. Funciona como "currentPeriodStart"
  // — quota reseta no dia do mês que casa com esta data (ex: granted dia 10 →
  // reset todo dia 10). Null pra users normais (sem grant ativo).
  planGrantedAt: { type: Date, default: null },

  // Stripe (billing)
  stripe: { type: StripeSchema, default: {} },

  // acumulados históricos
  totalEmailsSent:         { type: Number, default: 0 },
  totalFollowupEmailsSent: { type: Number, default: 0 },

  // contadores mensais (geral e follow-up)
  emailUsage: {
    monthKey: { type: String, default: null }, // "YYYY-MM"
    sent:     { type: Number, default: 0 },
    // Keeps the current cycle's previous-period usage when a plan is upgraded
    // or its billing anchor changes. Ignored once the active period key changes.
    carryoverPeriodKey: { type: String, default: null },
    carryoverStartAt:   { type: Date, default: null },
  },
  followupUsage: {
    monthKey: { type: String, default: null }, // "YYYY-MM"
    sent:     { type: Number, default: 0 },
  },

  // configurações de follow-up (somente PRO utiliza)
  followupSettings: {
    enabled:      { type: Boolean, default: false },
    delayDays:    { type: Number,   default: 7 },
    maxCount:     { type: Number,   default: 1 },
    monthlyLimit: { type: Number,   default: null },
  },

  // Última config de follow-up usada (snapshot do BrandPopup). Atualizada
  // automaticamente em cada envio — o popup hidrata daqui pra próximo envio,
  // sincronizando entre devices. SEM UI dedicada — é silent persistence.
  followupDefaults: {
    enabled:     { type: Boolean,   default: false },
    delayDays:   { type: Number,    default: 7 },
    templateIds: { type: [String],  default: [] },
    steps: {
      type: [{
        mode: { type: String, enum: ["manual", "template"], default: "manual" },
        templateId: { type: String, default: "" },
        body: { type: String, default: "" },
      }],
      default: [],
    },
    updatedAt:   { type: Date,      default: null },
  },

  // Uso equivalente em créditos de IA no período, separado do que foi cobrado.
  // Max acompanha o uso sem deduzir créditos; Plus também soma em `charged`.
  aiCreditsUsage: {
    monthKey: { type: String, default: null }, // "YYYY-MM"
    used:     { type: Number, default: 0 },
    charged:  { type: Number, default: null },
    reservedMicroUsd: { type: Number, default: 0 },
    schemeVersion: { type: Number, default: 1 },
    bonusCredits: { type: Number, default: 0 },
    bonusExpiresAt: { type: Date, default: null },
    reservationIds: { type: [Schema.Types.ObjectId], default: [] },
    settledReservationIds: { type: [Schema.Types.ObjectId], default: [] },
  },
  aiCreditsPolicy: {
    monthlyLimit: { type: Number, default: null },
    expiresAt: { type: Date, default: null },
    suspended: { type: Boolean, default: false },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    updatedAt: { type: Date, default: null },
    reason: { type: String, default: null, maxlength: 500 },
  },
  aiStudioAccess: {
    usePlanDefaults: { type: Boolean, default: true },
    collabIds: { type: [String], default: [] },
    pitchWriterPilot: { type: Boolean, default: false },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    updatedAt: { type: Date, default: null },
  },
  // Development-only Learning fixture marker. Runtime retrieval excludes marked accounts.
  aiLearningDemoSeedId: { type: String, default: null, select: false, maxlength: 80 },
  aiLearningDemoSeedKey: { type: String, default: null, select: false, maxlength: 120 },
  aiLearningConsent: {
    personalization: {
      authorized: { type: Boolean, default: false },
      version: { type: String, default: null, maxlength: 40 },
      grantedAt: { type: Date, default: null },
      revokedAt: { type: Date, default: null },
    },
    sharedLearning: {
      authorized: { type: Boolean, default: false },
      version: { type: String, default: null, maxlength: 40 },
      grantedAt: { type: Date, default: null },
      revokedAt: { type: Date, default: null },
    },
  },

  // Última config usada no AI Template Generator (popup de Templates).
  // Strings vazias = "Auto". Persistência silenciosa: salva no successful generate
  // e o modal hidrata daqui na próxima abertura (sync entre devices).
  aiGeneratorDefaults: {
    tone:      { type: String, default: "" },
    length:    { type: String, default: "" },
    goal:      { type: String, default: "" },
    language:  { type: String, default: "" },
    format:    { type: String, default: "" },
    emoji:     { type: String, default: "" },
    updatedAt: { type: Date,   default: null },
  },

  // Perfil de creator pra pitches — campos compartilhados entre plataformas.
  // Viram variáveis nos templates: {{niche}}, {{contentStyle}}, {{bio}}, {{languages}}.
  creatorProfile: {
    niche:        { type: String, default: "" },  // ex: "Beauty"
    contentStyle: { type: String, default: "" },  // ex: "GRWM, hauls, clean skincare"
    bio:          { type: String, default: "" },  // one-liner compartilhada
    languages:    { type: [String], default: [] }, // ex: ["English", "Portuguese"]
    featuredWork: { type: [CreatorFeaturedWorkSchema], default: [] },
    featuredWorkPlatformOrder: { type: [{ type: String, enum: ["youtube", "tiktok", "instagram"] }], default: [] },
    featuredWorkPlatformVisibility: {
      youtube: { type: Boolean, default: true },
      tiktok: { type: Boolean, default: true },
      instagram: { type: Boolean, default: true },
    },
  },

  // Every creator has a public profile. Sensitive fields remain excluded from
  // public endpoint projections; optional profile data has explicit visibility flags.
  // `published` is retained for old records/API compatibility and stays true.
  publicProfile: {
    slug:             { type: String, lowercase: true, trim: true, default: undefined },
    published:        { type: Boolean, default: true },
    bannerTheme:      { type: String, enum: ["signature", "sunset", "ocean", "blush", "talent", "talent-aurora", "talent-sapphire", "talent-evergreen", "pro-ember", "plus-prism", "max-gold"], default: "signature" },
    showLocation:     { type: Boolean, default: false },
    showBirthday:     { type: Boolean, default: false },
    showContentStyle: { type: Boolean, default: false },
    showLanguages:    { type: Boolean, default: false },
    socialVisibilityConfigured: { type: Boolean, default: false },
    showInstagram:    { type: Boolean, default: false },
    showTikTok:       { type: Boolean, default: false },
    showYouTube:      { type: Boolean, default: false },
    socialOrder:      { type: [{ type: String, enum: ["instagram", "tiktok", "youtube"] }], default: [] },
  },

  // Binary stays excluded from normal user reads/serialization. Image delivery
  // is handled by dedicated authenticated-owner and published-profile routes.
  profilePhotoData: { type: Buffer, default: undefined, select: false },
  profilePhotoMime: { type: String, default: null },

  // Contas sociais (manual + OAuth) — alimentam variáveis dos templates e selo "Verified"
  socialAccounts: { type: SocialAccountsSchema, default: () => ({}) },

  // templates do primeiro envio
  templates: { type: [TemplateSchema], default: [] },

  // textos de follow-up (FU#1 = idx 0, FU#2 = idx 1, ...)
  followupTemplates: { type: [FollowupTemplateSchema], default: [] },

  status: { type: String, enum: ["pending", "active"], default: "pending" },
}, { timestamps: true })

// ===== Métodos de limite =====
userSchema.methods.getTemplateLimit = function(): number {
  return PLAN_LIMITS[normalizePlan(this.plan)].templates
}
userSchema.methods.getMonthlyEmailLimit = function(): number {
  return PLAN_LIMITS[normalizePlan(this.plan)].emailsPerMonth
}

// ===== Helpers de billing/acesso =====
userSchema.methods.isPro = function(): boolean {
  // Histórico: "isPro" significava "tier pago com follow-ups". Mantemos
  // o nome do método mas a semântica agora é "tem follow-ups" (pro + pro_plus).
  return hasFollowups(this.plan)
}
userSchema.methods.isBillingActive = function(): boolean {
  // útil se você quiser mostrar alerta de cobrança
  const st = this.stripe?.status
  return st === "active" || st === "trialing"
}

// ===== Sanitização / projeção para o front =====
userSchema.set("toJSON", {
  transform: (_doc, ret: any) => {
    ret.id = ret._id?.toString()

    delete ret._id
    delete ret.passwordHash
    delete ret.__v
    delete ret.google
    delete ret.managerChatEnabledByAdmin

    if (Array.isArray(ret.templates)) {
      ret.templates = ret.templates.map((t: any) => ({
        id: t._id?.toString(),
        name: t.name,
        title: t.title,
        body: t.body,
        type: t.type || "initial",
        signatureKey: t.signatureKey || "",
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
      }))
    }

    // expõe followupTemplates (apenas body + id + datas)
    ret.followupTemplates = Array.isArray(ret.followupTemplates)
      ? ret.followupTemplates.map((t: any) => ({
          id: t._id?.toString(),
          body: t.body,
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
        }))
      : []

    // expõe plano, limites e contadores agregados
    const plan = normalizePlan(ret.plan)
    ret.plan = plan
    ret.planFeatures = {
      ...getPlanFeatures(plan),
      profileBannerThemes: PLAN_CATALOG[plan]?.profileBannerThemes ?? PLAN_CATALOG.free.profileBannerThemes,
    }
    ret.templateLimit        = PLAN_LIMITS[plan]?.templates ?? PLAN_LIMITS.free.templates
    ret.emailsPerMonthLimit  = PLAN_LIMITS[plan]?.emailsPerMonth ?? PLAN_LIMITS.free.emailsPerMonth

    // Período de quota: Free = mês calendário; Pro ativo = ciclo do Stripe
    const periodKey = getQuotaPeriodKey(ret)
    const resetAt   = getNextResetDate(ret)

    // AI credits — reseta quando o periodKey muda
    const configuredAiLimit = PLAN_LIMITS[plan]?.aiCredits
    const policyActive = !ret.aiCreditsPolicy?.expiresAt || new Date(ret.aiCreditsPolicy.expiresAt).getTime() > Date.now()
    const aiLimit = policyActive && Number.isFinite(Number(ret.aiCreditsPolicy?.monthlyLimit)) && ret.aiCreditsPolicy?.monthlyLimit != null
      ? Math.max(0, Number(ret.aiCreditsPolicy.monthlyLimit))
      : configuredAiLimit === undefined ? PLAN_LIMITS.free.aiCredits : configuredAiLimit
    // Token-era usage has no reliable dollar cost and starts at zero under v2;
    // history remains in AiUsageLog and is never retroactively charged.
    const usageMatches = ret.aiCreditsUsage?.monthKey === periodKey && ret.aiCreditsUsage?.schemeVersion === 2
    const aiUsed = usageMatches ? Math.max(0, Number(ret.aiCreditsUsage?.used) || 0) : 0
    const aiReserved = usageMatches ? Math.max(0, Number(ret.aiCreditsUsage?.reservedMicroUsd) || 0) / 10_000 : 0
    const bonusActive = usageMatches && (!ret.aiCreditsUsage?.bonusExpiresAt || new Date(ret.aiCreditsUsage.bonusExpiresAt).getTime() > Date.now())
    const effectiveAiLimit = aiLimit + (bonusActive ? Math.max(0, Number(ret.aiCreditsUsage?.bonusCredits) || 0) : 0)
    ret.aiCredits = {
      limit:     effectiveAiLimit,
      used:      aiUsed,
      reserved:  aiReserved,
      remaining: Math.max(0, effectiveAiLimit - aiUsed - aiReserved),
      suspended: policyActive && ret.aiCreditsPolicy?.suspended === true,
      monthKey:  periodKey,
      resetAt:   resetAt.toISOString(),
    }
    // Internal reservation keys and administrator policy must not enter the
    // creator-facing user payload; the derived balance above is sufficient.
    delete ret.aiCreditsUsage
    delete ret.aiCreditsPolicy

    ret.totalEmailsSent         = ret.totalEmailsSent ?? 0
    ret.totalFollowupEmailsSent = ret.totalFollowupEmailsSent ?? 0
    // monthEmailsSent / monthFollowupsSent também respeitam o periodKey
    ret.monthEmailsSent         = ret.emailUsage?.monthKey    === periodKey ? (ret.emailUsage?.sent    ?? 0) : 0
    ret.monthFollowupsSent      = ret.followupUsage?.monthKey === periodKey ? (ret.followupUsage?.sent ?? 0) : 0
    // Expõe a data de reset pra UI mostrar "resets on Apr 15"
    ret.quotaResetAt = resetAt.toISOString()

    ret.followupSettings = {
      enabled:      !!ret.followupSettings?.enabled,
      delayDays:    ret.followupSettings?.delayDays ?? 7,
      maxCount:     ret.followupSettings?.maxCount ?? 1,
      monthlyLimit: ret.followupSettings?.monthlyLimit ?? null,
    }

    // expor status básico de billing sem dados sensíveis
    ret.billing = {
      status: ret.stripe?.status ?? null,
      periodEnd: ret.stripe?.currentPeriodEnd ?? null,
    }

    // pendingPlanWelcome: normaliza pra null quando não tem evento ativo —
    // simplifica a checagem do front (`if (user.pendingPlanWelcome) {…}`).
    if (!ret.pendingPlanWelcome?.toPlan) {
      ret.pendingPlanWelcome = null
    }
    // opcional: esconder identificadores Stripe do front
    if (ret.stripe) {
      delete ret.stripe.customerId
      delete ret.stripe.subscriptionId
      delete ret.stripe.priceId
    }

    // Nunca expor tokens criptografados nem IDs internos das contas sociais
    if (ret.socialAccounts) {
      for (const k of ["instagram", "tiktok", "youtube"] as const) {
        const acc = ret.socialAccounts[k]
        if (!acc) continue
        delete acc.accessToken
        delete acc.refreshToken
        delete acc.accountId
        delete acc.tokenExpiresAt
      }
    }

    return ret
  }
})

userSchema.index(
  { affiliateReferralCode: 1 },
  { unique: true, partialFilterExpression: { affiliateReferralCode: { $type: "string" } } },
)

userSchema.index(
  { "publicProfile.slug": 1 },
  { unique: true, sparse: true },
)

userSchema.index(
  { reservedPlatformEmailHandles: 1 },
  { unique: true, sparse: true, name: "unique_reserved_platform_email_handles" },
)

// Secondary Business login identifiers are resolved by exact recovery email.
// Keep the lookup indexed without indexing null/legacy records.
userSchema.index(
  { recoveryEmail: 1 },
  { partialFilterExpression: { recoveryEmail: { $type: "string" } }, name: "business_recovery_email_lookup" },
)

export type UserDoc = InferSchemaType<typeof userSchema> & {
  getTemplateLimit: () => number
  getMonthlyEmailLimit: () => number
  isPro: () => boolean
  isBillingActive: () => boolean
}

export const User = model("User", userSchema)
