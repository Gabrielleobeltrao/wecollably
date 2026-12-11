import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiKnowledgeStepSchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  body: { type: String, required: true, trim: true, maxlength: 1200 },
  icon: { type: String, enum: ["help", "home", "profile", "brands", "inbox", "templates", "settings", "search", "email", "upload", "sparkles", "campaign"], default: "help" },
  path: { type: String, default: "", maxlength: 240 },
}, { _id: false })

const AiKnowledgeContentSchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 140 },
  kind: { type: String, enum: ["tutorial", "playbook"], required: true },
  topic: { type: String, required: true, trim: true, maxlength: 80 },
  audience: { type: String, enum: ["creator", "business", "both"], default: "creator" },
  language: { type: String, enum: ["pt", "en", "both"], default: "both" },
  tags: { type: [String], default: [], validate: [(items: string[]) => items.length <= 12, "ai_knowledge_too_many_tags"] },
  summary: { type: String, default: "", trim: true, maxlength: 700 },
  body: { type: String, required: true, trim: true, maxlength: 16000 },
  steps: { type: [AiKnowledgeStepSchema], default: [], validate: [(items: unknown[]) => items.length <= 12, "ai_knowledge_too_many_steps"] },
}, { _id: false, strict: true })

const AiKnowledgeDocumentSchema = new Schema({
  slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 180 },
  draft: { type: AiKnowledgeContentSchema, required: true },
  // The chat reads only this snapshot. Editing a published entry never changes
  // what creators see until an administrator explicitly publishes the draft.
  published: { type: AiKnowledgeContentSchema, default: null },
  publishedVersion: { type: Number, min: 0, default: 0 },
  publishedAt: { type: Date, default: null },
  archivedAt: { type: Date, default: null },
  embedding: { type: [Number], default: undefined, select: false },
  embeddingProvider: { type: String, default: null, maxlength: 40 },
  embeddingModel: { type: String, default: null, maxlength: 100 },
  embeddingDimensions: { type: Number, default: null, min: 1 },
  embeddedAt: { type: Date, default: null },
  createdByUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  updatedByUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  publishedByUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true })

AiKnowledgeDocumentSchema.index({ slug: 1 }, { unique: true })
AiKnowledgeDocumentSchema.index({ archivedAt: 1, "published.audience": 1, "published.kind": 1, "published.topic": 1 })

export type AiKnowledgeContent = InferSchemaType<typeof AiKnowledgeContentSchema>
export type AiKnowledgeDocumentDoc = InferSchemaType<typeof AiKnowledgeDocumentSchema> & { _id: Types.ObjectId }
export const AiKnowledgeDocument = model<AiKnowledgeDocumentDoc>("AiKnowledgeDocument", AiKnowledgeDocumentSchema)
