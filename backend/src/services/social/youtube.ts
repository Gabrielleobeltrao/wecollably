// YouTube — Google OAuth + YouTube Data API v3 + YouTube Analytics API v2.
// Scopes:
//   - youtube.readonly       → canal + stats agregadas (sub count, video count, view count)
//   - yt-analytics.readonly  → demographics agregadas (top country, age, gender)
// Ambos são "sensitive" — em modo Testing, só Test Users conectam.
//
// Setup no Google Cloud Console:
// 1. Crie um projeto, habilite "YouTube Data API v3" + "YouTube Analytics API"
// 2. OAuth consent screen: External, modo Testing (ou Production após review)
// 3. Crie credencial OAuth 2.0 Client ID (Web application)
// 4. Adicione redirect URI: <OAUTH_REDIRECT_BASE>/social/youtube/callback
// 5. Copie Client ID + Secret pro env

import type { SocialProvider, TokenSet, FetchedProfile } from "./types.js"
import { redirectUriFor } from "./types.js"

const SCOPE = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
].join(" ")

export const youtube: SocialProvider = {
  platform: "youtube",

  isConfigured() {
    return !!(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim())
  },

  buildAuthUrl(state) {
    const params = new URLSearchParams({
      client_id:     (process.env.GOOGLE_CLIENT_ID || "").trim(),
      redirect_uri:  redirectUriFor("youtube"),
      response_type: "code",
      scope:         SCOPE,
      access_type:   "offline",       // pega refresh_token
      prompt:        "consent",       // força reprompt pra garantir refresh_token
      state,
    })
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  },

  async exchangeCode(code) {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id:     (process.env.GOOGLE_CLIENT_ID || "").trim(),
        client_secret: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),
        code,
        grant_type:    "authorization_code",
        redirect_uri:  redirectUriFor("youtube"),
      }),
    })
    if (!res.ok) {
      const err = await res.text().catch(() => "")
      throw new Error(`youtube_token_exchange_failed: ${err}`)
    }
    const data = await res.json() as {
      access_token: string
      refresh_token?: string
      expires_in?: number
      scope?: string
    }
    return {
      accessToken:  data.access_token,
      refreshToken: data.refresh_token,
      expiresAt:    data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : undefined,
    } satisfies TokenSet
  },

  async fetchProfile(accessToken) {
    const headers = { Authorization: `Bearer ${accessToken}` }

    // ===== 1. Canal + stats + topicDetails + contentDetails =====
    // contentDetails dá o ID da playlist "uploads" pra puxar vídeos recentes depois.
    const chRes = await fetch(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,topicDetails,contentDetails&mine=true",
      { headers },
    )
    if (!chRes.ok) {
      const err = await chRes.text().catch(() => "")
      throw new Error(`youtube_profile_fetch_failed: ${err}`)
    }
    const chData = await chRes.json() as {
      items?: Array<{
        id: string
        snippet?: { title?: string; description?: string; customUrl?: string; publishedAt?: string; country?: string }
        statistics?: { subscriberCount?: string; viewCount?: string; videoCount?: string }
        topicDetails?: { topicCategories?: string[] }
        contentDetails?: { relatedPlaylists?: { uploads?: string } }
      }>
    }
    const channel = chData.items?.[0]
    if (!channel) throw new Error("youtube_no_channel_found")

    const viewsCount = Number(channel.statistics?.viewCount || 0)
    const mediaCount = Number(channel.statistics?.videoCount || 0)
    const avgViews = mediaCount > 0 ? Math.round(viewsCount / mediaCount) : 0

    // Topics vêm como URLs wikipedia tipo "https://en.wikipedia.org/wiki/Beauty" — extrai o último segmento
    const topics = (channel.topicDetails?.topicCategories || [])
      .map((u) => decodeURIComponent(u.split("/").pop() || "").replace(/_/g, " "))
      .filter(Boolean)

    // ===== 2. Recent videos → engagement, avgLikes, avgComments, lastUploadAt =====
    let engagementRate = 0
    let avgLikes = 0
    let avgComments = 0
    let lastUploadAt: Date | undefined
    try {
      const uploadsId = channel.contentDetails?.relatedPlaylists?.uploads
      if (uploadsId) {
        const videos = await fetchYoutubeRecentVideoStats(accessToken, uploadsId, 20)
        if (videos.length > 0) {
          let totalLikes = 0, totalComments = 0, totalViews = 0
          for (const v of videos) {
            totalLikes    += v.likes || 0
            totalComments += v.comments || 0
            totalViews    += v.views || 0
          }
          avgLikes    = Math.round(totalLikes / videos.length)
          avgComments = Math.round(totalComments / videos.length)
          if (totalViews > 0) {
            engagementRate = Math.round(((totalLikes + totalComments) / totalViews) * 1000) / 10
          }
          const latest = videos
            .map((v) => v.publishedAt ? new Date(v.publishedAt) : null)
            .filter((d): d is Date => !!d && !isNaN(+d))
            .sort((a, b) => +b - +a)[0]
          if (latest) lastUploadAt = latest
        }
      }
    } catch (err: any) {
      console.warn("[youtube] videos fetch skipped:", err?.message || err)
    }

    // ===== 3. Demographics + watch metrics (YouTube Analytics) — best effort =====
    let topCountry: string | undefined
    let ageRange: string | undefined
    let genderSplit: string | undefined
    let watchTimeMinutes = 0
    let avgViewDurationSeconds = 0
    let subsGained30d = 0

    try {
      const a = await fetchAnalytics(accessToken)
      topCountry             = a.topCountry
      ageRange               = a.ageRange
      genderSplit            = a.genderSplit
      watchTimeMinutes       = a.watchTimeMinutes      || 0
      avgViewDurationSeconds = a.avgViewDurationSeconds || 0
      subsGained30d          = a.subsGained30d         || 0
    } catch (err: any) {
      console.warn("[youtube] analytics fetch skipped:", err?.message || err)
    }

    return {
      accountId:   channel.id,
      handle:      channel.snippet?.customUrl || channel.snippet?.title || "channel",
      followers:   Number(channel.statistics?.subscriberCount || 0),
      viewsCount,
      mediaCount,
      avgViews,
      engagementRate,
      // Snippet / perfil
      bio:              channel.snippet?.description || undefined,
      country:          channel.snippet?.country || undefined,
      topics,
      channelCreatedAt: channel.snippet?.publishedAt ? new Date(channel.snippet.publishedAt) : undefined,
      lastUploadAt,
      // Vídeos
      avgLikes,
      avgComments,
      // Demographics + Analytics
      topCountry,
      ageRange,
      genderSplit,
      watchTimeMinutes,
      avgViewDurationSeconds,
      subsGained30d,
    } as FetchedProfile
  },

  async revoke(accessToken) {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(accessToken)}`, {
      method: "POST",
    }).catch(() => null)
  },
}

// ===== YouTube Analytics — demographics agregadas =====
// Endpoint: youtubeanalytics.googleapis.com/v2/reports
// Requer scope yt-analytics.readonly + canal com dados suficientes (canais
// novos / com pouca audiência podem retornar zero linhas).
//
// Estratégia:
// 1. Janela dos últimos 365 dias (Analytics exige startDate/endDate).
// 2. Dimensão ageGroup+gender → escolhe a faixa de maior viewerPercentage
//    agregada por idade; calcula split F/M somando todas as linhas.
// 3. Dimensão country → top país por views.

// Stats por vídeo retornados pelo helper. Tipado pra eliminar `any` no caller.
type YoutubeVideoStat = {
  videoId: string
  publishedAt?: string
  views: number
  likes: number
  comments: number
}

// Pega os últimos N vídeos do canal (via playlist "uploads") + suas statistics.
// Faz 2 chamadas: playlistItems.list + videos.list. Best-effort.
async function fetchYoutubeRecentVideoStats(
  accessToken: string,
  uploadsPlaylistId: string,
  count = 20,
): Promise<YoutubeVideoStat[]> {
  const headers = { Authorization: `Bearer ${accessToken}` }

  // 1) IDs dos N vídeos mais recentes
  const piUrl = `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId=${encodeURIComponent(uploadsPlaylistId)}&maxResults=${count}`
  const piRes = await fetch(piUrl, { headers })
  if (!piRes.ok) throw new Error(`youtube_playlistitems_failed: ${await piRes.text().catch(() => "")}`)
  const piData = await piRes.json() as {
    items?: Array<{ contentDetails?: { videoId?: string; videoPublishedAt?: string } }>
  }
  const items = (piData.items || []).filter((i) => i.contentDetails?.videoId)
  if (items.length === 0) return []

  const videoIds = items.map((i) => i.contentDetails!.videoId!).join(",")
  const publishedMap = new Map<string, string | undefined>(
    items.map((i) => [i.contentDetails!.videoId!, i.contentDetails!.videoPublishedAt]),
  )

  // 2) Statistics por vídeo
  const vUrl = `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${videoIds}`
  const vRes = await fetch(vUrl, { headers })
  if (!vRes.ok) throw new Error(`youtube_videos_failed: ${await vRes.text().catch(() => "")}`)
  const vData = await vRes.json() as {
    items?: Array<{
      id: string
      statistics?: { viewCount?: string; likeCount?: string; commentCount?: string }
    }>
  }
  return (vData.items || []).map((v) => ({
    videoId:     v.id,
    publishedAt: publishedMap.get(v.id),
    views:       Number(v.statistics?.viewCount    || 0),
    likes:       Number(v.statistics?.likeCount    || 0),
    comments:    Number(v.statistics?.commentCount || 0),
  }))
}

// Analytics (demographics + watch metrics). Tudo best-effort: qualquer falha
// devolve campos undefined, NUNCA quebra o fluxo de connect.
async function fetchAnalytics(accessToken: string): Promise<{
  topCountry?: string
  ageRange?: string
  genderSplit?: string
  watchTimeMinutes?: number
  avgViewDurationSeconds?: number
  subsGained30d?: number
}> {
  const today = new Date()
  const end365 = today.toISOString().slice(0, 10)
  const start365 = new Date(today.getTime() - 365 * 86_400_000).toISOString().slice(0, 10)
  const start30  = new Date(today.getTime() - 30  * 86_400_000).toISOString().slice(0, 10)
  const start28  = new Date(today.getTime() - 28  * 86_400_000).toISOString().slice(0, 10)
  const headers = { Authorization: `Bearer ${accessToken}` }

  function urlOf(params: Record<string, string>): string {
    const u = new URL("https://youtubeanalytics.googleapis.com/v2/reports")
    u.search = new URLSearchParams({ ids: "channel==MINE", ...params }).toString()
    return u.toString()
  }

  // ----- 1) Age + gender (365d) -----
  let ageRange: string | undefined
  let genderSplit: string | undefined
  try {
    const r = await fetch(urlOf({
      startDate: start365, endDate: end365,
      metrics: "viewerPercentage", dimensions: "ageGroup,gender",
    }), { headers })
    if (r.ok) {
      const j = await r.json() as { rows?: Array<[string, string, number]> }
      const rows = j.rows || []
      if (rows.length > 0) {
        const byAge = new Map<string, number>()
        let fem = 0, male = 0
        for (const [ageRaw, gender, pct] of rows) {
          const age = ageRaw.replace(/^age/, "")
          byAge.set(age, (byAge.get(age) || 0) + Number(pct))
          if (gender === "female") fem += Number(pct)
          else if (gender === "male") male += Number(pct)
        }
        const top = [...byAge.entries()].sort((a, b) => b[1] - a[1])[0]
        if (top) ageRange = top[0]
        const total = fem + male
        if (total > 0) {
          genderSplit = `${Math.round((fem / total) * 100)}% F / ${Math.round((male / total) * 100)}% M`
        }
      }
    }
  } catch { /* swallow */ }

  // ----- 2) Top country (365d) -----
  let topCountry: string | undefined
  try {
    const r = await fetch(urlOf({
      startDate: start365, endDate: end365,
      metrics: "views", dimensions: "country",
      sort: "-views", maxResults: "1",
    }), { headers })
    if (r.ok) {
      const j = await r.json() as { rows?: Array<[string, number]> }
      const code = j.rows?.[0]?.[0]
      if (code) topCountry = code
    }
  } catch { /* swallow */ }

  // ----- 3) Watch time + avg view duration (últimos 28d) -----
  let watchTimeMinutes: number | undefined
  let avgViewDurationSeconds: number | undefined
  try {
    const r = await fetch(urlOf({
      startDate: start28, endDate: end365,
      metrics: "estimatedMinutesWatched,averageViewDuration",
    }), { headers })
    if (r.ok) {
      const j = await r.json() as { rows?: Array<[number, number]> }
      const row = j.rows?.[0]
      if (row) {
        watchTimeMinutes       = Math.round(row[0] || 0)
        avgViewDurationSeconds = Math.round(row[1] || 0)
      }
    }
  } catch { /* swallow */ }

  // ----- 4) Subs gained (últimos 30d) -----
  let subsGained30d: number | undefined
  try {
    const r = await fetch(urlOf({
      startDate: start30, endDate: end365,
      metrics: "subscribersGained",
    }), { headers })
    if (r.ok) {
      const j = await r.json() as { rows?: Array<[number]> }
      subsGained30d = Math.round(j.rows?.[0]?.[0] || 0)
    }
  } catch { /* swallow */ }

  return { topCountry, ageRange, genderSplit, watchTimeMinutes, avgViewDurationSeconds, subsGained30d }
}
