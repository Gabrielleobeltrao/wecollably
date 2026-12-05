import { APIError, betterAuth } from "better-auth"
import { createAuthMiddleware } from "better-auth/api"
import { randomBytes } from "node:crypto"
import { mongodbAdapter } from "@better-auth/mongo-adapter"
import { MongoClient } from "mongodb"
import { sendSystemEmail } from "../services/mailer/system.js"
import { renderSystemTriggerHtml } from "../services/systemEmailTriggers.js"
import { User } from "../models/user.js"
import { isUsernameAvailable, makeUniqueUsername, normalizeUsername, slugifyToUsername, validateUsername } from "./username.js"
import { AffiliateAttribution } from "../models/affiliateAttribution.js"
import { AffiliateSupportCode } from "../models/affiliateSupportCode.js"
import { BusinessInvitation } from "../models/businessInvitation.js"
import { isAffiliateAccessEnabled } from "../services/affiliateAccess.js"
import { sendPushOnce } from "../services/webPush.js"
import { getMailDomain } from "../services/adminEmail.js"
import { hashBusinessInvitationToken } from "./businessInvitation.js"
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

async function authEmailDestination(user: any) {
  const userId = String(user?.id || user?._id || "")
  if (!userId) {
    const email = String(user?.email || "")
    return user?.role === "Business" && isPlatformLoginEmail(email) ? "" : email
  }
  const stored = await User.findById(userId).select("role +recoveryEmail").lean() as any
  if (stored?.role === "Business") {
    const externalAddress = String(stored?.recoveryEmail || user?.email || stored?.email || "").trim()
    return isPlatformLoginEmail(externalAddress) ? "" : externalAddress
  }
  return String(user?.email || stored?.email || "")
}

/**
 * Resolve alternate sign-in identifiers to the one Better Auth credential.
 * A WeCollably address is an alias for its owner, not a separate credential.
 * Business teammates can use their recovery address after first-access setup,
 * provided it is not already the primary login for another account. The same
 * external address is the only accepted recovery/verification destination.
 */
function isPlatformLoginEmail(rawEmail: unknown): boolean {
  const email = String(rawEmail || "").trim().toLowerCase()
  const separator = email.lastIndexOf("@")
  if (separator <= 0 || separator === email.length - 1) return false
  const domain = email.slice(separator + 1)
  const configuredDomain = getMailDomain() || "wecollably.com"
  return domain === configuredDomain.toLowerCase() || domain === "wecollably.com"
}

async function resolveAuthEmailIdentifier(
  rawEmail: unknown,
  options: { allowPlatformAlias?: boolean } = {},
): Promise<string> {
  const email = String(rawEmail || "").trim().toLowerCase()
  const separator = email.lastIndexOf("@")
  if (separator <= 0 || separator === email.length - 1) return email
  const localPart = email.slice(0, separator)
  const domain = email.slice(separator + 1)
  const configuredDomain = getMailDomain() || "wecollably.com"
  const platformDomains = new Set([configuredDomain.toLowerCase(), "wecollably.com"])

  // @WeCollably handles are sign-in aliases only. Verification can still use
  // a Business teammate's actual platform account identifier, but recovery
  // must be requested through the external address on file.
  if (platformDomains.has(domain) && options.allowPlatformAlias === false) {
    return email
  }

  // A real Better Auth email always wins over an alias. This avoids making a
  // shared recovery address select a different user's primary account.
  const directUser = await User.findOne({ email }).select({ _id: 1 }).lean()
  if (directUser) return email

  if (platformDomains.has(domain) && options.allowPlatformAlias !== false) {
    const aliasOwners = await User.find({
      $or: [{ username: localPart }, { reservedPlatformEmailHandles: localPart }],
    })
      .select("email +reservedPlatformEmailHandles")
      .limit(2)
      .lean() as any[]

    if (aliasOwners.length === 1 && aliasOwners[0]?.email) {
      return String(aliasOwners[0].email).trim().toLowerCase()
    }
  }

  const recoveryOwners = await User.find({
    role: "Business",
    recoveryEmail: email,
    mustChangePassword: { $ne: true },
  })
    .select("email +recoveryEmail")
    .limit(2)
    .lean() as any[]

  // Shared recovery addresses are ambiguous; fail closed and leave Better
  // Auth to reject the supplied identifier instead of selecting an account.
  if (recoveryOwners.length === 1 && recoveryOwners[0]?.email) {
    return String(recoveryOwners[0].email).trim().toLowerCase()
  }

  return email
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
      const destination = await authEmailDestination(user)
      if (!destination) throw new Error("external_recovery_email_not_configured")
      const userId = String((user as any)?.id || (user as any)?._id || "")
      const storedUser: any = userId ? await User.findById(userId).select("role").lean() : null
      const resetPage = storedUser?.role === "Business"
        ? `${FRONT_BASE}/reset-password?business=1`
        : `${FRONT_BASE}/reset-password`
      const linkUrl = forceCallbackURL(url, resetPage)
      const { subject, html } = await renderSystemTriggerHtml("system_password_reset", {
        resetUrl:  linkUrl,
        firstName: (user as any).firstName || (user as any).name || "",
        email:     user.email,
      })
      await sendSystemEmail(destination, subject, html)
    },
    resetPasswordTokenExpiresIn: 30 * 60, // 30min
  },

  // ===== Email verification =====
  emailVerification: {
    sendVerificationEmail: async ({ user, url }) => {
      const destination = await authEmailDestination(user)
      if (!destination) throw new Error("external_recovery_email_not_configured")
      // BA por default redireciona pra `${baseURL}/` (backend) depois de
      // verificar — cai no JSON do healthcheck. Força callbackURL pro front.
      const linkUrl = forceCallbackURL(url, `${FRONT_BASE}/HomeCreator`)
      const { subject, html } = await renderSystemTriggerHtml("system_email_verify", {
        verifyUrl: linkUrl,
        firstName: (user as any).firstName || (user as any).name || "",
        email:     user.email,
      })
      await sendSystemEmail(destination, subject, html)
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
      recoveryEmail: { type: "string", required: false, input: false, returned: false },
      mustChangePassword: { type: "boolean", required: false, input: false, returned: false, defaultValue: false },
      initialAccessCodeDigest: { type: "string", required: false, input: false, returned: false },
      // Authorization data is server-owned; do not accept it on signup or
      // Better Auth's generic update-user endpoint.
      role:      { type: "string", required: false, defaultValue: "Creator", input: false },
      username:  { type: "string", required: false, input: false },
      phone:     { type: "string", required: false, input: true },
      country:   { type: "string", required: false, input: true },
      city:      { type: "string", required: false, input: true },
      // Signup-only choices. The create hook consumes and removes these
      // fields before persisting the user record.
      platformEmailMode: { type: "string", required: false, input: true, returned: false },
      platformEmailCustom: { type: "string", required: false, input: true, returned: false },
      reservedPlatformEmailHandles: { type: "string[]", required: false, input: false, returned: false },
      platformEmailChangeCount: { type: "number", required: false, input: false, returned: false, defaultValue: 0 },
    },
    // Better Auth permite redefinir email do user (mandando verificação nova).
    changeEmail: {
      enabled: true,
      sendChangeEmailVerification: async ({ user, newEmail, url }: { user: unknown; newEmail: string; url: string }) => {
        const currentUserId = String((user as any)?.id || (user as any)?._id || "")
        const currentUser: any = currentUserId ? await User.findById(currentUserId).select("role").lean() : null
        if (currentUser?.role === "Business") {
          throw new Error("Business sign-in emails are managed by the workspace and cannot be changed here.")
        }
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
        before: async (user, context) => {
          const email = String(user.email || "").toLowerCase().trim()
          const data = { ...user } as typeof user & { username?: string; role?: string; reservedPlatformEmailHandles?: string[] }
          const requestedPlatformEmailMode = String((data as any).platformEmailMode || "default").trim().toLowerCase()
          const requestedCustomHandle = normalizeUsername(String((data as any).platformEmailCustom || ""))
          delete (data as any).platformEmailMode
          delete (data as any).platformEmailCustom

          const configuredDomain = getMailDomain() || "wecollably.com"
          const isPlatformEmail = email.endsWith(`@${configuredDomain}`) || /@(?:[^@]+\.)?wecollably\.com$/i.test(email)
          let businessInvitation: any = null
          if (isPlatformEmail) {
            const token = String(context?.getHeader("x-business-invite-token") || "")
            if (token.length >= 32 && token.length <= 128) {
              businessInvitation = await BusinessInvitation.findOne({
                tokenHash: hashBusinessInvitationToken(token),
                email,
                status: "pending",
                expiresAt: { $gt: new Date() },
              }).lean()
            }
            // Internal login addresses may only be claimed through a valid,
            // single-use invitation to a Business workspace.
            if (!businessInvitation || !businessInvitation.recoveryEmail) {
              throw new Error("A valid WeCollably Business invitation is required for this sign-up.")
            }
            ;(data as any).firstName = businessInvitation.firstName
            ;(data as any).lastName = businessInvitation.lastName
            ;(data as any).recoveryEmail = businessInvitation.recoveryEmail
            data.role = "Business"
          } else {
            // Signup always creates a Creator. Administrator and Business
            // roles are assigned only by their authenticated provisioning flows.
            data.role = "Creator"
          }

          const fullNameParts = String((data as any).name || "").trim().split(/\s+/).filter(Boolean)
          const firstName = String((data as any).firstName || fullNameParts[0] || "")
          const lastName = String((data as any).lastName || fullNameParts.slice(1).join(" "))
          const emailLocal = email.split("@")[0] || ""
          const base = slugifyToUsername(firstName, lastName, emailLocal)
          if (data.role === "Creator" && requestedPlatformEmailMode === "custom") {
            const validation = validateUsername(requestedCustomHandle)
            if (!validation.ok) throw APIError.from("BAD_REQUEST", {
              code: "PLATFORM_EMAIL_USERNAME_INVALID",
              message: "Use 3–30 lowercase letters, numbers, or single hyphens for your WeCollably address.",
            })
            if (!await isUsernameAvailable(requestedCustomHandle)) throw APIError.from("CONFLICT", {
              code: "PLATFORM_EMAIL_USERNAME_TAKEN",
              message: "That WeCollably address is already in use. Choose another one.",
            })
            data.username = requestedCustomHandle
          } else {
            if (data.role === "Creator" && requestedPlatformEmailMode !== "default") {
              throw APIError.from("BAD_REQUEST", {
                code: "PLATFORM_EMAIL_CHOICE_INVALID",
                message: "Choose a valid WeCollably email option.",
              })
            }
            data.username = await makeUniqueUsername(base)
          }
          data.reservedPlatformEmailHandles = [data.username]
          return { data }
        },
      },
      update: {
        before: async (changes, context) => {
          if (!("email" in changes)) return
          const sessionUserId = String((context as any)?.context?.session?.user?.id || "")
          if (!sessionUserId) return
          const currentUser = await User.findById(sessionUserId).select("role").lean() as any
          if (currentUser?.role === "Business") {
            throw new Error("Business sign-in emails are managed by the workspace and cannot be changed here.")
          }
        },
      },
    },
  },

  // The signed HttpOnly referral cookie is read by the server; browser-provided
  // referrer IDs are never trusted. The signup consumes and clears the token.
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      // Keep the normal external email login intact, while also accepting a
      // creator's current/historical WeCollably address and a fully activated
      // Business teammate's unique recovery email. Signup is intentionally
      // excluded: alternate identifiers never create or claim accounts.
      if (!["/sign-in/email", "/request-password-reset", "/send-verification-email"].includes(ctx.path)) return
      const body = (ctx as any).body
      if (typeof body?.email !== "string") return
      // The @WeCollably address is a login identifier, not an inbox. Return
      // the same generic reset response without looking up/sending to it;
      // users must request recovery with their external registered email.
      if (ctx.path === "/request-password-reset" && isPlatformLoginEmail(body.email)) {
        body.email = `recovery-unavailable-${randomBytes(18).toString("hex")}@invalid.invalid`
        return
      }
      const canonicalEmail = await resolveAuthEmailIdentifier(body.email, {
        allowPlatformAlias: ctx.path === "/sign-in/email",
      })
      if (canonicalEmail !== body.email) body.email = canonicalEmail
    }),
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
