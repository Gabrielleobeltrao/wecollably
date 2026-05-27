import { Schema, model, InferSchemaType } from "mongoose"

export const PLAN_LIMITS = {
  free: { templates: 2,  emailsPerMonth: 15  },
  pro:  { templates: 5, emailsPerMonth: 400 },
} as const

export type PlanName = keyof typeof PLAN_LIMITS // "free" | "pro"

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
    title: { type: String, required: true, trim: true },
    body:  { type: String, required: true },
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
    currentPeriodEnd:  { type: Date,   default: null }, // para saber quando expira
    cancelAtPeriodEnd: { type: Boolean, default: false },
    trialEnd:          { type: Date,   default: null },
    firstActiveAt:     { type: Date,   default: null }, // 1ª vez que a sub virou active/trialing — usado para "New Pro in range"
  },
  { _id: false }
)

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

const userSchema = new Schema({
  firstName: { type: String, minlength: 2 },
  lastName:  { type: String, minlength: 2 },
  email:     { type: String, required: true, unique: true, lowercase: true, trim: true },
  emailVerified: { type: Boolean, default: false },
  // Username único — vira local-part do email <username>@wecollably.com.
  // Opcional no schema pra permitir backfill incremental (legacy users ainda não têm).
  // Quando preenchido, deve ser único e seguir regex (validado em lib/username.ts).
  username:  { type: String, default: null, lowercase: true, trim: true, sparse: true, index: true, unique: true },
  passwordHash: { type: String },
  birthday:  { type: String },
  phone:     { type: String },
  country:   { type: String },
  city:      { type: String },
  address:   { type: AddressSchema, default: {} },
  role:      { type: String, required: true },

  // Controle de acesso principal do app
  plan: { type: String, enum: ["free", "pro"], default: "free", required: true },

  // Stripe (billing)
  stripe: { type: StripeSchema, default: {} },

  // acumulados históricos
  totalEmailsSent:         { type: Number, default: 0 },
  totalFollowupEmailsSent: { type: Number, default: 0 },

  // contadores mensais (geral e follow-up)
  emailUsage: {
    monthKey: { type: String, default: null }, // "YYYY-MM"
    sent:     { type: Number, default: 0 },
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

  // notificações por email (toggles)
  notifications: {
    // Quando true, espelha cada reply inbound pro email pessoal do creator.
    forwardReplies: { type: Boolean, default: false },
  },

  // templates do primeiro envio
  templates: { type: [TemplateSchema], default: [] },

  // textos de follow-up (FU#1 = idx 0, FU#2 = idx 1, ...)
  followupTemplates: { type: [FollowupTemplateSchema], default: [] },

  status: { type: String, enum: ["pending", "active"], default: "pending" },
}, { timestamps: true })

// ===== Métodos de limite =====
userSchema.methods.getTemplateLimit = function(): number {
  const plan: PlanName = (this.plan || "free")
  return PLAN_LIMITS[plan]?.templates ?? PLAN_LIMITS.free.templates
}
userSchema.methods.getMonthlyEmailLimit = function(): number {
  const plan: PlanName = (this.plan || "free")
  return PLAN_LIMITS[plan]?.emailsPerMonth ?? PLAN_LIMITS.free.emailsPerMonth
}

// ===== Helpers de billing/acesso =====
userSchema.methods.isPro = function(): boolean {
  return this.plan === "pro"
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

    if (Array.isArray(ret.templates)) {
      ret.templates = ret.templates.map((t: any) => ({
        id: t._id?.toString(),
        name: t.name,
        title: t.title,
        body: t.body,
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
    ret.plan = ret.plan || "free"
    const plan = (ret.plan as PlanName) || "free"
    ret.templateLimit        = PLAN_LIMITS[plan]?.templates ?? PLAN_LIMITS.free.templates
    ret.emailsPerMonthLimit  = PLAN_LIMITS[plan]?.emailsPerMonth ?? PLAN_LIMITS.free.emailsPerMonth

    ret.totalEmailsSent         = ret.totalEmailsSent ?? 0
    ret.totalFollowupEmailsSent = ret.totalFollowupEmailsSent ?? 0
    ret.monthEmailsSent         = ret.emailUsage?.sent ?? 0
    ret.monthFollowupsSent      = ret.followupUsage?.sent ?? 0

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
    // opcional: esconder identificadores Stripe do front
    if (ret.stripe) {
      delete ret.stripe.customerId
      delete ret.stripe.subscriptionId
      delete ret.stripe.priceId
    }

    return ret
  }
})

export type UserDoc = InferSchemaType<typeof userSchema> & {
  getTemplateLimit: () => number
  getMonthlyEmailLimit: () => number
  isPro: () => boolean
  isBillingActive: () => boolean
}

export const User = model("User", userSchema)