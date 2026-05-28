// TikTok — Login Kit v2 + Display API.
// Scopes:
//   - user.info.basic   → handle, avatar
//   - user.info.stats   → follower_count, likes_count, video_count
//   - video.list        → lista de vídeos do creator (pra calcular avgViews/engagement)
// Exige App Review do TikTok pra produção. Em Sandbox roda com Sandbox Users.
//
// Setup em developers.tiktok.com:
// 1. Crie um app, adicione produto "Login Kit"
// 2. Em Login Kit → Configuration, adicione Redirect URI:
//    <OAUTH_REDIRECT_BASE>/social/tiktok/callback
// 3. Solicite os 3 scopes acima (Sandbox primeiro)
// 4. Copie TIKTOK_CLIENT_KEY + TIKTOK_CLIENT_SECRET pro env

import type { SocialProvider, TokenSet, FetchedProfile } from "./types.js"
import { redirectUriFor } from "./types.js"

const SCOPE = "user.info.basic,user.info.profile,user.info.stats,video.list"

export const tiktok: SocialProvider = {
  platform: "tiktok",

  isConfigured() {
    return !!(process.env.TIKTOK_CLIENT_KEY?.trim() && process.env.TIKTOK_CLIENT_SECRET?.trim())
  },

  buildAuthUrl(state) {
    const params = new URLSearchParams({
      client_key:    (process.env.TIKTOK_CLIENT_KEY || "").trim(),
      redirect_uri:  redirectUriFor("tiktok"),
      response_type: "code",
      scope:         SCOPE,
      state,
    })
    return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`
  },

  async exchangeCode(code) {
    const res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_key:    (process.env.TIKTOK_CLIENT_KEY || "").trim(),
        client_secret: (process.env.TIKTOK_CLIENT_SECRET || "").trim(),
        code,
        grant_type:    "authorization_code",
        redirect_uri:  redirectUriFor("tiktok"),
      }),
    })
    if (!res.ok) {
      const err = await res.text().catch(() => "")
      throw new Error(`tiktok_token_exchange_failed: ${err}`)
    }
    const data = await res.json() as {
      access_token: string
      refresh_token?: string
      expires_in?: number
      open_id?: string
    }
    return {
      accessToken:  data.access_token,
      refreshToken: data.refresh_token,
      expiresAt:    data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : undefined,
    } satisfies TokenSet
  },

  async fetchProfile(accessToken) {
    // ===== 1. Basic profile + stats (Login Kit) =====
    // Inclui username (user.info.profile) pra @handle limpo + is_verified pro blue check.
    const fields = "open_id,union_id,username,display_name,is_verified,follower_count,following_count,likes_count,video_count,bio_description"
    const headers = { Authorization: `Bearer ${accessToken}` }

    const res = await fetch(`https://open.tiktokapis.com/v2/user/info/?fields=${fields}`, { headers })
    if (!res.ok) {
      const err = await res.text().catch(() => "")
      throw new Error(`tiktok_profile_fetch_failed: ${err}`)
    }
    const data = await res.json() as {
      data?: {
        user?: {
          open_id?: string
          username?: string
          display_name?: string
          is_verified?: boolean
          follower_count?: number
          likes_count?: number
          video_count?: number
        }
      }
    }
    const u = data.data?.user
    if (!u?.open_id) throw new Error("tiktok_no_user_data")

    const followers = u.follower_count || 0

    // ===== 2. Videos (video.list) → avgViews + engagement + likeRatio (best effort) =====
    // ER (TikTok padrão de mercado) = (likes + comments + shares) / views agregado.
    // LikeRatio = likes / views agregado — métrica raw que brands de TT adoram.
    let avgViews = 0
    let engagementRate = 0
    let likeRatio = 0
    try {
      const videos = await fetchTikTokVideos(accessToken)
      if (videos.length > 0) {
        let totalViews = 0
        let totalLikes = 0
        let totalEngagements = 0
        for (const v of videos) {
          totalViews       += v.view_count    || 0
          totalLikes       += v.like_count    || 0
          totalEngagements += (v.like_count   || 0)
                            + (v.comment_count || 0)
                            + (v.share_count  || 0)
        }
        avgViews = Math.round(totalViews / videos.length)
        if (totalViews > 0) {
          engagementRate = Math.round((totalEngagements / totalViews) * 1000) / 10 // 1 casa, em %
          likeRatio      = Math.round((totalLikes       / totalViews) * 1000) / 10 // 1 casa, em %
        }
      }
    } catch (err: any) {
      console.warn("[tiktok] video.list skipped:", err?.message || err)
    }

    return {
      accountId:   u.open_id,
      handle:      u.username ? `@${u.username}` : (u.display_name ? `@${u.display_name}` : "@user"),
      followers,
      likesCount:  u.likes_count || 0,
      mediaCount:  u.video_count || 0,
      avgViews,
      engagementRate,
      likeRatio,
      platformVerified: !!u.is_verified,
    } satisfies FetchedProfile
  },

  async revoke(accessToken) {
    await fetch("https://open.tiktokapis.com/v2/oauth/revoke/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_key:    (process.env.TIKTOK_CLIENT_KEY || "").trim(),
        client_secret: (process.env.TIKTOK_CLIENT_SECRET || "").trim(),
        token:         accessToken,
      }),
    }).catch(() => null)
  },
}

// ===== TikTok video.list — pega vídeos pra calcular avgViews + engagement =====
// POST https://open.tiktokapis.com/v2/video/list/?fields=...
// max_count = 20 (limite da API). Pra v1 isso é o suficiente — média estatística boa.
// Em Sandbox só retorna vídeos dos Sandbox Users autorizados; em prod precisa do scope aprovado.

type TikTokVideo = {
  id?: string
  view_count?: number
  like_count?: number
  comment_count?: number
  share_count?: number
}

async function fetchTikTokVideos(accessToken: string): Promise<TikTokVideo[]> {
  const fields = "id,view_count,like_count,comment_count,share_count"
  const res = await fetch(`https://open.tiktokapis.com/v2/video/list/?fields=${fields}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ max_count: 20 }),
  })
  if (!res.ok) {
    const err = await res.text().catch(() => "")
    throw new Error(`tiktok_video_list_failed: ${err}`)
  }
  const data = await res.json() as { data?: { videos?: TikTokVideo[] } }
  return data.data?.videos || []
}
