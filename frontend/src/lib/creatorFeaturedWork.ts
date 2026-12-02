export type FeaturedVideoPlatform = "youtube" | "tiktok" | "instagram"

export type FeaturedVideoLink = {
  url: string
  platform: FeaturedVideoPlatform
  videoId: string
  embedUrl: string
  thumbnailUrl?: string
}

/** Client-side equivalent of backend validation; never use an arbitrary URL as an iframe source. */
export function parseFeaturedVideoLink(value: unknown): FeaturedVideoLink | null {
  const raw = String(value || "").trim()
  if (!raw || raw.length > 500) return null

  let parsed: URL
  try {
    parsed = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return null
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) return null

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "")
  const segments = parsed.pathname.split("/").filter(Boolean).map(segment => {
    try { return decodeURIComponent(segment) } catch { return segment }
  })

  if (["youtube.com", "m.youtube.com", "youtu.be"].includes(host)) {
    const videoId = host === "youtu.be"
      ? segments[0]
      : parsed.pathname === "/watch"
        ? parsed.searchParams.get("v") || ""
        : segments[0] === "shorts" || segments[0] === "embed" || segments[0] === "live"
          ? segments[1] || ""
          : ""
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null
    return {
      url: `https://www.youtube.com/watch?v=${videoId}`,
      platform: "youtube",
      videoId,
      embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0`,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    }
  }

  if (["instagram.com", "instagr.am"].includes(host)) {
    const kind = segments[0]?.toLowerCase()
    const shortcode = segments[1] || ""
    if (!(["p", "reel", "tv"] as string[]).includes(kind) || !/^[A-Za-z0-9_-]{1,64}$/.test(shortcode)) return null
    return {
      url: `https://www.instagram.com/${kind}/${shortcode}/`,
      platform: "instagram",
      videoId: shortcode,
      embedUrl: `https://www.instagram.com/${kind}/${shortcode}/embed/`,
    }
  }

  if (host === "tiktok.com") {
    const videoIndex = segments.findIndex(segment => segment.toLowerCase() === "video")
    const videoId = videoIndex >= 0 ? segments[videoIndex + 1] || "" : ""
    const creator = segments[videoIndex - 1] || ""
    if (!creator.startsWith("@") || !/^\d{10,25}$/.test(videoId)) return null
    return {
      url: `https://www.tiktok.com/${creator}/video/${videoId}`,
      platform: "tiktok",
      videoId,
      embedUrl: `https://www.tiktok.com/player/v1/${videoId}?autoplay=0&description=0&music_info=0`,
    }
  }

  return null
}

/** TikTok's app often copies a short share URL; the backend resolves it safely before saving. */
export function parseTikTokShareLink(value: unknown): FeaturedVideoLink | null {
  const raw = String(value || "").trim()
  if (!raw || raw.length > 500) return null

  let parsed: URL
  try {
    parsed = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return null
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) return null

  const host = parsed.hostname.toLowerCase()
  const path = parsed.pathname
  const isShortHost = host === "vm.tiktok.com" || host === "vt.tiktok.com"
  const isTikTokShortPath = ["tiktok.com", "www.tiktok.com", "m.tiktok.com"].includes(host)
    && /^\/t\/[A-Za-z0-9_-]{5,64}\/?$/.test(path)
  const isShortCodePath = isShortHost && /^\/[A-Za-z0-9_-]{5,64}\/?$/.test(path)
  if (!isTikTokShortPath && !isShortCodePath) return null

  return {
    url: parsed.toString(),
    platform: "tiktok",
    videoId: "",
    embedUrl: "",
  }
}
