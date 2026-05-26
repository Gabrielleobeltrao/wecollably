import { Request, Response, NextFunction } from "express"
import { fromNodeHeaders } from "better-auth/node"
import { User } from "../models/user.js"
import { auth } from "../lib/auth.js"

declare global {
  namespace Express {
    interface Request {
      user?: any
    }
  }
}

/**
 * Pega a sessão do better-auth (cookie httpOnly) e injeta o User completo
 * (do nosso schema Mongoose) em `req.user`. Mantém compatibilidade com o
 * resto do código que lê `req.user._id`, `req.user.role`, etc.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    })
    if (!session?.user) {
      return res.status(401).json({ error: "unauthorized" })
    }

    // BA usa `id` como string (UUID); o nosso User tem `_id` ObjectId mas
    // muitos dos docs antigos compartilham o mesmo _id como string. Tenta
    // ambos pra cobrir BA-criados (id) e migrados (email match).
    let user = await User.findOne({
      $or: [{ _id: session.user.id }, { email: session.user.email }],
    }).catch(() => null)

    if (!user) {
      // Sessão válida mas usuário sumiu do Mongo — desfaz a sessão e retorna 401
      return res.status(401).json({ error: "user_not_found" })
    }

    req.user = user
    return next()
  } catch (err: any) {
    console.error("[requireAuth] error:", err?.message || err)
    return res.status(401).json({ error: "unauthorized" })
  }
}

export function requireAdm(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "unauthorized" })
  if ((req.user as any).role !== "Adm") return res.status(403).json({ error: "forbidden" })
  next()
}
