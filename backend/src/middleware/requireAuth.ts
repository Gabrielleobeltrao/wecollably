import { Request, Response, NextFunction } from "express"
import jwt from "jsonwebtoken"
import { User } from "../models/user"

declare global {
    namespace Express {
      interface Request {
        user?: any
      }
    }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
    const header = req.headers.authorization
    if (!header?.startsWith("Bearer ")) {
        return res.status(401).json({ error: "Token ausente" })
    }
    const token = header.slice(7)

    try {
        const payload = jwt.verify(token, process.env.JWT_SECRET as string) as { sub: string }
        const user = await User.findById(payload.sub).lean()
        if (!user) {
            return res.status(401).json({ error: "User not found" });
        }

        req.user = user
        return next()
    } catch {
    return res.status(401).json({ error: "Token inválido ou expirado" })
    }
}

export function requireAdm(req: Request, res: Response, next: NextFunction) {
    if (!req.user) return res.status(401).json({ error: "unauthorized" })
    if (req.user.role !== "Adm") return res.status(403).json({ error: "forbidden" })
    next()
}