export type CreatorFeaturedVideoPlatform = "youtube" | "tiktok" | "instagram"

export type ParsedCreatorFeaturedVideo = {
  url: string
  platform: CreatorFeaturedVideoPlatform
  videoId: string
}

/** Accept only public, directly embeddable video/post URLs from supported platforms. */
export function parseCreatorFeaturedVideoUrl(value: unknown): ParsedCreatorFeaturedVideo | null {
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
    return { url: `https://www.youtube.com/watch?v=${videoId}`, platform: "youtube", videoId }
  }

  if (["instagram.com", "instagr.am"].includes(host)) {
    const kind = segments[0]?.toLowerCase()
    const shortcode = segments[1] || ""
    if (!(["p", "reel", "tv"] as string[]).includes(kind) || !/^[A-Za-z0-9_-]{1,64}$/.test(shortcode)) return null
    return { url: `https://www.instagram.com/${kind}/${shortcode}/`, platform: "instagram", videoId: shortcode }
  }

  if (host === "tiktok.com") {
    const videoIndex = segments.findIndex(segment => segment.toLowerCase() === "video")
    const videoId = videoIndex >= 0 ? segments[videoIndex + 1] || "" : ""
    const creator = segments[videoIndex - 1] || ""
    if (!creator.startsWith("@") || !/^\d{10,25}$/.test(videoId)) return null
    return { url: `https://www.tiktok.com/${creator}/video/${videoId}`, platform: "tiktok", videoId }
  }

  return null
}

function parseTikTokShareUrl(value: unknown): URL | null {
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
  const isShortHost = host === "vm.tiktok.com" || host === "vt.tiktok.com"
  const isTikTokShortPath = ["tiktok.com", "www.tiktok.com", "m.tiktok.com"].includes(host)
    && /^\/t\/[A-Za-z0-9_-]{5,64}\/?$/.test(parsed.pathname)
  const isShortCodePath = isShortHost && /^\/[A-Za-z0-9_-]{5,64}\/?$/.test(parsed.pathname)
  return isTikTokShortPath || isShortCodePath ? parsed : null
}

/** Resolve TikTok share links without allowing redirects to arbitrary hosts. */
export async function resolveCreatorFeaturedVideoUrl(value: unknown): Promise<ParsedCreatorFeaturedVideo | null> {
  const direct = parseCreatorFeaturedVideoUrl(value)
  if (direct) return direct

  let current = parseTikTokShareUrl(value)
  if (!current) return null

  const allowedHosts = new Set([
    "tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com",
  ])
  const redirectStatuses = new Set([301, 302, 303, 307, 308])

  for (let redirects = 0; redirects < 5; redirects += 1) {
    let response: Response
    try {
      response = await fetch(current.toString(), {
        method: "GET",
        redirect: "manual",
        headers: {
          accept: "text/html,application/xhtml+xml",
          "user-agent": "Mozilla/5.0 (compatible; WeCollablyProfile/1.0)",
        },
        signal: AbortSignal.timeout(5000),
      })
    } catch {
      return null
    }

    const location = response.headers.get("location")
    const isRedirect = redirectStatuses.has(response.status)
    try { await response.body?.cancel() } catch { /* redirect body is not needed */ }
    if (!isRedirect || !location) return null

    let next: URL
    try { next = new URL(location, current) }
    catch { return null }
    if (next.protocol !== "https:" || next.username || next.password || next.port || !allowedHosts.has(next.hostname.toLowerCase())) {
      return null
    }

    const resolved = parseCreatorFeaturedVideoUrl(next.toString())
    if (resolved?.platform === "tiktok") return resolved

    const nextShare = parseTikTokShareUrl(next.toString())
    if (!nextShare) return null
    current = nextShare
  }

  return null
}
