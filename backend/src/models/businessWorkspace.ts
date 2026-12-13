import { model, Schema, Types } from "mongoose"
import { BRAND_DESCRIPTION_MAX_LENGTH } from "../lib/brandDescription.js"

export const BUSINESS_CATEGORIES = [
  "Beauty & Personal Care",
  "Fashion & Apparel",
  "Food & Beverage",
  "Health & Wellness",
  "Home & Lifestyle",
  "Travel & Hospitality",
  "Technology",
  "Entertainment",
  "Retail & E-commerce",
  "Other",
] as const

const BusinessContactSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  title: { type: String, default: "", trim: true, maxlength: 120 },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  phone: { type: String, default: "", trim: true, maxlength: 40 },
  visible: { type: Boolean, default: true },
}, { timestamps: true })

const BusinessWorkspaceSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  slug: { type: String, required: true, lowercase: true, trim: true, unique: true },
  description: { type: String, default: "", trim: true, maxlength: BRAND_DESCRIPTION_MAX_LENGTH },
  // Keep `category` as the primary category for older integrations; new profiles choose two.
  category: { type: String, default: "Other", trim: true, maxlength: 80 },
  categories: { type: [String], default: [] },
  tags: { type: [String], default: [] },
  website: { type: String, default: "", trim: true, maxlength: 500 },
  directoryVisible: { type: Boolean, default: true, index: true },
  contactEmail: { type: String, default: "", lowercase: true, trim: true, maxlength: 254 },
  contactEmailVisible: { type: Boolean, default: true },
  contactPhone: { type: String, default: "", trim: true, maxlength: 40 },
  city: { type: String, default: "", trim: true, maxlength: 100 },
  country: { type: String, default: "", trim: true, maxlength: 100 },
  bannerData: { type: Buffer, default: undefined, select: false },
  bannerMime: { type: String, default: null, select: false },
  hasBanner: { type: Boolean, default: false },
  cardBannerData: { type: Buffer, default: undefined, select: false },
  cardBannerMime: { type: String, default: null, select: false },
  hasCardBanner: { type: Boolean, default: false },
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
  categories: string[]
  tags: string[]
  website: string
  directoryVisible: boolean
  contactEmail: string
  contactEmailVisible: boolean
  contactPhone: string
  city: string
  country: string
  bannerData?: Buffer
  bannerMime?: string | null
  hasBanner?: boolean
  cardBannerData?: Buffer
  cardBannerMime?: string | null
  hasCardBanner?: boolean
  logoUrl: string
  logoData?: Buffer
  logoMime?: string | null
  hasLogo?: boolean
  contacts: Array<{ _id: Types.ObjectId; name: string; title: string; email: string; phone: string; visible: boolean }>
  ownerUserId: string
  status: "active" | "suspended"
  createdAt: Date
  updatedAt: Date
}

export const BusinessWorkspace = model<BusinessWorkspaceDoc>("BusinessWorkspace", BusinessWorkspaceSchema)
