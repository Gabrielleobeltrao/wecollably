import express, { Request, Response, NextFunction } from "express"
import helmet from "helmet"
import cors, { CorsOptions } from "cors"
import rateLimit from "express-rate-limit"
import path from "path"
import { toNodeHandler } from "better-auth/node"

import { auth } from "./lib/auth.js"
import userRoutes from "./routes/user.route.js"
import templateRoutes from "./routes/template.routes.js"
import brandRoutes from "./routes/brand.routes.js"
import stripeRouter from "./routes/stripe.route.js"
import supportRoutes from "./routes/support.routes.js"
import replyWebhookRoutes from "./routes/replyWebhook.routes.js"
import outreachRoutes from "./routes/outreach.routes.js"
import inboxRoutes from "./routes/inbox.routes.js"
import adminRoutes from "./routes/admin.routes.js"
import socialRoutes from "./routes/social.routes.js"
import marketingRoutes from "./routes/marketing.routes.js"
import affiliateRoutes from "./routes/affiliate.routes.js"
import businessRoutes from "./routes/business.routes.js"
import aiTeamRoutes from "./routes/aiTeam.routes.js"
import talentRoutes from "./routes/talent.routes.js"
import creatorPlannerRoutes from "./routes/creatorPlanner.routes.js"
import { trackOpen, trackClick } from "./controllers/tracking.controller.js"
import { getRuntimeIdentity } from "./services/runtimeIdentity.js"

const app = express()
app.set("trust proxy", 1)
app.use(helmet({ crossOriginResourcePolicy: false }))

// Health
app.get("/health", (_req: Request, res: Response) => res.status(200).send("ok"))
app.get("/health/runtime", (_req: Request, res: Response) => res.status(200).json({ status: "ok", ...getRuntimeIdentity() }))

// Open-tracking pixel — público, sem auth, retorna gif transparente 1x1.
// Roteado ANTES dos middlewares de auth/json pra ser o mais leve possível.
app.get("/t/open.gif", trackOpen)
// Click-tracking — público, 302 pro destino real (param ?u=base64url(target)).
app.get("/t/click", trackClick)

// ==== CORS ====
const FRONT_ORIGINS = (process.env.CORS_ORIGIN || "http://localhost:5173,http://127.0.0.1:5173")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)

const corsOptions: CorsOptions = {
  origin(origin: string | undefined, cb) {
    // Permite requisições sem header Origin (Postman, curl, healthchecks)
    if (!origin) return cb(null, true)

    try {
      const allowed = FRONT_ORIGINS.includes(origin)
      return cb(null, allowed)
    } catch {
      return cb(null, false)
    }
  },
  credentials: true,
  optionsSuccessStatus: 204, // evita erro em preflight
}

app.use(cors(corsOptions))

// Rate limit em /api/auth/* (defesa adicional ao limiter interno do BA).
// Tem que vir ANTES do handler do BA pra interceptar antes dele processar.
const authLimiter = rateLimit({ windowMs: 60_000, max: 30, skip: (req: Request) => req.method === "OPTIONS" })
app.use("/api/auth", authLimiter)

// ==== Better-Auth handler ====
// IMPORTANTE: tem que ser montado ANTES do express.json() — ele parseia o body próprio.
// Cobre /api/auth/sign-up, /sign-in, /sign-out, /reset-password, /verify-email etc.
app.all("/api/auth/*splat", toNodeHandler(auth))

// Stripe (raw body) ANTES do express.json()
app.use(stripeRouter)

// JSON parser (depois do Stripe e do better-auth) — 40MB accommodates the
// 25MB binary attachment limit after base64 encoding, plus message content.
app.use(express.json({
  limit: "40mb",
  // Resend/Svix assina os bytes originais do payload. Guardamos o body bruto
  // só nesse endpoint para validar a assinatura sem afetar os outros handlers.
  verify: (req, _res, buf) => {
    if (String((req as any).url || "").split("?")[0] === "/webhooks/resend-events") {
      ;(req as any).rawBody = buf.toString("utf8")
    }
  },
}))

// Rotas
app.use("/user", userRoutes)
app.use("/templates", templateRoutes)
app.use("/brands", brandRoutes)
app.use(supportRoutes)
app.use(replyWebhookRoutes)
app.use(outreachRoutes)
app.use(inboxRoutes)
app.use(adminRoutes)
app.use(socialRoutes)
app.use(marketingRoutes)
app.use(affiliateRoutes)
app.use(talentRoutes)
app.use(businessRoutes)
app.use("/ai-team", aiTeamRoutes)
app.use("/creator/planner", creatorPlannerRoutes)

// 404
app.use((_req: Request, res: Response) => res.status(404).json({ error: "Not found" }))

// Error handler
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err)
  const status = err?.status || 500
  const message = err?.message || "Server error"
  return res.status(status).json({ error: message })
})

export default app
