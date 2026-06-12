import { betterAuth } from "better-auth"
import { mongodbAdapter } from "@better-auth/mongo-adapter"
import { MongoClient } from "mongodb"
import { sendSystemEmail } from "../services/mailer/system.js"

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
      await sendSystemEmail(
        user.email,
        "Reset your WeCollably password",
        renderResetPasswordEmail(linkUrl),
      )
    },
    resetPasswordTokenExpiresIn: 30 * 60, // 30min
  },

  // ===== Email verification =====
  emailVerification: {
    sendVerificationEmail: async ({ user, url }) => {
      // BA por default redireciona pra `${baseURL}/` (backend) depois de
      // verificar — cai no JSON do healthcheck. Força callbackURL pro front.
      const linkUrl = forceCallbackURL(url, `${FRONT_BASE}/HomeCreator`)
      await sendSystemEmail(
        user.email,
        "Verify your WeCollably email",
        renderVerifyEmail(linkUrl),
      )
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
        await sendSystemEmail(
          newEmail,
          "Confirm your new WeCollably email",
          renderVerifyEmail(linkUrl),
        )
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

// ===== Email templates =====
function renderResetPasswordEmail(resetUrl: string) {
  return `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;text-align:center;">
      <h1 style="font-size:28px;font-weight:800;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);background-clip:text;-webkit-background-clip:text;color:transparent;-webkit-text-fill-color:transparent;margin-bottom:16px;">WeCollably</h1>
      <h2 style="margin-top:0;">Reset your password</h2>
      <p>Click the button below to create a new password. This link expires in 30 minutes.</p>
      <p style="margin:24px 0;">
        <a href="${resetUrl}" style="display:inline-block;padding:12px 18px;text-decoration:none;border-radius:8px;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);color:#fff;font-weight:600;">Reset password</a>
      </p>
      <p style="font-size:12px;color:#666;">If you didn't request this, ignore this email.</p>
      <hr style="border:none;border-top:1px solid #eee;margin:24px 0;" />
      <p style="font-size:12px;color:#666;word-break:break-all;"><a href="${resetUrl}">${resetUrl}</a></p>
    </div>
  `
}

function renderVerifyEmail(verifyUrl: string) {
  return `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;text-align:center;">
      <h1 style="font-size:28px;font-weight:800;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);background-clip:text;-webkit-background-clip:text;color:transparent;-webkit-text-fill-color:transparent;margin-bottom:16px;">WeCollably</h1>
      <h2 style="margin-top:0;">Verify your email</h2>
      <p>Click below to verify your email address and finish creating your account.</p>
      <p style="margin:24px 0;">
        <a href="${verifyUrl}" style="display:inline-block;padding:12px 18px;text-decoration:none;border-radius:8px;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);color:#fff;font-weight:600;">Verify email</a>
      </p>
      <p style="font-size:12px;color:#666;word-break:break-all;"><a href="${verifyUrl}">${verifyUrl}</a></p>
    </div>
  `
}
