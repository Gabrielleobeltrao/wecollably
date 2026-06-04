// Constrói as variáveis de template a partir do creatorProfile + socialAccounts.
// Variáveis vazias quando o campo não tá preenchido — o fillPlaceholders
// engole o placeholder + whitespace anterior, então um template com
// "{{niche}} creator" vira só "creator" se niche estiver vazio.
//
// Suporta badge HTML "Verified" inline que SÓ renderiza se a conta
// foi conectada via OAuth (não em modo manual).

type SocialAccount = {
  connected?: boolean
  source?: "manual" | "oauth" | null
  verified?: boolean
  handle?: string | null
  followers?: number
  mediaCount?: number
  likesCount?: number
  viewsCount?: number
  avgViews?: number
  engagementRate?: number
  likeRatio?: number
  platformVerified?: boolean
  topCountry?: string | null
  ageRange?: string | null
  genderSplit?: string | null
  // Perfil
  bio?: string | null
  country?: string | null
  topics?: string[]
  channelCreatedAt?: string | Date | null
  lastUploadAt?: string | Date | null
  // Vídeos
  avgLikes?: number
  avgComments?: number
  // Analytics deep
  watchTimeMinutes?: number
  avgViewDurationSeconds?: number
  subsGained30d?: number
}

type AddressEntry = {
  label?: string
  country?: string
  city?: string
  street?: string
  number?: string
  complement?: string
  neighborhood?: string
  state?: string
  zipCode?: string
  isPrimary?: boolean
}

type UserLike = {
  city?: string
  country?: string
  address?: AddressEntry            // legado (single)
  addresses?: AddressEntry[]        // novo (multi)
  creatorProfile?: {
    niche?: string
    contentStyle?: string
    bio?: string
    languages?: string[]
  }
  socialAccounts?: {
    instagram?: SocialAccount
    tiktok?: SocialAccount
    youtube?: SocialAccount
  }
}

/**
 * Formata um endereço em uma única linha. Vazio se nada preenchido.
 * Ex: "Av. Paulista 1000, Apt 45 — Bela Vista, São Paulo, SP 01310-100, Brazil"
 */
function formatAddressOneLine(a: AddressEntry): string {
  if (!a) return ""
  const streetLine = [a.street, a.number].filter(Boolean).join(" ")
  const streetWithComp = [streetLine, a.complement].filter(Boolean).join(", ")
  const cityState = [a.city, a.state].filter(Boolean).join(", ")
  const cityStateZip = [cityState, a.zipCode].filter(Boolean).join(" ").trim()
  const tail = [a.neighborhood, cityStateZip, a.country].filter(Boolean).join(", ")
  return [streetWithComp, tail].filter(Boolean).join(" — ").trim()
}

/**
 * Formata um endereço em múltiplas linhas, HTML-friendly com <br>.
 * Útil quando o creator quer "Ship to:" seguido do bloco completo.
 */
function formatAddressBlock(a: AddressEntry): string {
  if (!a) return ""
  const line1 = [a.street, a.number].filter(Boolean).join(" ")
  const line2 = a.complement || ""
  const line3 = [a.neighborhood].filter(Boolean).join("")
  const line4 = [a.city, a.state, a.zipCode].filter(Boolean).join(" ").trim()
  const line5 = a.country || ""
  return [line1, line2, line3, line4, line5].filter(Boolean).join("<br>")
}

/**
 * Lista de TODOS os endereços formatados, com labels.
 * HTML-friendly — uma seção por endereço.
 */
function formatAllAddresses(list: AddressEntry[]): string {
  if (!list || list.length === 0) return ""
  return list
    .map((a) => {
      const label = (a.label || a.country || "Address").trim()
      const block = formatAddressBlock(a)
      if (!block) return ""
      return `<strong>${escapeHtml(label)}${a.isPrimary ? " ★" : ""}:</strong><br>${block}`
    })
    .filter(Boolean)
    .join("<br><br>")
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function verifiedBadge(label: string): string {
  return `<span style="display:inline-flex;align-items:center;gap:4px;font-size:12px;line-height:1;color:#5e51a8;background:#f0eaff;border:1px solid #e9e3ff;padding:3px 8px;border-radius:999px;font-weight:600;vertical-align:middle;margin:0 2px;font-family:Inter,Arial,sans-serif;">✓ Verified ${label}</span>`
}

// Blue check da própria plataforma (ex: TikTok blue check). Cor azul pra
// diferenciar do "Verified by WeCollably" (roxo). Renderiza inline.
function blueCheckBadge(label: string): string {
  return `<span style="display:inline-flex;align-items:center;gap:4px;font-size:12px;line-height:1;color:#fff;background:#1d9bf0;padding:3px 8px;border-radius:999px;font-weight:600;vertical-align:middle;margin:0 2px;font-family:Inter,Arial,sans-serif;">✓ ${label} Official</span>`
}

function formatFollowers(n?: number): string {
  if (!n || n < 0) return ""
  if (n < 1000) return String(n)
  if (n < 1_000_000) {
    const k = n / 1000
    return k >= 10 ? `${Math.round(k)}k` : `${k.toFixed(1).replace(/\.0$/, "")}k`
  }
  const m = n / 1_000_000
  return m >= 10 ? `${Math.round(m)}M` : `${m.toFixed(1).replace(/\.0$/, "")}M`
}

function formatPct(n?: number): string {
  if (!n || n < 0) return ""
  return `${Number(n).toFixed(1).replace(/\.0$/, "")}%`
}

function platformVars(prefix: string, acc: SocialAccount | undefined, label: string) {
  const a = acc || {}
  const connected = !!a.connected
  return {
    [`${prefix}Handle`]:      connected ? (a.handle || "") : "",
    [`${prefix}Followers`]:   connected ? formatFollowers(a.followers) : "",
    [`${prefix}AvgViews`]:    connected ? formatFollowers(a.avgViews) : "",
    [`${prefix}Engagement`]:  connected ? formatPct(a.engagementRate) : "",
    [`${prefix}TopCountry`]:  connected ? (a.topCountry || "") : "",
    [`${prefix}AgeRange`]:    connected ? (a.ageRange || "") : "",
    [`${prefix}GenderSplit`]: connected ? (a.genderSplit || "") : "",
    [`${prefix}Verified`]:    connected && a.verified ? verifiedBadge(label) : "",
    // Blue check oficial da própria plataforma (TikTok/IG verificada)
    [`${prefix}BlueCheck`]:   connected && a.platformVerified ? blueCheckBadge(label) : "",
  }
}

export function buildSocialVars(user: UserLike): Record<string, string> {
  const s = user.socialAccounts || {}
  const cp = user.creatorProfile || {}

  const totalReach =
    (s.instagram?.connected ? Number(s.instagram.followers || 0) : 0) +
    (s.tiktok?.connected    ? Number(s.tiktok.followers    || 0) : 0) +
    (s.youtube?.connected   ? Number(s.youtube.followers   || 0) : 0)

  const location = [user.city, user.country].filter(Boolean).join(", ")

  return {
    // Profile-level (creatorProfile)
    niche:        cp.niche        || "",
    contentStyle: cp.contentStyle || "",
    bio:          cp.bio          || "",
    languages:    Array.isArray(cp.languages) ? cp.languages.join(", ") : "",
    location,

    // Per-platform
    ...platformVars("instagram", s.instagram, "Instagram"),
    ...platformVars("tiktok",    s.tiktok,    "TikTok"),
    // YouTube usa "Channel"/"Subscribers" como aliases mais idiomáticos
    ...platformVars("youtube",   s.youtube,   "YouTube"),
    youtubeChannel:     s.youtube?.connected ? (s.youtube?.handle || "") : "",
    youtubeSubscribers: s.youtube?.connected ? formatFollowers(s.youtube?.followers) : "",

    // ===== Métricas calculadas per-platform =====
    // TikTok
    tiktokLikeRatio: s.tiktok?.connected && s.tiktok?.likeRatio
      ? formatPct(s.tiktok.likeRatio) : "",
    tiktokAvgLikes: s.tiktok?.connected && s.tiktok?.mediaCount
      ? formatFollowers(Math.round((s.tiktok.likesCount || 0) / s.tiktok.mediaCount)) : "",
    // YouTube — extras
    youtubeViewsPerSub: s.youtube?.connected && s.youtube?.followers
      ? formatFollowers(Math.round((s.youtube.viewsCount || 0) / s.youtube.followers)) : "",
    youtubeBio:                 s.youtube?.connected ? (s.youtube?.bio || "") : "",
    youtubeCountry:             s.youtube?.connected ? (s.youtube?.country || "") : "",
    youtubeTopics:              s.youtube?.connected && s.youtube?.topics?.length
      ? s.youtube.topics.join(", ") : "",
    youtubeChannelAge:          s.youtube?.connected && s.youtube?.channelCreatedAt
      ? formatYearsAgo(s.youtube.channelCreatedAt) : "",
    youtubeAvgLikes:            s.youtube?.connected ? formatFollowers(s.youtube?.avgLikes) : "",
    youtubeAvgComments:         s.youtube?.connected ? formatFollowers(s.youtube?.avgComments) : "",
    youtubeDaysSinceLastUpload: s.youtube?.connected && s.youtube?.lastUploadAt
      ? formatDaysAgo(s.youtube.lastUploadAt) : "",
    youtubeWatchTime:           s.youtube?.connected && s.youtube?.watchTimeMinutes
      ? formatWatchTime(s.youtube.watchTimeMinutes) : "",
    youtubeAvgViewDuration:     s.youtube?.connected && s.youtube?.avgViewDurationSeconds
      ? formatDuration(s.youtube.avgViewDurationSeconds) : "",

    // Agregado
    totalReach: totalReach > 0 ? formatFollowers(totalReach) : "",

    // ===== Addresses =====
    // Resolve o "primary" — primeiro com isPrimary, ou primeiro do array, ou
    // legado (user.address + user.city + user.country se array vazio).
    ...(() => {
      const list = Array.isArray(user.addresses) ? user.addresses : []
      const primary = list.find((a) => a.isPrimary) || list[0] || null
      // Fallback pro legado
      const legacy: AddressEntry | null = !primary && (user.address?.street || user.address?.zipCode || user.city || user.country) ? {
        ...user.address,
        city:    user.city || "",
        country: user.country || "",
      } : null
      const main = primary || legacy
      return {
        // Endereço principal (one-line, formato compacto pra inline em email)
        address:        main ? formatAddressOneLine(main) : "",
        // Endereço principal (multi-line HTML com <br>, formato pra "Ship to:")
        addressBlock:   main ? formatAddressBlock(main)   : "",
        // País do endereço principal — útil pra brand saber de onde shipear
        addressCountry: main?.country || user.country || "",
        // Label do endereço principal (ex: "Brazil home")
        addressLabel:   main?.label || "",
        // Lista de TODOS os endereços formatados, HTML com labels e separadores
        addresses:      list.length > 0 ? formatAllAddresses(list) : (legacy ? formatAllAddresses([{ ...legacy, label: "Primary", isPrimary: true }]) : ""),
      }
    })(),
  }
}

// ===== Formatters =====

function formatYearsAgo(d: string | Date): string {
  const dt = d instanceof Date ? d : new Date(d)
  if (isNaN(+dt)) return ""
  const years = (Date.now() - +dt) / (365.25 * 86_400_000)
  if (years < 1) return `${Math.round(years * 12)} months`
  return `${Math.round(years)} year${Math.round(years) === 1 ? "" : "s"}`
}

function formatDaysAgo(d: string | Date): string {
  const dt = d instanceof Date ? d : new Date(d)
  if (isNaN(+dt)) return ""
  const days = Math.round((Date.now() - +dt) / 86_400_000)
  if (days < 1) return "today"
  if (days === 1) return "1 day ago"
  if (days < 30) return `${days} days ago`
  if (days < 60) return "1 month ago"
  return `${Math.round(days / 30)} months ago`
}

// minutos → "12h" / "3.4k h"
function formatWatchTime(mins: number): string {
  const hours = mins / 60
  if (hours < 1) return `${Math.round(mins)} min`
  if (hours < 1000) return `${Math.round(hours)}h`
  return `${formatFollowers(Math.round(hours))} h`
}

// segundos → "3m 42s" / "45s"
function formatDuration(secs: number): string {
  if (secs < 60) return `${Math.round(secs)}s`
  const m = Math.floor(secs / 60)
  const s = Math.round(secs % 60)
  return s > 0 ? `${m}m ${s}s` : `${m}m`
}
