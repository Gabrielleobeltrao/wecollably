import { Request, Response } from "express"
import { User } from "../models/user.js"
import { getProvider, type SocialPlatform } from "../services/social/index.js"
import { encryptToken, decryptToken, signOAuthState, verifyOAuthState } from "../lib/socialTokens.js"

function getUserId(req: Request): string {
  return String((req as any).user?._id || "")
}

function frontBaseUrl(): string {
  return (process.env.FRONT_BASE_URL || "http://localhost:5180").replace(/\/+$/, "")
}

function isPlatform(s: string): s is SocialPlatform {
  return s === "instagram" || s === "tiktok" || s === "youtube"
}

/**
 * GET /social/:platform/connect (requireAuth)
 * Redireciona pra OAuth da plataforma com state assinado.
 */
export async function connectHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const platform = req.params.platform
  if (!isPlatform(platform)) return res.status(400).json({ error: "invalid_platform" })

  const provider = getProvider(platform)!
  if (!provider.isConfigured()) {
    return res.status(503).json({
      error: "provider_not_configured",
      message: `OAuth credentials for ${platform} are not set in env.`,
    })
  }

  const state = signOAuthState(userId, platform)
  const url = provider.buildAuthUrl(state)
  return res.redirect(url)
}

/**
 * GET /social/:platform/connect-url (requireAuth)
 * Returns the provider URL to the authenticated app so the browser can begin
 * OAuth without losing the user's API session on a cross-origin navigation.
 */
export async function connectUrlHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const platform = req.params.platform
  if (!isPlatform(platform)) return res.status(400).json({ error: "invalid_platform" })

  const provider = getProvider(platform)!
  if (!provider.isConfigured()) {
    return res.status(503).json({
      error: "provider_not_configured",
      message: `OAuth credentials for ${platform} are not set in env.`,
    })
  }

  const state = signOAuthState(userId, platform)
  return res.json({ url: provider.buildAuthUrl(state) })
}

/**
 * GET /social/:platform/callback (sem auth — vem da plataforma)
 * Troca code por token, busca profile, salva (criptografado), redirect pro front.
 */
export async function callbackHandler(req: Request, res: Response) {
  const platform = req.params.platform
  if (!isPlatform(platform)) return res.status(400).send("invalid platform")

  const code = String(req.query.code || "")
  const state = String(req.query.state || "")
  if (!code || !state) return res.redirect(`${frontBaseUrl()}/profile-influencer?social=error&reason=missing_params`)

  const verified = verifyOAuthState(state)
  if (!verified || verified.platform !== platform) {
    return res.redirect(`${frontBaseUrl()}/profile-influencer?social=error&reason=invalid_state`)
  }

  const provider = getProvider(platform)!
  try {
    const tokens   = await provider.exchangeCode(code)
    const profile  = await provider.fetchProfile(tokens.accessToken)

    await User.findByIdAndUpdate(verified.userId, {
      $set: {
        [`socialAccounts.${platform}`]: {
          connected:      true,
          source:         "oauth",
          verified:       true,
          handle:         profile.handle,
          followers:      profile.followers,
          mediaCount:     profile.mediaCount || 0,
          likesCount:     profile.likesCount || 0,
          viewsCount:     profile.viewsCount || 0,
          accountType:    profile.accountType || null,
          // Performance & audience auto-puxadas (quando o provider expõe)
          avgViews:               profile.avgViews || 0,
          engagementRate:         profile.engagementRate || 0,
          likeRatio:              profile.likeRatio || 0,
          platformVerified:       !!profile.platformVerified,
          topCountry:             profile.topCountry || null,
          ageRange:               profile.ageRange || null,
          genderSplit:            profile.genderSplit || null,
          bio:                    profile.bio || null,
          country:                profile.country || null,
          topics:                 profile.topics || [],
          channelCreatedAt:       profile.channelCreatedAt || null,
          lastUploadAt:           profile.lastUploadAt || null,
          avgLikes:               profile.avgLikes || 0,
          avgComments:            profile.avgComments || 0,
          watchTimeMinutes:       profile.watchTimeMinutes || 0,
          avgViewDurationSeconds: profile.avgViewDurationSeconds || 0,
          subsGained30d:          profile.subsGained30d || 0,
          accountId:              profile.accountId,
          accessToken:    encryptToken(tokens.accessToken),
          refreshToken:   tokens.refreshToken ? encryptToken(tokens.refreshToken) : null,
          tokenExpiresAt: tokens.expiresAt || null,
          lastSyncedAt:   new Date(),
          connectedAt:    new Date(),
        },
      },
    })

    return res.redirect(`${frontBaseUrl()}/profile-influencer?social=connected&platform=${platform}`)
  } catch (err: any) {
    console.error(`[social/${platform}] callback error:`, err?.message || err)
    return res.redirect(`${frontBaseUrl()}/profile-influencer?social=error&platform=${platform}&reason=${encodeURIComponent(err?.message || "unknown")}`)
  }
}

/**
 * POST /social/:platform/disconnect (requireAuth)
 * Limpa a conta + revoga o token no provider quando suportado.
 */
export async function disconnectHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const platform = req.params.platform
  if (!isPlatform(platform)) return res.status(400).json({ error: "invalid_platform" })

  const provider = getProvider(platform)!
  const user = await User.findById(userId).select(`socialAccounts.${platform}`).lean()
  const acc: any = (user as any)?.socialAccounts?.[platform]

  if (acc?.source === "oauth" && acc.accessToken && provider.revoke) {
    try {
      const token = decryptToken(acc.accessToken)
      await provider.revoke(token)
    } catch (err: any) {
      console.warn(`[social/${platform}] revoke failed:`, err?.message || err)
    }
  }

  await User.findByIdAndUpdate(userId, {
    $set: {
      [`socialAccounts.${platform}`]: {
        connected: false, source: null, verified: false,
        handle: null, followers: 0,
        mediaCount: 0, likesCount: 0, viewsCount: 0,
        accountType: null, accountId: null,
        accessToken: null, refreshToken: null,
        tokenExpiresAt: null, lastSyncedAt: null, connectedAt: null,
      },
    },
  })

  return res.json({ ok: true })
}

/**
 * POST /social/:platform/sync (requireAuth)
 * Re-busca dados via OAuth (só funciona se source === "oauth").
 */
export async function syncHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const platform = req.params.platform
  if (!isPlatform(platform)) return res.status(400).json({ error: "invalid_platform" })

  const user = await User.findById(userId).select(`socialAccounts.${platform}`)
  const acc: any = (user as any)?.socialAccounts?.[platform]
  if (!acc?.connected || acc.source !== "oauth" || !acc.accessToken) {
    return res.status(400).json({ error: "not_oauth_connected" })
  }

  try {
    const token = decryptToken(acc.accessToken)
    const provider = getProvider(platform)!
    const profile = await provider.fetchProfile(token)

    await User.findByIdAndUpdate(userId, {
      $set: {
        [`socialAccounts.${platform}.handle`]:         profile.handle,
        [`socialAccounts.${platform}.followers`]:      profile.followers,
        [`socialAccounts.${platform}.mediaCount`]:     profile.mediaCount || 0,
        [`socialAccounts.${platform}.likesCount`]:     profile.likesCount || 0,
        [`socialAccounts.${platform}.viewsCount`]:     profile.viewsCount || 0,
        [`socialAccounts.${platform}.accountType`]:    profile.accountType || null,
        [`socialAccounts.${platform}.avgViews`]:               profile.avgViews || 0,
        [`socialAccounts.${platform}.engagementRate`]:         profile.engagementRate || 0,
        [`socialAccounts.${platform}.likeRatio`]:              profile.likeRatio || 0,
        [`socialAccounts.${platform}.platformVerified`]:       !!profile.platformVerified,
        [`socialAccounts.${platform}.topCountry`]:             profile.topCountry || null,
        [`socialAccounts.${platform}.ageRange`]:               profile.ageRange || null,
        [`socialAccounts.${platform}.genderSplit`]:            profile.genderSplit || null,
        [`socialAccounts.${platform}.bio`]:                    profile.bio || null,
        [`socialAccounts.${platform}.country`]:                profile.country || null,
        [`socialAccounts.${platform}.topics`]:                 profile.topics || [],
        [`socialAccounts.${platform}.channelCreatedAt`]:       profile.channelCreatedAt || null,
        [`socialAccounts.${platform}.lastUploadAt`]:           profile.lastUploadAt || null,
        [`socialAccounts.${platform}.avgLikes`]:               profile.avgLikes || 0,
        [`socialAccounts.${platform}.avgComments`]:            profile.avgComments || 0,
        [`socialAccounts.${platform}.watchTimeMinutes`]:       profile.watchTimeMinutes || 0,
        [`socialAccounts.${platform}.avgViewDurationSeconds`]: profile.avgViewDurationSeconds || 0,
        [`socialAccounts.${platform}.subsGained30d`]:          profile.subsGained30d || 0,
        [`socialAccounts.${platform}.lastSyncedAt`]:           new Date(),
      },
    })
    return res.json({ ok: true, followers: profile.followers })
  } catch (err: any) {
    console.error(`[social/${platform}] sync error:`, err?.message || err)
    return res.status(500).json({ error: "sync_failed", message: err?.message || "unknown" })
  }
}
