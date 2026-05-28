// Instagram — Graph API via Meta (Facebook) Login.
// Requer Instagram Business OU Creator account vinculado a uma Facebook Page.
// Scopes: instagram_basic + pages_show_list + pages_read_engagement.
// Em prod exige App Review da Meta. Em dev, adicione test users no app.
//
// Setup em developers.facebook.com:
// 1. Crie um App tipo "Business"
// 2. Adicione produto "Facebook Login" + "Instagram Graph API"
// 3. Em "Valid OAuth Redirect URIs": <OAUTH_REDIRECT_BASE>/social/instagram/callback
// 4. Em modo Development, adicione test users (Roles → Test Users)
// 5. Copie META_APP_ID + META_APP_SECRET pro env

import type { SocialProvider, TokenSet, FetchedProfile } from "./types.js"
import { redirectUriFor } from "./types.js"

const SCOPE = [
  "instagram_basic",
  "pages_show_list",
  "pages_read_engagement",
  "business_management",
].join(",")

export const instagram: SocialProvider = {
  platform: "instagram",

  isConfigured() {
    return !!(process.env.META_APP_ID?.trim() && process.env.META_APP_SECRET?.trim())
  },

  buildAuthUrl(state) {
    const params = new URLSearchParams({
      client_id:     (process.env.META_APP_ID || "").trim(),
      redirect_uri:  redirectUriFor("instagram"),
      response_type: "code",
      scope:         SCOPE,
      state,
    })
    return `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}`
  },

  async exchangeCode(code) {
    // Step 1: code → short-lived access token
    const shortRes = await fetch(
      `https://graph.facebook.com/v21.0/oauth/access_token?` +
        new URLSearchParams({
          client_id:     (process.env.META_APP_ID || "").trim(),
          client_secret: (process.env.META_APP_SECRET || "").trim(),
          redirect_uri:  redirectUriFor("instagram"),
          code,
        }),
    )
    if (!shortRes.ok) {
      const err = await shortRes.text().catch(() => "")
      throw new Error(`meta_token_exchange_failed: ${err}`)
    }
    const shortData = await shortRes.json() as { access_token: string; expires_in?: number }

    // Step 2: short → long-lived (60 dias)
    const longRes = await fetch(
      `https://graph.facebook.com/v21.0/oauth/access_token?` +
        new URLSearchParams({
          grant_type:        "fb_exchange_token",
          client_id:         (process.env.META_APP_ID || "").trim(),
          client_secret:     (process.env.META_APP_SECRET || "").trim(),
          fb_exchange_token: shortData.access_token,
        }),
    )
    if (!longRes.ok) {
      const err = await longRes.text().catch(() => "")
      throw new Error(`meta_long_token_failed: ${err}`)
    }
    const longData = await longRes.json() as { access_token: string; expires_in?: number }

    return {
      accessToken: longData.access_token,
      expiresAt:   longData.expires_in ? new Date(Date.now() + longData.expires_in * 1000) : undefined,
    } satisfies TokenSet
  },

  async fetchProfile(accessToken) {
    // Step 1: lista de Facebook pages do usuário (Instagram BA fica linkado a uma page)
    const pagesRes = await fetch(
      `https://graph.facebook.com/v21.0/me/accounts?fields=instagram_business_account&access_token=${encodeURIComponent(accessToken)}`,
    )
    if (!pagesRes.ok) {
      const err = await pagesRes.text().catch(() => "")
      throw new Error(`meta_pages_fetch_failed: ${err}`)
    }
    const pages = await pagesRes.json() as {
      data?: Array<{ instagram_business_account?: { id: string } }>
    }
    const igAccount = pages.data?.find(p => p.instagram_business_account?.id)?.instagram_business_account
    if (!igAccount) {
      throw new Error("instagram_no_business_account_linked")
    }

    // Step 2: dados do IG account
    const igRes = await fetch(
      `https://graph.facebook.com/v21.0/${igAccount.id}?fields=id,username,followers_count,media_count,account_type&access_token=${encodeURIComponent(accessToken)}`,
    )
    if (!igRes.ok) {
      const err = await igRes.text().catch(() => "")
      throw new Error(`instagram_profile_fetch_failed: ${err}`)
    }
    const ig = await igRes.json() as {
      id: string
      username?: string
      followers_count?: number
      media_count?: number
      account_type?: string
    }
    return {
      accountId:   ig.id,
      handle:      ig.username ? `@${ig.username}` : "@account",
      followers:   ig.followers_count || 0,
      mediaCount:  ig.media_count || 0,
      accountType: ig.account_type,
    } satisfies FetchedProfile
  },
}
