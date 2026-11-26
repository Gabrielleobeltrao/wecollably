import { betterAuth } from "better-auth"
import { createAuthMiddleware } from "better-auth/api"
import { mongodbAdapter } from "@better-auth/mongo-adapter"
import { MongoClient } from "mongodb"
import { sendSystemEmail } from "../services/mailer/system.js"
import { renderSystemTriggerHtml } from "../services/systemEmailTriggers.js"
import { User } from "../models/user.js"
import { makeUniqueUsername, slugifyToUsername } from "./username.js"
import { AffiliateAttribution } from "../models/affiliateAttribution.js"
import { AffiliateSupportCode } from "../models/affiliateSupportCode.js"
import { isAffiliateAccessEnabled } from "../services/affiliateAccess.js"
import { sendPushOnce } from "../services/webPush.js"
import {
  AFFILIATE_COOKIE_DOMAIN,
  AFFILIATE_COOKIE_NAME,
  AFFILIATE_COOKIE_PATH,
  AFFILIATE_LEGACY_COOKIE_PATH,
  hashAffiliateToken,
  verifyAffiliateToken,
} from "../services/affiliateAttribution.js"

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
const appHostname = new URL(APP_BASE).hostname.toLowerCase()
const frontHostname = new URL(FRONT_BASE).hostname.toLowerCase()
const isWeCollablyHostname = (hostname: string) => hostname === "wecollably.com" || hostname.endsWith(".wecollably.com")
// APP_BASE_URL may point to the container provider's hostname even though
// browsers access it through api.wecollably.com. Check the public frontend too
// so production sessions still use the shared cookie domain in that setup.
const shareProductionAuthCookies = isProd && (isWeCollablyHostname(appHostname) || isWeCollablyHostname(frontHostname))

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
  // The frontend (www) and API live on sibling subdomains. Use a parent-domain
  // cookie so Safari/PWA keeps the session across launches. The v2 cookie name
  // avoids colliding with older host-only API cookies during this migration.
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 days, extended while the user remains active
    updateAge: 60 * 60 * 24,      // renew at most once per day
  },
  advanced: {
    ...(shareProductionAuthCookies ? {
      crossSubDomainCookies: { enabled: true, domain: "wecollably.com" },
    } : {}),
    cookies: {
      session_token: { name: "wc_session_v2" },
    },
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
      // Authorization data is server-owned; do not accept it on signup or
      // Better Auth's generic update-user endpoint.
      role:      { type: "string", required: false, defaultValue: "Creator", input: false },
      username:  { type: "string", required: false, input: false },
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
          const data = { ...user } as typeof user & { username?: string; role?: string }
          // Signup always creates a Creator. Administrator roles are granted
          // only by the authenticated admin management flow.
          data.role = "Creator"
          const fullNameParts = String((data as any).name || "").trim().split(/\s+/).filter(Boolean)
          const firstName = String((data as any).firstName || fullNameParts[0] || "")
          const lastName = String((data as any).lastName || fullNameParts.slice(1).join(" "))
          const emailLocal = email.split("@")[0] || ""
          const base = slugifyToUsername(firstName, lastName, emailLocal)
          data.username = await makeUniqueUsername(base)
          return { data }
        },
      },
    },
  },

  // The signed HttpOnly referral cookie is read by the server; browser-provided
  // referrer IDs are never trusted. The signup consumes and clears the token.
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-up/email") return

      const newSession = ctx.context.newSession
      if (!newSession?.user?.email) return

      try {
        const email = String(newSession.user.email).trim().toLowerCase()
        const newUser = await User.findOne({ email }).select({ _id: 1, role: 1 }).lean() as any
        if (!newUser || newUser.role !== "Creator") return

        // Só novas contas recebem o guia do primeiro pitch. A flag fica no
        // backend para sobreviver a logout, troca de dispositivo e reload.
        await User.updateOne(
          { _id: newUser._id, firstPitchTutorial: null },
          { $set: { firstPitchTutorial: "pending" } },
        )

        const signedToken = ctx.getCookie(AFFILIATE_COOKIE_NAME)
        const tokenId = verifyAffiliateToken(signedToken)
        if (!tokenId) return

        const now = new Date()
        const click = await AffiliateAttribution.findOne({
          tokenHash: hashAffiliateToken(tokenId),
          referredUserId: { $exists: false },
          expiresAt: { $gt: now },
        }).lean() as any
        if (!click || String(click.referrerUserId) === String(newUser._id)) return

        const referrer = await User.findById(click.referrerUserId).select({ affiliateEnabled: 1, affiliateAccessSetByAdmin: 1 }).lean() as any
        if (!isAffiliateAccessEnabled(referrer)) return
        if (click.source === "code") {
          const codeStillActive = await AffiliateSupportCode.exists({
            ownerUserId: String(click.referrerUserId),
            code: String(click.referralCode),
            active: true,
          })
          if (!codeStillActive) return
        }

        const linkedAttribution = await AffiliateAttribution.findOneAndUpdate(
          {
            _id: click._id,
            tokenHash: hashAffiliateToken(tokenId),
            referrerUserId: { $ne: String(newUser._id) },
            referredUserId: { $exists: false },
            expiresAt: { $gt: now },
          },
          {
            $set: { referredUserId: String(newUser._id), claimedAt: now, source: click.source === "code" ? "code" : "link", status: "active" },
            $unset: { expiresAt: 1 },
            $push: {
              history: {
                action: click.source === "code" ? "code_assigned" : "linked",
                toReferrerUserId: String(click.referrerUserId),
                toReferralCode: String(click.referralCode),
                performedByUserId: "system",
                at: now,
              },
            },
          },
          { new: true },
        )
        if (linkedAttribution && click.source === "code") {
          void sendPushOnce(
            String(click.referrerUserId),
            `affiliate:code-used:${String(newUser._id)}`,
            "affiliate",
            {
              title: "Someone used your creator code",
              body: "A creator selected your code. They’ll appear in your Affiliate dashboard until their first confirmed payment.",
              url: "/profile-influencer?section=affiliate",
            },
          ).catch(error => console.warn("[affiliate] signup-code push failed:", error?.message || error))
        }
      } catch {
        // Referral attribution must never break account creation.
        console.error("[affiliate] signup attribution failed")
      } finally {
        try {
          const clearOptions = {
            httpOnly: true,
            secure: isProd,
            sameSite: "lax" as const,
            maxAge: 0,
          }
          for (const path of [AFFILIATE_COOKIE_PATH, AFFILIATE_LEGACY_COOKIE_PATH]) {
            ctx.setCookie(AFFILIATE_COOKIE_NAME, "", { ...clearOptions, path })
            if (AFFILIATE_COOKIE_DOMAIN) {
              ctx.setCookie(AFFILIATE_COOKIE_NAME, "", { ...clearOptions, path, domain: AFFILIATE_COOKIE_DOMAIN })
            }
          }
        } catch {
          // Cookie cleanup is best-effort and must not affect account creation.
        }
      }
    }),
  },
})

// Templates de verify/reset agora vivem em EmailTrigger (system_*) — admin
// edita pelo painel /adm/marketing. Fallback in-code está em
// services/systemEmailTriggers.ts caso o doc não exista no DB.
