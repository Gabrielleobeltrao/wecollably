// controllers/templates.ts
import { Request, Response } from "express"
import { Types } from "mongoose"
import { User } from "../models/user" // o model já deve ter `plan` e o método getTemplateLimit()

// Pega o userId que seu middleware de auth colocou no req
function getUserId(req: Request): string {
  const id =
    (req as any).userId ||
    (req as any).user?._id?.toString?.() ||
    (req as any).user?.id
  if (!id) throw new Error("Unauthorized")
  return String(id)
}

type TemplatePayload = {
  id?: string      // se vier, atualiza; se não vier, cria
  name: string
  title: string
  body: string     // HTML do editor
}

/**
 * POST /templates
 * - Se body NÃO tem id => cria novo template (verifica limite do plano)
 * - Se body TEM id     => atualiza template existente (404 se não achar)
 * Retorna: { user } (sanitizado pelo toJSON do schema)
 */
export async function upsertTemplate(req: Request, res: Response) {
  try {
    const userId = getUserId(req)
    const { id, name, title, body } = (req.body || {}) as Partial<TemplatePayload>

    if (!name || !title || !body) {
      return res.status(400).json({ error: "name, title e body são obrigatórios" })
    }

    const user = await User.findById(userId)
    if (!user) return res.status(404).json({ error: "User not found" })

    // CRIAR NOVO: checa limite do plano
    if (!id) {
      // método definido no model (`userSchema.methods.getTemplateLimit`)
      const limit =
        typeof (user as any).getTemplateLimit === "function"
          ? (user as any).getTemplateLimit()
          : 3 // fallback de segurança

      if (user.templates.length >= limit) {
        return res
          .status(403)
          .json({ error: "template_limit_reached", message: "Você atingiu o limite de templates do seu plano." })
      }

      const created = user.templates.create({ name, title, body })
      user.templates.push(created)
      await user.save()
      return res.status(200).json({ user: user.toJSON() })
    }

    // ATUALIZAR EXISTENTE (não consome limite)
    if (!Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: "id inválido" })
    }

    const existing = user.templates.id(id)
    if (!existing) {
      return res.status(404).json({ error: "Template não encontrado" })
    }

    existing.set({ name, title, body })
    await user.save()

    return res.status(200).json({ user: user.toJSON() })
  } catch (e: any) {
    const msg = e?.message === "Unauthorized" ? "Unauthorized" : "Internal error"
    return res.status(msg === "Unauthorized" ? 401 : 500).json({ error: msg })
  }
}

/**
 * DELETE /templates/:id
 * - Deleta template pelo id
 * Retorna: { user } (sanitizado) para atualizar o localStorage
 */
export async function deleteTemplate(req: Request, res: Response) {
  try {
    const userId = getUserId(req)
    const { id } = req.params

    if (!Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: "id inválido" })
    }

    const user = await User.findById(userId)
    if (!user) return res.status(404).json({ error: "User not found" })

    const t = user.templates.id(id)
    if (!t) return res.status(404).json({ error: "Template não encontrado" })

    t.deleteOne()
    await user.save()

    return res.status(200).json({ user: user.toJSON() })
  } catch (e: any) {
    const msg = e?.message === "Unauthorized" ? "Unauthorized" : "Internal error"
    return res.status(msg === "Unauthorized" ? 401 : 500).json({ error: msg })
  }
}