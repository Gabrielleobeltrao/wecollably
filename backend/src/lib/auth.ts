import { betterAuth } from "better-auth"
import { mongodbAdapter } from "@better-auth/mongo-adapter"
import { MongoClient } from "mongodb"
import { sendSystemEmail } from "../services/mailer/system.js"
import { renderSystemTriggerHtml } from "../services/systemEmailTriggers.js"

// Reusa o mesmo cluster Mongo da app. Pega o nome do DB direto do path da URI.
// Native driver auto-conecta na primeira operação; passamos o `client` pra que
// transactions possam ser usadas pelo adapter quando o cluster suportar replica set.
const MONGO_URI = (process.env.MONGO_URI || "").trim()
if (!MONGO_URI) throw new Error("MONGO_URI not configured")

const client = new MongoClient(MONGO_URI)
const db = client.db() // db do path da URI (.../wecollably_dev)

const FRONT_BASE = (process.env.FRONT_BASE_URL || "http://localhost:5180").replace(/\/+$/, "")
const APP_BASE   = (process.env.APP_BASE_URL   || "http://localhost:8181").replace(/\/+$/, "")
const isProd = process.env.NODE_ENV === "production"

/**
 * Reescreve a query `callbackURL` no link gerado pelo Better Auth pra apontar
 * pro frontend. Sem isso, BA usa `${baseURL}/` (backend) como redirect padrão
 * depois de verificar — usuário cai num JSON do healthcheck.
 */
function forceCallbackURL(url: string, callbackURL: string): string {
  try {
    const u = new URL(url)
    u.searchParams.set("callbackURL", callbackURL)
    return u.toString()
  } catch {
    // Se o url vier malformado, retorna como veio (BA falha por conta)
    return url
  }
}

export const auth = betterAuth({
  database: mongodbAdapter(db, {
    client,
    usePlural: true, // usa `users` (coleção que já temos) em vez de `user`
    // O cluster Atlas é replica set então transactions funcionam por padrão.
  }),
  secret: process.env.BETTER_AUTH_SECRET!,
  baseURL: APP_BASE,
  // Origens permitidas a chamar a API do BA (frontend Vercel + localhost).
  trustedOrigins: [
    FRONT_BASE,
    "http://localhost:5180",
    "http://127.0.0.1:5180",
    ...(process.env.CORS_ORIGIN || "")
      .split(",")
      .map(s => s.trim())
      .filter(Boolean),
  ],

  // ===== Email + senha =====
  emailAndPassword: {
    enabled: true,
    // Login não exige email verificado — banner no /HomeCreator pede para o usuário verificar.
    requireEmailVerification: false,
    minPasswordLength: 8,
    sendResetPassword: async ({ user, url }) => {
      const linkUrl = forceCallbackURL(url, `${FRONT_BASE}/login`)
      const { subject, html } = await renderSystemTriggerHtml("system_password_reset", {
        resetUrl:  linkUrl,
        firstName: (user as any).firstName || (user as any).name || "",
        email:     user.email,
      })
      await sendSystemEmail(user.email, subject, html)
    },
    resetPasswordTokenExpiresIn: 30 * 60, // 30min
  },

  // ===== Email verification =====
  emailVerification: {
    sendVerificationEmail: async ({ user, url }) => {
      // BA por default redireciona pra `${baseURL}/` (backend) depois de
      // verificar — cai no JSON do healthcheck. Força callbackURL pro front.
      const linkUrl = forceCallbackURL(url, `${FRONT_BASE}/HomeCreator`)
      const { subject, html } = await renderSystemTriggerHtml("system_email_verify", {
        verifyUrl: linkUrl,
        firstName: (user as any).firstName || (user as any).name || "",
        email:     user.email,
      })
      await sendSystemEmail(user.email, subject, html)
    },
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    expiresIn: 60 * 60 * 24, // 24h
  },

  // ===== Cookies (cross-domain em prod, lax em dev) =====
  advanced: {
    defaultCookieAttributes: {
      sameSite: isProd ? "none" : "lax",
      secure:   isProd,
      httpOnly: true,
    },
  },

  // ===== User schema extras (preserva campos do schema atual) =====
  user: {
    additionalFields: {
      firstName: { type: "string", required: false, input: true },
      lastName:  { type: "string", required: false, input: true },
      role:      { type: "string", required: false, defaultValue: "Creator" },
      phone:     { type: "string", required: false, input: true },
      country:   { type: "string", required: false, input: true },
      city:      { type: "string", required: false, input: true },
    },
    // Better Auth permite redefinir email do user (mandando verificação nova).
    changeEmail: {
      enabled: true,
      sendChangeEmailVerification: async ({ newEmail, url }: { user: unknown; newEmail: string; url: string }) => {
        const linkUrl = forceCallbackURL(url, `${FRONT_BASE}/HomeCreator`)
        // Reusa o template system_email_verify pra confirmação de novo email
        const { html } = await renderSystemTriggerHtml("system_email_verify", {
          verifyUrl: linkUrl,
          email:     newEmail,
        })
        await sendSystemEmail(newEmail, "Confirm your new WeCollably email", html)
      },
    },
  },

  // ===== Hooks pré-criação =====
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          // Bloqueia @wecollably.com — esses endereços são gerados pelo sistema,
          // ninguém deveria conseguir cadastrar usando um deles como signup
          // email (vetor de abuso pra email descartável).
          const email = String(user.email || "").toLowerCase().trim()
          if (/@(?:.*\.)?wecollably\.com$/i.test(email)) {
            throw new Error("Signup with @wecollably.com addresses is not allowed.")
          }
          return { data: user }
        },
      },
    },
  },
})

// Templates de verify/reset agora vivem em EmailTrigger (system_*) — admin
// edita pelo painel /adm/marketing. Fallback in-code está em
// services/systemEmailTriggers.ts caso o doc não exista no DB.
