import { Request, Response } from "express"
import { User } from "../models/user.js"
import { sanitizeFollowupSettings } from "../lib/followupLimits.js"
import { validateUsername, normalizeUsername, isUsernameAvailable } from "../lib/username.js"
import { ensureCreatorPublicProfileSlug } from "../lib/creatorProfile.js"
import { parseCreatorFeaturedVideoUrl, resolveCreatorFeaturedVideoUrl } from "../lib/creatorFeaturedWork.js"
import { getBillableEmailUsage, getEmailQuotaAddonBalance, hasActiveTalentUserEmailAccess } from "../services/emailQuotaUsage.js"
import { getMailDomain } from "../services/adminEmail.js"
import { PROFILE_BANNER_THEMES, getMinimumPlanForProfileBanner, isTalentProfileBannerTheme, normalizeTalentProfileBannerTheme, planMeetsMinimum } from "../config/planCatalog.js"
import { isCreatorWorkspaceAccount } from "../services/creatorPlanEntitlement.js"
import { TalentManager } from "../models/talentManager.js"
import { TalentRelationship } from "../models/talentRelationship.js"

function addProfilePhotoUrl(payload: any, user: any) {
  if (!payload) return payload
  payload.profilePhotoUrl = user.profilePhotoMime
    ? `/user/me/profile-photo?v=${encodeURIComponent(String(user.updatedAt?.getTime?.() || Date.now()))}`
    : null
  return payload
}

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

type BasicUpdates = {
  firstName?: string
  lastName?: string
  birthday?: string
  phone?: string
  country?: string
  city?: string
}

type FollowupSettingsUpdates = {
  enabled?: boolean
  delayDays?: number
  maxCount?: number
  monthlyLimit?: number | null
}

export async function getMe(req: Request, res: Response) {
  // This response drives account-specific UI and role routing. It must never
  // be reused after a sign-out/account switch in the same browser.
  res.setHeader("Cache-Control", "private, no-store, max-age=0, must-revalidate")
  try {
    const authUser = (req as any).user
    const userId = authUser?._id
    if (!userId) {
      return res.status(401).json({ error: "unauthorized" })
    }

    // IMPORTANTE: sem .lean() para poder usar .toJSON() com o transform do schema
    const doc = await User.findById(userId).select("+recoveryEmail")
    if (!doc) {
      return res.status(404).json({ error: "user_not_found" })
    }

    const payload = doc.toJSON() as any
    // The platform address is a sign-in identifier for Business teammates,
    // not an inbox. When verification is pending, tell the account owner the
    // external address where Better Auth will actually deliver the message.
    if (!doc.emailVerified) {
      const platformDomains = new Set([getMailDomain() || "wecollably.com", "wecollably.com"])
      const emailDomain = String(doc.email || "").trim().toLowerCase().split("@").pop() || ""
      const businessExternalEmail = doc.recoveryEmail || (!platformDomains.has(emailDomain) ? doc.email : "")
      payload.verificationEmail = doc.role === "Business" ? businessExternalEmail : doc.email
    }
    delete payload.recoveryEmail
    // The authenticated /user/me endpoint only returns the current user's
    // private recovery address to that same account. Business teammates need
    // to be able to verify where password recovery messages will be delivered.
    if (doc.role === "Business") payload.recoveryEmail = String(doc.recoveryEmail || "")
    let profileSlug = String(doc.publicProfile?.slug || "")
    if (isCreatorWorkspaceAccount(doc) && !profileSlug) {
      try {
        profileSlug = await ensureCreatorPublicProfileSlug(doc)
      } catch (error: any) {
        console.error("[GET /user/me] could not provision creator profile URL:", error?.message || error)
      }
    }
    payload.publicProfile = {
      ...(payload.publicProfile || {}),
      slug: profileSlug || null,
      published: true,
    }
    // Reconcile the visible quota from sent messages so legacy calendar-month
    // counters don't make the current billing-cycle usage jump or reset.
    const [monthEmailsSent, emailQuotaUnlimited, emailQuotaAddonBalance, talentManager, talentCreatorLink] = await Promise.all([
      getBillableEmailUsage(doc._id, doc),
      hasActiveTalentUserEmailAccess(doc._id),
      getEmailQuotaAddonBalance(doc._id),
      isCreatorWorkspaceAccount(doc) ? TalentManager.exists({ managerUserId: doc._id }) : null,
      isCreatorWorkspaceAccount(doc) ? TalentRelationship.exists({ creatorUserId: doc._id, status: { $in: ["active", "paused"] } }) : null,
    ])
    payload.monthEmailsSent = monthEmailsSent
    payload.emailQuotaUnlimited = emailQuotaUnlimited
    if (payload.emailQuotaUnlimited) payload.emailsPerMonthLimit = 0
    payload.emailQuotaAddons = { remaining: emailQuotaAddonBalance }
    payload.talentRoles = [ ...(talentManager ? ["manager"] : []), ...(talentCreatorLink ? ["creator"] : []) ]
    payload.platformEmailChangeCount = Math.max(0, Number(doc.platformEmailChangeCount || 0))
    payload.platformEmailChangesRemaining = Math.max(0, 2 - payload.platformEmailChangeCount)
    payload.profilePhotoUrl = doc.profilePhotoMime
      ? `/user/me/profile-photo?v=${encodeURIComponent(String(doc.updatedAt?.getTime?.() || Date.now()))}`
      : null
    return res.json(payload)
  } catch (e) {
    console.error("[GET /user/me] error:", e)
    return res.status(500).json({ error: "server_error" })
  }
}

/** PATCH /user/first-pitch-tutorial — atualiza ou reinicia o guia do primeiro envio. */
export async function updateFirstPitchTutorial(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).json({ error: "unauthorized" })
  const status = String(req.body?.status || "")
  if (status !== "pending" && status !== "completed" && status !== "skipped") {
    return res.status(400).json({ error: "invalid_tutorial_status" })
  }
  await User.updateOne({ _id: authUser._id }, { $set: { firstPitchTutorial: status } })
  return res.json({ ok: true, status })
}

type FollowupTemplateInput = { body: string }

export async function updateMe(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).send("unauthorized")

  const basic: BasicUpdates = {}
  if (typeof req.body.firstName === "string") basic.firstName = req.body.firstName
  if (typeof req.body.lastName === "string")  basic.lastName  = req.body.lastName
  if (typeof req.body.birthday === "string")  basic.birthday  = req.body.birthday
  if (typeof req.body.phone === "string")     basic.phone     = req.body.phone
  if (typeof req.body.country === "string")   basic.country   = req.body.country
  if (typeof req.body.city === "string")      basic.city      = req.body.city

  // Username (opcional): valida formato + unicidade antes de aceitar
  let usernameToSet: string | undefined
  let currentPlatformHandle = ""
  if (typeof req.body.username === "string") {
    const next = normalizeUsername(req.body.username)
    const v = validateUsername(next)
    if (!v.ok) return res.status(400).json({ error: "invalid_username", reason: v.reason })
    const currentUser: any = await User.findById(authUser._id).select("role username platformEmailChangeCount").lean()
    if (!currentUser) return res.status(404).json({ error: "user_not_found" })
    if (!isCreatorWorkspaceAccount(currentUser)) return res.status(403).json({ error: "platform_email_change_not_allowed" })
    currentPlatformHandle = normalizeUsername(String(currentUser.username || ""))
    if (next !== currentPlatformHandle) {
      if (Number(currentUser.platformEmailChangeCount || 0) >= 2) {
        return res.status(403).json({ error: "platform_email_change_limit_reached" })
      }
      if (!currentPlatformHandle) return res.status(409).json({ error: "platform_email_not_ready" })
      const free = await isUsernameAvailable(next, String(authUser._id))
      if (!free) return res.status(409).json({ error: "username_taken" })
      usernameToSet = next
    }
  }

  // Address subdoc (todos os campos opcionais — granular via dot-set)
  const addressSet: Record<string, string> = {}
  if (req.body?.address && typeof req.body.address === "object") {
    const a = req.body.address as Record<string, unknown>
    for (const key of ["street", "number", "complement", "neighborhood", "state", "zipCode"] as const) {
      if (typeof a[key] === "string") addressSet[`address.${key}`] = (a[key] as string).trim()
    }
  }

  let followupSettings: FollowupSettingsUpdates | undefined
  if (req.body && typeof req.body.followupSettings === "object") {
    followupSettings = sanitizeFollowupSettings(req.body.followupSettings)
  }

  let followupTemplates: FollowupTemplateInput[] | undefined
  if (Array.isArray(req.body?.followupTemplates)) {
    followupTemplates = (req.body.followupTemplates as any[])
      .map((t) => ({ body: String(t?.body || "").trim() }))
      .filter((t) => t.body.length > 0)
  }

  const $set: Record<string, any> = {}
  if (req.body?.businessInboxUnreadBadgeScope !== undefined) {
    const scope = req.body.businessInboxUnreadBadgeScope
    if (scope !== "all" && scope !== "primary") {
      return res.status(400).json({ error: "invalid_business_inbox_unread_badge_scope" })
    }
    $set.businessInboxUnreadBadgeScope = scope
  }
  for (const [k, v] of Object.entries(basic)) {
    if (v !== undefined) $set[k] = v
  }
  for (const [k, v] of Object.entries(addressSet)) {
    $set[k] = v
  }
  if (usernameToSet)     $set.username = usernameToSet
  if (followupSettings)  $set["followupSettings"] = followupSettings
  if (followupTemplates) $set["followupTemplates"] = followupTemplates

  // addresses (multi-endereço — cada entry com seu próprio country/city pra creators
  // que usam mailbox forwarders em outros países). Substitui o array inteiro se enviado.
  if (Array.isArray(req.body?.addresses)) {
    const MAX_ADDRESSES = 10
    const STR_FIELDS = ["label", "country", "city", "street", "number", "complement", "neighborhood", "state", "zipCode"] as const
    const cleaned = (req.body.addresses as any[]).slice(0, MAX_ADDRESSES).map((entry) => {
      const out: any = {}
      // Preserva _id se vier (pra updates manter a entry estável)
      if (entry?._id && typeof entry._id === "string") out._id = entry._id
      for (const f of STR_FIELDS) {
        if (typeof entry?.[f] === "string") out[f] = (entry[f] as string).trim().slice(0, 200)
        else out[f] = ""
      }
      out.isPrimary = !!entry?.isPrimary
      out.showOnProfile = entry?.showOnProfile === true
      return out
    })
    // Garante no máximo 1 primary — se mais de uma marcada, fica só a primeira
    let primaryFound = false
    for (const e of cleaned) {
      if (e.isPrimary && !primaryFound) primaryFound = true
      else e.isPrimary = false
    }
    // Se não tem nenhum primary e tem pelo menos 1 entry, marca o primeiro
    if (!primaryFound && cleaned.length > 0) cleaned[0].isPrimary = true
    $set.addresses = cleaned
  }

  // creatorProfile (niche / contentStyle / bio / languages) — usados como
  // variáveis de template e exibidos como contexto pra brands.
  if (req.body?.creatorProfile && typeof req.body.creatorProfile === "object") {
    const cp = req.body.creatorProfile as any
    if (typeof cp.niche === "string")        $set["creatorProfile.niche"]        = cp.niche.trim().slice(0, 120)
    if (typeof cp.contentStyle === "string") $set["creatorProfile.contentStyle"] = cp.contentStyle.trim().slice(0, 500)
    if (typeof cp.bio === "string")          $set["creatorProfile.bio"]          = cp.bio.trim().slice(0, 1200)
    if (Array.isArray(cp.languages)) {
      $set["creatorProfile.languages"] = cp.languages
        .slice(0, 12)
        .map((l: any) => String(l || "").trim().slice(0, 60))
        .filter(Boolean)
    }
    const featuredWorkPlatforms = ["youtube", "tiktok", "instagram"] as const
    if (cp.featuredWorkPlatformOrder !== undefined) {
      const order = cp.featuredWorkPlatformOrder
      if (!Array.isArray(order) || order.length > featuredWorkPlatforms.length
        || order.some((platform: unknown) => typeof platform !== "string" || !featuredWorkPlatforms.includes(platform as typeof featuredWorkPlatforms[number]))
        || new Set(order).size !== order.length) {
        return res.status(400).json({ error: "invalid_featured_work_order", message: "Choose a valid order for the social platforms." })
      }
      $set["creatorProfile.featuredWorkPlatformOrder"] = [
        ...order,
        ...featuredWorkPlatforms.filter((platform) => !order.includes(platform)),
      ]
    }
    if (cp.featuredWorkPlatformVisibility !== undefined) {
      const visibility = cp.featuredWorkPlatformVisibility
      if (!visibility || typeof visibility !== "object" || Array.isArray(visibility)
        || featuredWorkPlatforms.some((platform) => typeof visibility[platform] !== "boolean")) {
        return res.status(400).json({ error: "invalid_featured_work_visibility", message: "Set visibility for each social platform." })
      }
      $set["creatorProfile.featuredWorkPlatformVisibility"] = {
        youtube: visibility.youtube,
        tiktok: visibility.tiktok,
        instagram: visibility.instagram,
      }
    }
    if (cp.featuredWork !== undefined) {
      if (!Array.isArray(cp.featuredWork) || cp.featuredWork.length > 6) {
        return res.status(400).json({ error: "invalid_featured_work", message: "Featured Work supports up to 3 TikTok/Instagram links combined and 2 YouTube videos." })
      }
      const currentUser = await User.findById(authUser._id).select("creatorProfile.featuredWork").lean() as any
      const existingFeaturedByUrl = new Map<string, any>()
      for (const existing of currentUser?.creatorProfile?.featuredWork || []) {
        const existingParsed = parseCreatorFeaturedVideoUrl(existing?.url)
        if (existingParsed) existingFeaturedByUrl.set(existingParsed.url, existing)
      }
      const featuredWork = []
      const seenUrls = new Set<string>()
      for (const entry of cp.featuredWork) {
        const parsed = await resolveCreatorFeaturedVideoUrl(entry?.url)
        if (!parsed) {
          return res.status(400).json({
            error: "invalid_featured_work_url",
            message: "Use a public YouTube video, TikTok video/share link, or Instagram post/reel link. TikTok share links must redirect to a public video.",
          })
        }
        if (seenUrls.has(parsed.url)) {
          return res.status(400).json({ error: "duplicate_featured_work_url", message: "That video is already in your featured work." })
        }
        seenUrls.add(parsed.url)
        const existing = existingFeaturedByUrl.get(parsed.url)
        const source = existing?.source === "official_connection" ? "official_connection" : "creator_link"
        featuredWork.push({
          ...parsed,
          caption: typeof entry?.caption === "string" ? entry.caption.trim().slice(0, 280) : String(existing?.caption || "").slice(0, 280),
          visible: typeof entry?.visible === "boolean" ? entry.visible : existing?.visible !== false,
          source,
          verified: source === "official_connection" && existing?.verified === true,
        })
      }
      const verticalFeaturedWork = featuredWork.filter((item: any) => item.platform === "tiktok" || item.platform === "instagram")
      const youtubeFeaturedWork = featuredWork.filter((item: any) => item.platform === "youtube")
      const addsNewFeaturedLink = featuredWork.some((item: any) => !existingFeaturedByUrl.has(item.url))
      // Allow existing over-limit profiles to reorder, hide, or remove old links,
      // but prevent any new link from being added above the new per-layout caps.
      if ((verticalFeaturedWork.length > 3 || youtubeFeaturedWork.length > 2) && addsNewFeaturedLink) {
        return res.status(400).json({
          error: "featured_work_platform_limit",
          message: "Featured Work supports up to 3 TikTok/Instagram links combined and up to 2 YouTube videos.",
        })
      }
      $set["creatorProfile.featuredWork"] = featuredWork
    }
  }

  // socialAccounts (modo manual). Não toca em fields OAuth (accessToken,
  // refreshToken, source="oauth", verified, etc.) — esses só são escritos
  // pelos callbacks de OAuth. Aqui só aceita os números/handles que o
  // creator preenche pra usar nas variáveis de template.
  if (req.body?.socialAccounts && typeof req.body.socialAccounts === "object") {
    const existingSocials = await User.findById(authUser._id).select("socialAccounts").lean() as any
    const MANUAL_FIELDS = [
      "handle", "followers", "avgViews", "engagementRate",
      "topCountry", "ageRange", "genderSplit", "bio",
    ]
    const platforms = ["instagram", "tiktok", "youtube"] as const
    for (const p of platforms) {
      const acc = (req.body.socialAccounts as any)[p]
      if (!acc || typeof acc !== "object") continue
      // Keep API-sourced fields and verification intact. Manual edits only
      // apply to accounts that are not currently connected through OAuth.
      if (existingSocials?.socialAccounts?.[p]?.source === "oauth" && existingSocials?.socialAccounts?.[p]?.connected) continue
      const hasAnyField = MANUAL_FIELDS.some((f) => acc[f] !== undefined)
      if (!hasAnyField) continue

      // Marca connected + source=manual quando há handle preenchido (mas só se
      // a conta ainda não foi conectada via OAuth — protege o source="oauth")
      for (const f of MANUAL_FIELDS) {
        if (acc[f] === undefined) continue
        const v = acc[f]
        if (f === "followers" || f === "avgViews") {
          const n = Number(v)
          $set[`socialAccounts.${p}.${f}`] = Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0
        } else if (f === "engagementRate") {
          const n = Number(v)
          $set[`socialAccounts.${p}.${f}`] = Number.isFinite(n) && n >= 0 ? n : 0
        } else {
          const s = String(v || "").trim().slice(0, 200)
          $set[`socialAccounts.${p}.${f}`] = s || null
        }
      }
      // Auto-marca como connected (manual) se tem handle e a conta não está em
      // OAuth. Verified continua false (só OAuth ganha o selo).
      const handleStr = typeof acc.handle === "string" ? acc.handle.trim() : null
      if (handleStr !== null) {
        $set[`socialAccounts.${p}.connected`] = handleStr.length > 0
        if (handleStr.length > 0) $set[`socialAccounts.${p}.source`] = "manual"
      }
    }
  }

  // Public profile privacy controls only optional field visibility. Every
  // creator profile stays public; its URL is server-generated and independent
  // from the creator's @wecollably.com email handle.
  if (req.body?.publicProfile && typeof req.body.publicProfile === "object") {
    const input = req.body.publicProfile as Record<string, unknown>
    const booleanFields = [
      "showLocation", "showBirthday", "showContentStyle", "showLanguages",
      "socialVisibilityConfigured", "showInstagram", "showTikTok", "showYouTube",
    ] as const
    for (const field of booleanFields) {
      if (input[field] === undefined) continue
      if (typeof input[field] !== "boolean") {
        return res.status(400).json({ error: "invalid_public_profile_setting", field })
      }
      $set[`publicProfile.${field}`] = input[field]
    }
    if (input.socialOrder !== undefined) {
      const allowedSocialOrder = ["instagram", "tiktok", "youtube"]
      if (!Array.isArray(input.socialOrder) || input.socialOrder.length > allowedSocialOrder.length
        || input.socialOrder.some((platform) => typeof platform !== "string" || !allowedSocialOrder.includes(platform))
        || new Set(input.socialOrder).size !== input.socialOrder.length) {
        return res.status(400).json({ error: "invalid_public_profile_social_order" })
      }
      $set["publicProfile.socialOrder"] = input.socialOrder
    }
    if (input.bannerTheme !== undefined) {
      if (typeof input.bannerTheme !== "string" || !(PROFILE_BANNER_THEMES as readonly string[]).includes(input.bannerTheme)) {
        return res.status(400).json({ error: "invalid_public_profile_banner" })
      }
      const requiredPlan = getMinimumPlanForProfileBanner(input.bannerTheme)
      const requiresTalentAccess = isTalentProfileBannerTheme(input.bannerTheme)
      const hasTalentAccess = requiresTalentAccess ? await hasActiveTalentUserEmailAccess(authUser._id) : false
      if (requiresTalentAccess && !hasTalentAccess) {
        return res.status(403).json({ error: "talent_access_required_for_banner" })
      }
      if (requiredPlan && !planMeetsMinimum(authUser.plan, requiredPlan)) {
        return res.status(403).json({ error: "plan_required_for_banner", requiredPlan })
      }
      $set["publicProfile.bannerTheme"] = normalizeTalentProfileBannerTheme(input.bannerTheme)
    }
  }

  if (Object.keys($set).length === 0) {
    const doc = await User.findById(authUser._id)
    const payload = doc ? addProfilePhotoUrl((doc as any).toJSON(), doc) : null
    if (payload) {
      payload.platformEmailChangeCount = Math.max(0, Number(doc?.platformEmailChangeCount || 0))
      payload.platformEmailChangesRemaining = Math.max(0, 2 - payload.platformEmailChangeCount)
    }
    return res.json({ user: payload })
  }

  try {
    const update: Record<string, any> = { $set: $set as any }
    const filter: Record<string, any> = { _id: authUser._id }
    if (usernameToSet) {
      update.$addToSet = {
        reservedPlatformEmailHandles: { $each: [currentPlatformHandle, usernameToSet] },
      }
      update.$inc = { platformEmailChangeCount: 1 }
      filter.username = currentPlatformHandle
      filter.$or = [
        { platformEmailChangeCount: { $lt: 2 } },
        { platformEmailChangeCount: { $exists: false } },
      ]
    }
    let doc
    try {
      doc = await User.findOneAndUpdate(filter, update, { new: true, runValidators: true })
    } catch (error: any) {
      if (error?.code === 11000 && usernameToSet) return res.status(409).json({ error: "username_taken" })
      throw error
    }
    if (!doc && usernameToSet) {
      const latest: any = await User.findById(authUser._id).select("platformEmailChangeCount").lean()
      if (Number(latest?.platformEmailChangeCount || 0) >= 2) {
        return res.status(403).json({ error: "platform_email_change_limit_reached" })
      }
      return res.status(409).json({ error: "platform_email_change_conflict" })
    }
    const payload = doc ? addProfilePhotoUrl((doc as any).toJSON(), doc) : null
    if (payload) {
      payload.platformEmailChangeCount = Math.max(0, Number(doc?.platformEmailChangeCount || 0))
      payload.platformEmailChangesRemaining = Math.max(0, 2 - payload.platformEmailChangeCount)
    }
    return res.json({ user: payload })
  } catch (err) {
    console.error("updateMe error:", err)
    return res.status(500).json({ error: "Failed to update profile" })
  }
}

/**
 * GET /user/username-available?username=foo
 * Retorna { available: true/false, reason?: string } pra validação ao vivo no form.
 */
// Conjunto de keys aceitas — guard pra evitar lixo entrando no Mixed.
const TOUR_KEYS = new Set(["home", "brands", "templates", "inbox"])

/**
 * POST /user/tour-complete?key=home — marca toursCompleted.{key}=now (idempotente).
 * Chamado pelo frontend quando o user termina ou pula um tour específico.
 */
export async function markTourComplete(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).json({ error: "unauthorized" })
  const key = String(req.query.key || "").trim()
  if (!TOUR_KEYS.has(key)) return res.status(400).json({ error: "invalid_tour_key" })
  await User.updateOne(
    { _id: authUser._id },
    { $set: { [`toursCompleted.${key}`]: new Date() } },
  )
  return res.json({ ok: true })
}

/**
 * DELETE /user/tour-complete?key=home — reseta uma key específica (ou tudo se key omitido).
 * Replay manual via botão "Take the tour".
 */
export async function resetTour(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).json({ error: "unauthorized" })
  const key = String(req.query.key || "").trim()
  if (key && !TOUR_KEYS.has(key)) return res.status(400).json({ error: "invalid_tour_key" })
  if (key) {
    await User.updateOne(
      { _id: authUser._id },
      { $unset: { [`toursCompleted.${key}`]: "" } },
    )
  } else {
    await User.updateOne(
      { _id: authUser._id },
      { $set: { toursCompleted: {} } },
    )
  }
  return res.json({ ok: true })
}

/** PATCH /user/timezone — endpoint dedicado pro auto-detect na boot do app.
 *  Body: { timezone: "IANA/Name" } (valida com Intl.DateTimeFormat).
 *  Idempotente — só atualiza se mudou. */
export async function updateTimezone(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).json({ error: "unauthorized" })
  const tz = String(req.body?.timezone || "").trim()
  if (!tz) return res.status(400).json({ error: "missing_timezone" })
  // Valida via Intl — joga erro se a TZ não existir. Garante que não vai
  // virar lixo no banco mesmo se o front mandar bobagem.
  try { new Intl.DateTimeFormat("en", { timeZone: tz }).format(new Date()) }
  catch { return res.status(400).json({ error: "invalid_timezone" }) }
  await User.updateOne({ _id: authUser._id }, { $set: { timezone: tz } })
  return res.json({ ok: true })
}

/** POST /user/plan-welcome/dismiss — fecha o popup pra esse user.
 *  Limpa o pendingPlanWelcome (zera os 4 subfields) pra não voltar a abrir. */
export async function dismissPlanWelcome(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).json({ error: "unauthorized" })
  await User.updateOne(
    { _id: authUser._id },
    {
      $set: {
        "pendingPlanWelcome.fromPlan":    null,
        "pendingPlanWelcome.toPlan":      null,
        "pendingPlanWelcome.triggeredAt": null,
        "pendingPlanWelcome.source":      null,
      },
    },
  )
  return res.json({ ok: true })
}

/** POST /user/email-addon-notice/dismiss — closes the extra allowance popup. */
export async function dismissEmailAddonNotice(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).json({ error: "unauthorized" })
  await User.updateOne(
    { _id: authUser._id },
    { $set: {
      "pendingEmailAddonNotice.emailsAdded": null,
      "pendingEmailAddonNotice.triggeredAt": null,
      "pendingEmailAddonNotice.source": null,
    } },
  )
  return res.json({ ok: true })
}

export async function checkUsernameAvailability(req: Request, res: Response) {
  const authUser = (req as any).user
  const raw = typeof req.query.username === "string" ? req.query.username : ""
  const v = validateUsername(raw)
  if (!v.ok) return res.json({ available: false, reason: v.reason })
  const u = normalizeUsername(raw)
  const requestedUserId = typeof req.query.userId === "string" ? req.query.userId.trim() : ""
  const excludeUserId = authUser?.role === "Adm" && requestedUserId
    ? requestedUserId
    : authUser?._id ? String(authUser._id) : undefined
  const free = await isUsernameAvailable(u, excludeUserId)
  return res.json({ available: free, reason: free ? undefined : "username_taken", username: u })
}

export async function listUsers(req: Request, res: Response) {
  try {
    const page = Math.max(parseInt((req.query.page as string) ?? "1", 10) || 1, 1)
    const limit = Math.min(Math.max(parseInt((req.query.limit as string) ?? "20", 10) || 20, 1), 100)
    const qRaw = ((req.query.q as string) ?? "").trim()

    const filter: any = {}
    if (qRaw) {
      const rx = new RegExp(escapeRegex(qRaw), "i")
      filter.$or = [{ firstName: rx }, { lastName: rx }, { email: rx }]
    }

    const [rows, total] = await Promise.all([
      User.find(filter)
        .select("_id firstName lastName email")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean<{ _id: string; firstName?: string; lastName?: string; email: string }[]>(),
      User.countDocuments(filter),
    ])

    const items = rows.map((u) => ({
      id: String(u._id),
      name: [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.email || "Sem nome",
      email: u.email ?? "",
    }))

    const pages = Math.max(Math.ceil(total / limit), 1)
    return res.json({
      items,
      page,
      pages,
      total,
      limit,
      hasPrev: page > 1,
      hasNext: page < pages,
    })
  } catch (err) {
    console.error(err)
    return res.status(500).json({ error: "Failed to list users" })
  }
}
