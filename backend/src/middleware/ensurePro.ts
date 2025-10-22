// middlewares/ensurePro.ts
import { Request, Response, NextFunction } from "express"
import { User } from "../models/user"

export async function ensurePro(req: Request, res: Response, next: NextFunction) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).send("unauthorized")

  const user = await User.findById(authUser._id).lean()
  const plan = (user as any)?.plan || "free"

  if (plan !== "pro") {
    return res.status(403).json({
      error: "not_authorized",
      message: "Recurso disponível apenas no plano Pro.",
    })
  }

  next()
}