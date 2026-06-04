import mongoose, { Schema, Document } from "mongoose"

export interface BrandEmail {
  email: string
  firstname?: string
  pro?: boolean
  // Email validity tracking — populado pelo webhook de delivery events do Resend.
  // Quando bouncedAt é set, o email é considerado inválido e a UI o esconde
  // (filtrado por serializeBrand no controller). bounceCount permite políticas
  // tipo "marca após N bounces" no futuro.
  bouncedAt?: Date | null
  bounceCount?: number
  bounceReason?: string | null
  // Setado pelo webhook quando recebemos email.delivered do Resend.
  // Usado pela UI como prova de "última vez que esse email foi verificado
  // de verdade" — mostra na pílula "Verified · Last delivered Jun 1, 2026".
  lastDeliveredAt?: Date | null
}

export interface BrandDocument extends Document {
  name: string
  nameLower: string
  description: string
  tags: string[]
  emailList: BrandEmail[]

  // campo que você já tinha (mas agora vai ser calculado antes de mandar pro front)
  imageUrl?: string

  // NOVOS CAMPOS → imagem crua dentro do Mongo
  imageData?: Buffer
  imageMime?: string
}

const emailSchema = new Schema<BrandEmail>({
  email: { type: String, required: true, trim: true },
  firstname: { type: String, required: false, trim: true },
  pro: { type: Boolean, required: false, default: false },
  bouncedAt:       { type: Date,   default: null, index: true },
  bounceCount:     { type: Number, default: 0 },
  bounceReason:    { type: String, default: null },
  lastDeliveredAt: { type: Date,   default: null },
})

const brandSchema = new Schema<BrandDocument>(
  {
    name: { type: String, required: true, trim: true },
    nameLower: { type: String, index: true },
    description: { type: String, required: true },
    tags: { type: [String], validate: (v: string[]) => v.length === 2 },
    emailList: { type: [emailSchema], default: [] },

    // você pode manter imageUrl no schema (string)
    // MAS AGORA ele vai ser uma URL virtual calculada no controller, não um caminho físico em disco
    imageUrl: { type: String },

    // <- AQUI É O PULO DO GATO
    imageData: { type: Buffer },      // binário da imagem
    imageMime: { type: String },      // ex: "image/webp", "image/png"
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