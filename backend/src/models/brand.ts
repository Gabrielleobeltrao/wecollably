import mongoose, { Schema, Document } from "mongoose"

export interface BrandEmail {
  email: string
  firstname?: string   // opcional
  pro?: boolean
}

export interface BrandDocument extends Document {
  name: string
  nameLower: string
  description: string
  tags: string[]        // exatamente 2 tags
  emailList: BrandEmail[]  // 1..N emails com opcional firstname
  imageUrl?: string
}

const emailSchema = new Schema<BrandEmail>({
  email: { type: String, required: true, trim: true },
  firstname: { type: String, required: false, trim: true },
  pro: { type: Boolean, required: false, default: false },
})

const brandSchema = new Schema<BrandDocument>({
  name: { type: String, required: true, trim: true },
  nameLower: { type: String, index: true },
  description: { type: String, required: true },
  tags: { type: [String], validate: (v: string[]) => v.length === 2 },
  emailList: { type: [emailSchema], default: [] },
  imageUrl: { type: String },
}, { timestamps: true, collection: "brands" })

// índices
brandSchema.index({ name: "text", description: "text" })
brandSchema.index({ tags: 1 })

// normaliza antes de salvar/atualizar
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