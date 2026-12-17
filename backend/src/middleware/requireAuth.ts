import { Request, Response, NextFunction } from "express"
import { fromNodeHeaders } from "better-auth/node"
import { User } from "../models/user.js"
import { ensurePlatformEmailUsername } from "../lib/username.js"
import { ensureCreatorPublicProfileSlug } from "../lib/creatorProfile.js"
import { isCreatorWorkspaceAccount } from "../services/creatorPlanEntitlement.js"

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
type SessionResolver = (headers: Headers) => Promise<{ user?: any } | null>

export function createRequireAuth(resolveSession: SessionResolver) {
  return async function requireResolvedAuth(req: Request, res: Response, next: NextFunction) {
    try {
      const session = await resolveSession(fromNodeHeaders(req.headers))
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

      // Corrige creators antigos que foram criados antes da geração automática
      // do username. Sem o valor persistido, o remetente existe mas as respostas
      // não podem ser roteadas de volta para a inbox correta.
      if (isCreatorWorkspaceAccount(user) && !user.username) {
        try {
          user.username = await ensurePlatformEmailUsername(user)
        } catch (err: any) {
          console.error("[requireAuth] could not provision creator platform email:", err?.message || err)
          return res.status(503).json({ error: "platform_email_setup_failed" })
        }
      }

      // A creator profile always exists, including before the creator adds any
      // public content. Generate its shareable URL automatically on first auth.
      if (isCreatorWorkspaceAccount(user) && !user.publicProfile?.slug) {
        try {
          await ensureCreatorPublicProfileSlug(user)
        } catch (err: any) {
          // A profile URL issue should not block access to the rest of the app.
          console.error("[requireAuth] could not provision creator profile URL:", err?.message || err)
        }
      }

      req.user = user
      return next()
    } catch (err: any) {
      console.error("[requireAuth] error:", err?.message || err)
      return res.status(401).json({ error: "unauthorized" })
    }
  }
}

let productionSessionResolver: Promise<SessionResolver> | null = null

export const requireAuth = createRequireAuth(async (headers) => {
  productionSessionResolver ||= import("../lib/auth.js").then(({ auth }) =>
    async (incomingHeaders: Headers) => await auth.api.getSession({ headers: incomingHeaders }) as any,
  )
  return (await productionSessionResolver)(headers)
})

export function requireAdm(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "unauthorized" })
  if ((req.user as any).role !== "Adm") return res.status(403).json({ error: "forbidden" })
  next()
}
