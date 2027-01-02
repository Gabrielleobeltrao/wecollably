import { Schema, model } from "mongoose"

const checklistSchema = new Schema({
  id: { type: String, required: true },
  title: { type: String, required: true, maxlength: 160 },
  dueDate: { type: String, default: null },
  completed: { type: Boolean, default: false },
}, { _id: false })

const itemSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  demoSeedKey: { type: String, default: null, select: false },
  type: { type: String, enum: ["task", "collaboration", "pr", "content", "payment", "event"], required: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  notes: { type: String, default: "", maxlength: 5000 },
  status: { type: String, required: true, maxlength: 32 },
  priority: { type: String, enum: ["low", "normal", "high"], default: null },
  brandId: { type: Schema.Types.ObjectId, ref: "Brand", default: null },
  brandName: { type: String, default: "", maxlength: 160 },
  conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", default: null },
  collaborationId: { type: Schema.Types.ObjectId, ref: "CreatorPlannerItem", default: null },
  dueDate: { type: String, default: null },
  startAt: { type: Date, default: null },
  endAt: { type: Date, default: null },
  timezone: { type: String, default: "" },
  eventKind: { type: String, enum: ["personal", "professional", ""], default: "" },
  checklist: { type: [checklistSchema], default: [] },
  modality: { type: String, default: "", maxlength: 32 },
  amountMinor: { type: Number, default: null },
  currency: { type: String, default: "", maxlength: 3 },
  product: { type: String, default: "", maxlength: 200 },
  trackingNumber: { type: String, default: "", maxlength: 120 },
  trackingUrl: { type: String, default: "", maxlength: 2048 },
  platform: { type: String, default: "", maxlength: 32 },
  format: { type: String, default: "", maxlength: 80 },
  publishedUrl: { type: String, default: "", maxlength: 2048 },
  publishedAt: { type: String, default: null },
  receivedAt: { type: String, default: null },
  paidAt: { type: String, default: null },
}, { timestamps: true, strict: true })

itemSchema.index({ userId: 1, dueDate: 1 })
itemSchema.index({ userId: 1, type: 1, status: 1 })
itemSchema.index({ userId: 1, collaborationId: 1 })

export const CreatorPlannerItem = model("CreatorPlannerItem", itemSchema)
