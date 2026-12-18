import { model, Schema, Types } from "mongoose"

const EmailFormFieldSchema = new Schema({
  id: { type: String, required: true },
  label: { type: String, required: true, trim: true, maxlength: 120 },
  type: { type: String, enum: ["text", "email", "number", "textarea", "select", "checkbox"], required: true },
  required: { type: Boolean, default: false },
  options: { type: [String], default: [] },
}, { _id: false })

const EmailFormSchema = new Schema({
  scope: { type: String, enum: ["admin", "business"], required: true, index: true },
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", default: null, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: "", trim: true, maxlength: 500 },
  fields: { type: [EmailFormFieldSchema], default: [] },
  isActive: { type: Boolean, default: true, index: true },
  isDeleted: { type: Boolean, default: false, index: true },
  createdBy: { type: String, default: null },
}, { timestamps: true, collection: "emailForms" })
EmailFormSchema.index({ scope: 1, workspaceId: 1, updatedAt: -1 })

const EmailFormResponseSchema = new Schema({
  formId: { type: Schema.Types.ObjectId, ref: "EmailForm", required: true, index: true },
  formName: { type: String, default: "" },
  fieldsSnapshot: { type: [EmailFormFieldSchema], default: [] },
  scope: { type: String, enum: ["admin", "business"], required: true, index: true },
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", default: null, index: true },
  recipientEmail: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  recipientName: { type: String, default: "", trim: true, maxlength: 120 },
  subject: { type: String, default: "", trim: true, maxlength: 250 },
  conversationId: { type: Schema.Types.ObjectId, ref: "BusinessConversation", default: null, index: true },
  adminThreadId: { type: String, default: null, index: true },
  tokenHash: { type: String, required: true, unique: true, index: true },
  expiresAt: { type: Date, required: true, index: true },
  deliveryStatus: { type: String, enum: ["pending", "sent", "failed"], default: "pending", index: true },
  firstViewedAt: { type: Date, default: null, index: true },
  viewCount: { type: Number, default: 0 },
  submittedAt: { type: Date, default: null, index: true },
  answers: { type: Schema.Types.Mixed, default: null },
}, { timestamps: true, collection: "emailFormResponses" })
EmailFormResponseSchema.index({ scope: 1, workspaceId: 1, createdAt: -1 })

export type EmailFormField = { id: string; label: string; type: "text" | "email" | "number" | "textarea" | "select" | "checkbox"; required: boolean; options: string[] }
export type EmailFormDoc = { _id: Types.ObjectId; scope: "admin" | "business"; workspaceId: Types.ObjectId | null; name: string; description: string; fields: EmailFormField[]; isActive: boolean; createdBy: string | null }
export const EmailForm = model<EmailFormDoc>("EmailForm", EmailFormSchema)
export const EmailFormResponse = model("EmailFormResponse", EmailFormResponseSchema)
