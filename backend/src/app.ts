import express from "express"
import helmet from "helmet"
import cors from "cors"
import rateLimit from "express-rate-limit"
import path from "path"

import authRoutes from "./routes/auth.route"
import userRoutes from "./routes/user.route"
import googleRoutes from "./routes/google.routes"
import templateRoutes from "./routes/template.routes"
import brandRoutes from "./routes/brand.routes"
import stripeRouter from "./routes/stripe.route"
import activityRoutes from "./routes/activity.routes"

const app = express()

// Se estiver atrás de proxy (Render/Heroku/Nginx), habilite:
app.set("trust proxy", 1)

// Segurança básica
app.use(helmet({ crossOriginResourcePolicy: false })) // permite carregar o SVG publicamente

// CORS (use env para incluir prod)
const FRONT_ORIGINS = (process.env.CORS_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173")
  .split(",")
  .map(s => s.trim())
app.use(
  cors({
    origin: FRONT_ORIGINS,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  })
)

/**
 * ⚠️ Stripe antes do express.json() (usa body RAW)
 */
app.use(stripeRouter)

// JSON parser (depois do stripeRouter)
app.use(express.json())

// Rate limits
const loginLimiter = rateLimit({ windowMs: 60_000, max: 10, skip: (req) => req.method === "OPTIONS" })
const forgotLimiter = rateLimit({ windowMs: 15 * 60_000, max: 20 }) // 20 req / 15 min por IP
const resetLimiter = rateLimit({ windowMs: 15 * 60_000, max: 40 })  // um pouco mais frouxo

app.use("/auth/login", loginLimiter)
app.use("/auth/forgot", forgotLimiter)
app.use("/auth/reset", resetLimiter)

// Arquivos estáticos de upload (se você usa uploads)
app.use(
  "/uploads",
  express.static(path.join(process.cwd(), "uploads"), {
    maxAge: "7d",
    immutable: true,
  })
)

// Demais rotas da aplicação
app.use("/auth", authRoutes)
app.use("/user", userRoutes)
app.use("/templates", templateRoutes)
app.use("/brands", brandRoutes)
app.use(googleRoutes)
app.use(activityRoutes)

// 404 handler
app.use((_req, res) => res.status(404).json({ error: "Not found" }))

// Error handler
app.use((err: any, _req: any, res: any, _next: any) => {
  console.error(err)
  const status = err.status || 500
  const message = err.message || "Server error"
  return res.status(status).json({ error: message })
})

export default app