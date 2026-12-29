import mongoose, { Schema, Document } from "mongoose"
import { BRAND_DESCRIPTION_MAX_LENGTH } from "../lib/brandDescription.js"

export interface BrandEmail {
  email: string
  firstname?: string
  pro?: boolean
  /** Internal Business workspace addresses are unbillable, but still obey outreach cooldowns. */
  antiSpamExempt?: boolean
  // Email delivery tracking — populated by Resend delivery events.
  // When bouncedAt is set, the address is hidden from creator send options
  // (filtered by serializeBrand). bounceCount can support future policies.
  // tipo "marca após N bounces" no futuro.
  bouncedAt?: Date | null
  bounceCount?: number
  bounceReason?: string | null
  // Set when Resend reports email.delivered. This records when the recipient
  // server accepted a message; it is not proof that the person opened it.
  lastDeliveredAt?: Date | null
  source?: "manual" | "hunter"
  hunterFetchedAt?: Date | null
  hunterExpiresAt?: Date | null
  hunterPosition?: string
  hunterDepartment?: string
  hunterVerificationStatus?: string
  hunterConfidence?: number
}

/** Durable email state retained while a Business temporarily hides a contact. */
export interface BrandEmailVerificationHistory {
  email: string
  bouncedAt?: Date | null
  bounceCount?: number
  bounceReason?: string | null
  lastDeliveredAt?: Date | null
}

export interface BrandStats {
  // Total de conversations iniciadas com essa brand (proxy de "creators
  // mandando email"). Incrementa em startOutreach quando uma conv nova
  // é criada.
  conversationCount: number
  // Total de conversations com status "replied". Sinal mais forte de
  // brand engajada. Incrementa no reply webhook quando muda pra replied.
  replyCount: number
  // Total de mensagens outbound com firstOpenAt set (engagement proxy).
  // Incrementa no tracking pixel handler na PRIMEIRA abertura de cada msg.
  openCount: number
  // Score precomputado pra default-sort fixo em /brands. Fórmula:
  //   conversationCount * 0.5 + replyCount * 2 + openCount * 0.3
  // Reply pesa muito mais que send porque representa intenção real da brand.
  score: number
  updatedAt: Date
}

export interface BrandAiContext {
  /** Research text is kept apart from the human-curated directory description. */
  summary?: string
  fetchedAt?: Date | null
  source?: "openai_web_search" | "manual" | null
  /** AI-generated directory copy remains hidden until an admin reviews it. */
  descriptionNeedsReview?: boolean
  /** Directory visibility is separate from whether the AI may trust this copy. */
  descriptionHiddenFromCreators?: boolean
  model?: string | null
  researchVersion?: string | null
  recencyWindowMonths?: number
  recentItems?: Array<{
    title: string
    summary: string
    eventDate: Date
    sourceUrl: string
    sourceTitle: string
  }>
  sources?: Array<{ title: string; url: string }>
  /** Atlas Vector Search data. Never returned by public brand serializers. */
  embedding?: number[]
  embeddingProvider?: string | null
  embeddingModel?: string | null
  embeddingDimensions?: number | null
  embeddedAt?: Date | null
  embeddingSourceHash?: string | null
  embeddingLeaseToken?: string | null
  embeddingLeaseExpiresAt?: Date | null
}

export interface BrandDocument extends Document {
  name: string
  nameLower: string
  description: string
  tags: string[]
  emailList: BrandEmail[]
  creationSource?: "manual" | "hunter"
  hunterDomain?: string | null
  hunterLastSearchedAt?: Date | null
  /** Domain-level failure only; never stores expired Hunter email addresses. */
  hunterRefreshError?: string | null
  hunterRefreshFailedAt?: Date | null
  hunterRefreshAutoFailedAt?: Date | null
  emailVerificationHistory?: BrandEmailVerificationHistory[]
  /** Set when the record is a synchronized business workspace brand listing. */
  sourceWorkspaceId?: mongoose.Types.ObjectId | null
  /** Whether the source Business currently allows this listing in Creator Brands. */
  sourceWorkspaceVisible?: boolean
  /** Admin override for whether this listing appears in the Creator directory. */
  creatorDirectoryVisibilityOverride?: boolean | null
  /** Workspace version last copied into this directory record. */
  sourceWorkspaceUpdatedAt?: Date | null
  /** A business workspace cover image is distinct from its inbox/avatar logo. */
  sourceWorkspaceHasBanner?: boolean
  /** Optional custom image for the compact directory card. */
  sourceWorkspaceHasCardBanner?: boolean

  // campo que você já tinha (mas agora vai ser calculado antes de mandar pro front)
  imageUrl?: string

  // NOVOS CAMPOS → imagem crua dentro do Mongo
  imageData?: Buffer
  imageMime?: string

  // Stats pré-computadas pra ordenar a listagem por popularidade.
  stats?: BrandStats

  // Cache de contexto web pra gerador de email (TTL controlado em runtime).
  aiContext?: BrandAiContext
}

const SCORE_WEIGHT = { conversation: 0.5, reply: 2, open: 0.3 } as const

/** Recalcula `stats.score` a partir dos 3 counts. Chamado sempre que um
 *  count é incrementado pra manter o score consistente. */
export function computeBrandScore(s: { conversationCount?: number; replyCount?: number; openCount?: number }): number {
  return Math.round(
    ((s.conversationCount || 0) * SCORE_WEIGHT.conversation
     + (s.replyCount || 0) * SCORE_WEIGHT.reply
     + (s.openCount || 0) * SCORE_WEIGHT.open) * 100
  ) / 100
}

const emailSchema = new Schema<BrandEmail>({
  email: { type: String, required: true, trim: true },
  firstname: { type: String, required: false, trim: true },
  pro: { type: Boolean, required: false, default: false },
  antiSpamExempt: { type: Boolean, required: false, default: true },
  bouncedAt:       { type: Date,   default: null, index: true },
  bounceCount:     { type: Number, default: 0 },
  bounceReason:    { type: String, default: null },
  lastDeliveredAt: { type: Date,   default: null },
  source: { type: String, enum: ["manual", "hunter"], default: "manual" },
  hunterFetchedAt: { type: Date, default: null },
  hunterExpiresAt: { type: Date, default: null, index: true },
  hunterPosition: { type: String, default: "" },
  hunterDepartment: { type: String, default: "" },
  hunterVerificationStatus: { type: String, default: "" },
  hunterConfidence: { type: Number, default: null },
})

const emailVerificationHistorySchema = new Schema<BrandEmailVerificationHistory>({
  email: { type: String, required: true, lowercase: true, trim: true },
  bouncedAt: { type: Date, default: null },
  bounceCount: { type: Number, default: 0 },
  bounceReason: { type: String, default: null },
  lastDeliveredAt: { type: Date, default: null },
}, { _id: false })

const brandSchema = new Schema<BrandDocument>(
  {
    name: { type: String, required: true, trim: true },
    nameLower: { type: String, index: true },
    sourceWorkspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", default: null, index: true },
    sourceWorkspaceVisible: { type: Boolean, default: true, index: true },
    creatorDirectoryVisibilityOverride: { type: Boolean, default: null, index: true },
    sourceWorkspaceUpdatedAt: { type: Date, default: null },
    sourceWorkspaceHasBanner: { type: Boolean, default: false },
    sourceWorkspaceHasCardBanner: { type: Boolean, default: false },
    description: { type: String, required: true, maxlength: BRAND_DESCRIPTION_MAX_LENGTH },
    tags: { type: [String], validate: (v: string[]) => v.length >= 1 && v.length <= 6 },
    emailList: { type: [emailSchema], default: [] },
    creationSource: { type: String, enum: ["manual", "hunter"], default: "manual", index: true },
    hunterDomain: { type: String, default: null, index: true },
    hunterLastSearchedAt: { type: Date, default: null },
    hunterRefreshError: { type: String, default: null, maxlength: 240, select: false },
    hunterRefreshFailedAt: { type: Date, default: null, select: false },
    hunterRefreshAutoFailedAt: { type: Date, default: null, select: false },
    // Separate from the visible contacts so sync/hide actions don't erase the
    // delivery history used by the WeCollab email status badge.
    emailVerificationHistory: { type: [emailVerificationHistorySchema], default: [] },

    // você pode manter imageUrl no schema (string)
    // MAS AGORA ele vai ser uma URL virtual calculada no controller, não um caminho físico em disco
    imageUrl: { type: String },

    // <- AQUI É O PULO DO GATO
    imageData: { type: Buffer },      // binário da imagem
    imageMime: { type: String },      // ex: "image/webp", "image/png"

    // Stats pré-computadas — incrementadas em hooks (send / reply / open) e
    // mantidas em sync com o resto via backfill periódico se precisar.
    stats: {
      conversationCount: { type: Number, default: 0 },
      replyCount:        { type: Number, default: 0 },
      openCount:         { type: Number, default: 0 },
      score:             { type: Number, default: 0, index: true },
      updatedAt:         { type: Date,   default: () => new Date() },
    },

    // Sourced research and optional semantic vector live separately from the
    // curated description shown in the directory and edited by the admin.
    aiContext: {
      fetchedAt: { type: Date,   default: null },
      source:    { type: String, default: null },
      descriptionNeedsReview: { type: Boolean, default: false },
      descriptionHiddenFromCreators: { type: Boolean, default: false },
      summary: { type: String, default: "", maxlength: 3000 },
      model: { type: String, default: null, maxlength: 100 },
      researchVersion: { type: String, default: null, maxlength: 80 },
      recencyWindowMonths: { type: Number, default: 6, min: 1, max: 24 },
      recentItems: [{
        _id: false,
        title: { type: String, required: true, maxlength: 180 },
        summary: { type: String, required: true, maxlength: 500 },
        eventDate: { type: Date, required: true },
        sourceUrl: { type: String, required: true, maxlength: 500 },
        sourceTitle: { type: String, required: true, maxlength: 180 },
      }],
      sources: [{
        _id: false,
        title: { type: String, required: true, maxlength: 180 },
        url: { type: String, required: true, maxlength: 500 },
      }],
      embedding: { type: [Number], default: undefined, select: false },
      embeddingProvider: { type: String, default: null, maxlength: 40 },
      embeddingModel: { type: String, default: null, maxlength: 100 },
      embeddingDimensions: { type: Number, default: null, min: 1 },
      embeddedAt: { type: Date, default: null },
      embeddingSourceHash: { type: String, default: null, maxlength: 64, select: false },
      embeddingLeaseToken: { type: String, default: null, maxlength: 64, select: false },
      embeddingLeaseExpiresAt: { type: Date, default: null, select: false },
    },
  },
  {
    timestamps: true,
    collection: "brands",
  }
)

// índices
brandSchema.index({ name: "text", description: "text" })
brandSchema.index({ tags: 1 })

// normalização
brandSchema.pre("save", function (next) {
  // @ts-ignore
  this.nameLower = this.name?.toLowerCase()
  next()
})
brandSchema.pre(["findOneAndUpdate","updateOne","updateMany"], function(next) {
  const u: any = this.getUpdate() || {}
  if (u.$set?.name) u.$set.nameLower = u.$set.name.toLowerCase()
  next()
})

export const Brand = mongoose.model<BrandDocument>("Brand", brandSchema)
