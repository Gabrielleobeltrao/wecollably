import { Request, Response } from "express"
import { Types } from "mongoose"
import { User } from "../models/user.js"

function getUserId(req: Request): string {
  const id =
    (req as any).userId ||
    (req as any).user?._id?.toString?.() ||
    (req as any).user?.id
  if (!id) throw new Error("Unauthorized")
  return String(id)
}

type TemplateAttachmentPayload = {
  filename: string
  contentType?: string
  content: string  // base64
  size?: number
}

type TemplatePayload = {
  id?: string
  name: string
  title: string
  body: string
  type?: "initial" | "followup"
  attachments?: TemplateAttachmentPayload[]
}

const MAX_TPL_ATTACHMENTS  = 5
const MAX_TPL_ATTACH_BYTES = 10 * 1024 * 1024

function sanitizeTplAttachments(raw: unknown): TemplateAttachmentPayload[] {
  if (!Array.isArray(raw)) return []
  const out: TemplateAttachmentPayload[] = []
  let total = 0
  for (const a of raw.slice(0, MAX_TPL_ATTACHMENTS)) {
    if (!a || typeof a !== "object") continue
    const filename = String((a as any).filename || "").trim().slice(0, 200)
    const content  = String((a as any).content || "")
    const contentType = (a as any).contentType ? String((a as any).contentType).slice(0, 120) : undefined
    const size = Number((a as any).size) || Math.floor(content.length * 0.75)
    if (!filename || !content) continue
    total += size
    if (total > MAX_TPL_ATTACH_BYTES) break
    out.push({ filename, content, contentType, size })
  }
  return out
}

export async function upsertTemplate(req: Request, res: Response) {
  try {
    const userId = getUserId(req)
    const { id, name, title, body, type, attachments } = (req.body || {}) as Partial<TemplatePayload>

    // Subject (title) é obrigatório só pra initial. Follow-ups vão na mesma
    // thread do envio inicial — sem subject novo.
    const tplType: "initial" | "followup" = type === "followup" ? "followup" : "initial"
    if (!name || !body) {
      return res.status(400).json({ error: "name e body são obrigatórios" })
    }
    if (tplType === "initial" && !title) {
      return res.status(400).json({ error: "subject (title) é obrigatório pra templates initial" })
    }

    const cleanAttachments = sanitizeTplAttachments(attachments)

    const user = await User.findById(userId)
    if (!user) return res.status(404).json({ error: "User not found" })

    if (!id) {
      const limit =
        typeof (user as any).getTemplateLimit === "function"
          ? (user as any).getTemplateLimit()
          : 3

      if (user.templates.length >= limit) {
        return res
          .status(403)
          .json({ error: "template_limit_reached", message: "Você atingiu o limite de templates do seu plano." })
      }

      const created = user.templates.create({ name, title: title || "", body, type: tplType, attachments: cleanAttachments })
      user.templates.push(created)
      await user.save()
      return res.status(200).json({ user: (user as any).toJSON() })
    }

    if (!Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: "id inválido" })
    }

    const existing = (user as any).templates.id(id)
    if (!existing) {
      return res.status(404).json({ error: "Template não encontrado" })
    }

    existing.set({ name, title: title || "", body, type: tplType, attachments: cleanAttachments })
    await user.save()

    return res.status(200).json({ user: (user as any).toJSON() })
  } catch (e: any) {
    const msg = e?.message === "Unauthorized" ? "Unauthorized" : "Internal error"
    return res.status(msg === "Unauthorized" ? 401 : 500).json({ error: msg })
  }
}

export async function deleteTemplate(req: Request, res: Response) {
  try {
    const userId = getUserId(req)
    const { id } = req.params

    if (!Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: "id inválido" })
    }

    const user = await User.findById(userId)
    if (!user) return res.status(404).json({ error: "User not found" })

    const t = (user as any).templates.id(id)
    if (!t) return res.status(404).json({ error: "Template não encontrado" })

    t.deleteOne()
    await user.save()

    return res.status(200).json({ user: (user as any).toJSON() })
  } catch (e: any) {
    const msg = e?.message === "Unauthorized" ? "Unauthorized" : "Internal error"
    return res.status(msg === "Unauthorized" ? 401 : 500).json({ error: msg })
  }
}