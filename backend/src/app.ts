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

import { Router } from "express";

function wrapRegister(target: any, label: string) {
  const methods = ["get","post","put","patch","delete","options","all","use"];
  for (const m of methods) {
    const orig = target[m];
    if (typeof orig !== "function") continue;
    target[m] = function (...args: any[]) {
      const pathArg = typeof args[0] === "string" ? args[0] : "(no-path)";
      try {
        console.log(`🛣  ${label}.${m.toUpperCase()} ->`, pathArg);
        return orig.apply(this, args);
      } catch (e: any) {
        console.error(`❌ Falhou ao registrar ${label}.${m.toUpperCase()}`, pathArg, "-", e?.message);
        throw e;
      }
    };
  }
}
wrapRegister(app as any, "app");
wrapRegister((Router as any).prototype, "router");

// Render/Heroku → proxy confiável
app.set("trust proxy", 1)

// Segurança básica
app.use(helmet({ crossOriginResourcePolicy: false }))

// Rota de saúde (Render usa pra checar status)
app.get("/health", (_req: Request, res: Response) => res.status(200).send("ok"))

// ==== CORS ====
const FRONT_ORIGINS = (process.env.CORS_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173")
  .split(",")
  .map(s => s.trim())
  .filter(Boolean)

const corsOptions: CorsOptions = {
  origin(origin, cb) {
    if (!origin || FRONT_ORIGINS.includes(origin)) return cb(null, true)
    return cb(new Error("Not allowed by CORS"))
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true,
}
app.use(cors(corsOptions))

// Stripe → precisa do body cru antes do express.json()
app.use(stripeRouter)

// JSON parser (depois do Stripe)
app.use(express.json())

// === Rate limits ===
const loginLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
  skip: (req: Request) => req.method === "OPTIONS",
})
const forgotLimiter = rateLimit({ windowMs: 15 * 60_000, max: 20 })
const resetLimiter = rateLimit({ windowMs: 15 * 60_000, max: 40 })
app.use("/auth/login", loginLimiter)
app.use("/auth/forgot", forgotLimiter)
app.use("/auth/reset", resetLimiter)

// === Uploads (Render: disco é efêmero, só p/ temporário) ===
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")))

// === Rotas da aplicação ===
app.use("/auth", authRoutes)
app.use("/user", userRoutes)
app.use("/templates", templateRoutes)
app.use("/brands", brandRoutes)
app.use(googleRoutes)
app.use(activityRoutes)

// 404 handler
app.use((_req: Request, res: Response) => res.status(404).json({ error: "Not found" }))

// Error handler
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err)
  const status = err?.status || 500
  const message = err?.message || "Server error"
  return res.status(status).json({ error: message })
})

export default app