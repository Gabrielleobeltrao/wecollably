import { Request, Response } from "express"
import mongoose from "mongoose"
import { AiKnowledgeDocument } from "../models/aiKnowledgeDocument.js"
import { AI_PLATFORM_GUARDRAILS, embedAiKnowledgeContent } from "../services/aiPlatformKnowledge.js"
import { isVoyageConfigured } from "../services/voyageEmbeddings.js"

const KNOWLEDGE_ICONS = new Set(["help", "home", "profile", "brands", "inbox", "templates", "settings", "search", "email", "upload", "sparkles", "campaign"])
const KNOWLEDGE_AUDIENCES = new Set(["creator", "business", "both"])
const KNOWLEDGE_LANGUAGES = new Set(["pt", "en", "both"])
const KNOWLEDGE_KINDS = new Set(["tutorial", "playbook"])

function adminUserId(req: Request) { return String((req.user as any)?._id || "") }

function cleanTags(value: unknown) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((item) => String(item || "").trim().replace(/\s+/g, " ")).filter(Boolean))].slice(0, 12).map((tag) => tag.slice(0, 40))
}

function normalizeContent(input: any) {
  const title = String(input?.title || "").trim().replace(/\s+/g, " ")
  const kind = String(input?.kind || "")
  const topic = String(input?.topic || "").trim().replace(/\s+/g, " ")
  const audience = String(input?.audience || "creator")
  const language = String(input?.language || "both")
  const summary = String(input?.summary || "").trim()
  const body = String(input?.body || "").trim()
  if (!title || title.length > 140) throw new Error("ai_knowledge_title_invalid")
  if (!KNOWLEDGE_KINDS.has(kind)) throw new Error("ai_knowledge_kind_invalid")
  if (!topic || topic.length > 80) throw new Error("ai_knowledge_topic_invalid")
  if (!KNOWLEDGE_AUDIENCES.has(audience)) throw new Error("ai_knowledge_audience_invalid")
  if (!KNOWLEDGE_LANGUAGES.has(language)) throw new Error("ai_knowledge_language_invalid")
  if (summary.length > 700 || body.length > 16000) throw new Error("ai_knowledge_content_too_long")
  if (!body) throw new Error("ai_knowledge_body_required")
  const rawSteps = Array.isArray(input?.steps) ? input.steps : []
  if (rawSteps.length > 12) throw new Error("ai_knowledge_too_many_steps")
  const steps = rawSteps.map((item: any) => {
    const stepTitle = String(item?.title || "").trim().replace(/\s+/g, " ")
    const stepBody = String(item?.body || "").trim()
    const icon = KNOWLEDGE_ICONS.has(String(item?.icon || "")) ? String(item.icon) : "help"
    const path = String(item?.path || "").trim()
    if (!stepTitle || !stepBody || stepTitle.length > 120 || stepBody.length > 1200) throw new Error("ai_knowledge_step_invalid")
    if (path && (!path.startsWith("/") || path.startsWith("//") || /[\r\n]/.test(path) || path.length > 240)) throw new Error("ai_knowledge_step_path_invalid")
    return { title: stepTitle, body: stepBody, icon, path }
  })
  if (kind === "tutorial" && !steps.length) throw new Error("ai_knowledge_tutorial_steps_required")
  return { title, kind, topic, audience, language, tags: cleanTags(input?.tags), summary, body, steps }
}

function safeContent(value: any) {
  if (!value) return null
  const content = value.toObject ? value.toObject() : value
  return {
    title: String(content.title || ""), kind: content.kind, topic: String(content.topic || "General"),
    audience: content.audience || "creator", language: content.language || "both",
    tags: Array.isArray(content.tags) ? content.tags.map(String) : [], summary: String(content.summary || ""), body: String(content.body || ""),
    steps: Array.isArray(content.steps) ? content.steps.map((step: any) => ({ title: String(step.title || ""), body: String(step.body || ""), icon: String(step.icon || "help"), path: String(step.path || "") })) : [],
  }
}

function samePublishedContent(draft: any, published: any) {
  return JSON.stringify(safeContent(draft)) === JSON.stringify(safeContent(published))
}

function serializeKnowledge(doc: any) {
  const archived = Boolean(doc.archivedAt)
  const draft = safeContent(doc.draft)
  const published = safeContent(doc.published)
  const status = archived ? "archived" : !published ? "draft" : samePublishedContent(draft, published) ? "published" : "draft_update"
  return {
    id: String(doc._id), slug: String(doc.slug || ""), draft, published,
    status, publishedVersion: Number(doc.publishedVersion || 0),
    publishedAt: doc.publishedAt ? new Date(doc.publishedAt).toISOString() : null,
    updatedAt: new Date(doc.updatedAt || doc.createdAt || Date.now()).toISOString(),
    createdAt: new Date(doc.createdAt || Date.now()).toISOString(),
    createdByUserId: String(doc.createdByUserId || ""), updatedByUserId: String(doc.updatedByUserId || ""), publishedByUserId: doc.publishedByUserId ? String(doc.publishedByUserId) : null,
    embedded: Number(doc.embeddingDimensions || 0) > 0,
  }
}

function slugify(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 140) || "knowledge"
}

function handleKnowledgeError(res: Response, error: any) {
  const code = String(error?.message || "")
  if (code.startsWith("ai_knowledge_")) return res.status(400).json({ error: code })
  throw error
}

export async function listAdminAiKnowledge(_req: Request, res: Response) {
  const documents: any[] = await AiKnowledgeDocument.find().sort({ updatedAt: -1, createdAt: -1 }).select("slug draft published publishedVersion publishedAt archivedAt createdAt updatedAt createdByUserId updatedByUserId publishedByUserId embeddingDimensions").lean()
  return res.json({
    documents: documents.map(serializeKnowledge),
    guardrails: AI_PLATFORM_GUARDRAILS,
    semanticConfigured: isVoyageConfigured(),
  })
}

export async function createAdminAiKnowledge(req: Request, res: Response) {
  let draft: any
  try { draft = normalizeContent(req.body) } catch (error) { return handleKnowledgeError(res, error) }
  const userId = adminUserId(req)
  if (!mongoose.isValidObjectId(userId)) return res.status(401).json({ error: "unauthorized" })
  const slug = `${slugify(draft.title)}-${new mongoose.Types.ObjectId().toString().slice(-6)}`
  const document = await AiKnowledgeDocument.create({ slug, draft, createdByUserId: new mongoose.Types.ObjectId(userId), updatedByUserId: new mongoose.Types.ObjectId(userId) })
  return res.status(201).json({ document: serializeKnowledge(document) })
}

export async function updateAdminAiKnowledge(req: Request, res: Response) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "ai_knowledge_id_invalid" })
  let draft: any
  try { draft = normalizeContent(req.body) } catch (error) { return handleKnowledgeError(res, error) }
  const userId = adminUserId(req)
  const document: any = await AiKnowledgeDocument.findOneAndUpdate(
    { _id: req.params.id, archivedAt: null },
    { $set: { draft, updatedByUserId: new mongoose.Types.ObjectId(userId) } },
    { new: true, runValidators: true },
  )
  if (!document) return res.status(404).json({ error: "ai_knowledge_not_found" })
  return res.json({ document: serializeKnowledge(document) })
}

export async function publishAdminAiKnowledge(req: Request, res: Response) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "ai_knowledge_id_invalid" })
  const document: any = await AiKnowledgeDocument.findOne({ _id: req.params.id, archivedAt: null })
  if (!document) return res.status(404).json({ error: "ai_knowledge_not_found" })
  if (!document.draft?.title || !document.draft?.body) return res.status(400).json({ error: "ai_knowledge_draft_incomplete" })
  const snapshot = safeContent(document.draft)
  // Published knowledge is shared platform content; its vector cost is a
  // platform expense, not a debit to the administrator's creator allowance.
  const embedded = await embedAiKnowledgeContent(snapshot)
  document.published = snapshot
  document.publishedVersion = Number(document.publishedVersion || 0) + 1
  document.publishedAt = new Date()
  document.publishedByUserId = new mongoose.Types.ObjectId(adminUserId(req))
  document.updatedByUserId = new mongoose.Types.ObjectId(adminUserId(req))
  document.embedding = embedded.vector || undefined
  document.embeddingProvider = embedded.vector ? "voyage" : null
  document.embeddingModel = embedded.model
  document.embeddingDimensions = embedded.dimensions
  document.embeddedAt = embedded.vector ? new Date() : null
  await document.save()
  return res.json({ document: serializeKnowledge(document), embedded: Boolean(embedded.vector) })
}

export async function unpublishAdminAiKnowledge(req: Request, res: Response) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "ai_knowledge_id_invalid" })
  const document: any = await AiKnowledgeDocument.findOne({ _id: req.params.id, archivedAt: null })
  if (!document) return res.status(404).json({ error: "ai_knowledge_not_found" })
  document.published = null
  document.publishedAt = null
  document.publishedByUserId = null
  document.embedding = undefined
  document.embeddingProvider = null
  document.embeddingModel = null
  document.embeddingDimensions = null
  document.embeddedAt = null
  document.updatedByUserId = new mongoose.Types.ObjectId(adminUserId(req))
  await document.save()
  return res.json({ document: serializeKnowledge(document) })
}

export async function deleteAdminAiKnowledge(req: Request, res: Response) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "ai_knowledge_id_invalid" })
  const document = await AiKnowledgeDocument.findOneAndDelete({ _id: req.params.id })
  if (!document) return res.status(404).json({ error: "ai_knowledge_not_found" })
  return res.json({ ok: true })
}
