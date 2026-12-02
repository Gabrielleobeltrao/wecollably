import { model, Schema, Types } from "mongoose"

const BusinessContactSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  title: { type: String, default: "", trim: true, maxlength: 120 },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  phone: { type: String, default: "", trim: true, maxlength: 40 },
}, { timestamps: true })

const BusinessWorkspaceSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  slug: { type: String, required: true, lowercase: true, trim: true, unique: true },
  description: { type: String, default: "", trim: true, maxlength: 3000 },
  category: { type: String, default: "", trim: true, maxlength: 80 },
  tags: { type: [String], default: [] },
  website: { type: String, default: "", trim: true, maxlength: 500 },
  contactEmail: { type: String, default: "", lowercase: true, trim: true, maxlength: 254 },
  contactPhone: { type: String, default: "", trim: true, maxlength: 40 },
  city: { type: String, default: "", trim: true, maxlength: 100 },
  country: { type: String, default: "", trim: true, maxlength: 100 },
  bannerData: { type: Buffer, default: undefined, select: false },
  bannerMime: { type: String, default: null, select: false },
  hasBanner: { type: Boolean, default: false },
  // The square logo is used as an inbox/avatar mark. The wide banner stays a cover image.
  logoUrl: { type: String, default: "", trim: true, maxlength: 1000 },
  logoData: { type: Buffer, default: undefined, select: false },
  logoMime: { type: String, default: null, select: false },
  hasLogo: { type: Boolean, default: false },
  contacts: { type: [BusinessContactSchema], default: [] },
  ownerUserId: { type: String, required: true },
  status: { type: String, enum: ["active", "suspended"], default: "active", index: true },
}, { timestamps: true })

export type BusinessWorkspaceDoc = {
  _id: Types.ObjectId
  name: string
  slug: string
  description: string
  category: string
  tags: string[]
  website: string
  contactEmail: string
  contactPhone: string
  city: string
  country: string
  bannerData?: Buffer
  bannerMime?: string | null
  hasBanner?: boolean
  logoUrl: string
  logoData?: Buffer
  logoMime?: string | null
  hasLogo?: boolean
  contacts: Array<{ _id: Types.ObjectId; name: string; title: string; email: string; phone: string }>
  ownerUserId: string
  status: "active" | "suspended"
  createdAt: Date
  updatedAt: Date
}

export const BusinessWorkspace = model<BusinessWorkspaceDoc>("BusinessWorkspace", BusinessWorkspaceSchema)
