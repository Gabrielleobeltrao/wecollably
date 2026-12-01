import type { NextFunction, Request, Response } from "express"

export function isBusinessFeatureEnabled(): boolean {
  return process.env.BUSINESS_FEATURE_ENABLED === "true" || process.env.NODE_ENV !== "production"
}

export function requireBusinessFeature(_req: Request, res: Response, next: NextFunction) {
  if (!isBusinessFeatureEnabled()) return res.status(404).json({ error: "Not found" })
  return next()
}

export function requireBusinessSignup(_req: Request, res: Response, next: NextFunction) {
  if (!isBusinessFeatureEnabled() || process.env.BUSINESS_SIGNUP_ENABLED !== "true") {
    return res.status(404).json({ error: "Not found" })
  }
  return next()
}
