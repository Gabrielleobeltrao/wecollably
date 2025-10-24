import express, { Request, Response, NextFunction } from "express"
import helmet from "helmet"
import cors, { CorsOptions } from "cors"
import rateLimit from "express-rate-limit"
import path from "path"

import authRoutes from "./routes/auth.route.js"
import userRoutes from "./routes/user.route.js"
import googleRoutes from "./routes/google.routes.js"
import templateRoutes from "./routes/template.routes.js"
import brandRoutes from "./routes/brand.routes.js"
import stripeRouter from "./routes/stripe.route.js"
import activityRoutes from "./routes/activity.routes.js"

const app = express()
app.set("trust proxy", 1)
app.use(helmet({ crossOriginResourcePolicy: false }))

// Health
app.get("/health", (_req: Request, res: Response) => res.status(200).send("ok"))

// ==== CORS ====
const FRONT_ORIGINS = (process.env.CORS_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173")
  .split(",")
  .map(s => s.trim())
  .filter(Boolean)

const PROJECT_HOST = "wecollably.vercel.app" // domínio principal do front

const corsOptions: CorsOptions = {
  origin(origin, cb) {
    if (!origin) return cb(null, true) // curl/Postman

    try {
      const u = new URL(origin)
      const allowed =
        FRONT_ORIGINS.includes(origin) ||     // allowlist por ENV
        u.hostname === PROJECT_HOST ||        // produção principal
        u.hostname.endsWith(`.${PROJECT_HOST}`) // previews *.wecollably.vercel.app

      return cb(null, allowed) // não lançar erro → evita 500
    } catch {
      return cb(null, false)
    }
  },
  credentials: true,
  optionsSuccessStatus: 204, // garante 204 nos preflights
}
app.use(cors(corsOptions)) // não precisa app.options(...)

// Stripe (raw body) ANTES do express.json()
app.use(stripeRouter)

// JSON parser (depois do Stripe)
app.use(express.json())

// Rate limits
const loginLimiter = rateLimit({ windowMs: 60_000, max: 10, skip: (req: Request) => req.method === "OPTIONS" })
const forgotLimiter = rateLimit({ windowMs: 15 * 60_000, max: 20 })
const resetLimiter = rateLimit({ windowMs: 15 * 60_000, max: 40 })
app.use("/auth/login", loginLimiter)
app.use("/auth/forgot", forgotLimiter)
app.use("/auth/reset", resetLimiter)

// Static (ephemeral)
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")))

// Rotas
app.use("/auth", authRoutes)
app.use("/user", userRoutes)
app.use("/templates", templateRoutes)
app.use("/brands", brandRoutes)
app.use(googleRoutes)
app.use(activityRoutes)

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