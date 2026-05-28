// Tipos compartilhados pros provedores OAuth de redes sociais.
// Cada provider implementa a mesma interface e o controller trata
// todos do mesmo jeito.

export type SocialPlatform = "instagram" | "tiktok" | "youtube"

// Dados retornados após callback bem-sucedido e fetch de profile.
export type FetchedProfile = {
  accountId: string             // ID externo da plataforma
  handle: string                // @username
  followers: number
  mediaCount?: number           // posts/videos
  likesCount?: number           // total likes (TikTok)
  viewsCount?: number           // total views (YouTube)
  accountType?: string          // IG: BUSINESS/CREATOR/PERSONAL
  // Performance & audience auto-puxadas quando o provider expõe
  avgViews?: number             // média de views por post/vídeo
  engagementRate?: number       // % (0-100), só quando calculável
  likeRatio?: number            // % likes/views — TikTok-specific
  platformVerified?: boolean    // selo da própria plataforma (TT blue check, IG verified)
  topCountry?: string           // país da AUDIÊNCIA
  ageRange?: string             // ex: "25-34"
  genderSplit?: string          // ex: "70% F / 30% M"
  // Snippet/perfil
  bio?: string                  // bio/description do canal
  country?: string              // país do CANAL (snippet.country)
  topics?: string[]             // categorias/temas
  channelCreatedAt?: Date       // quando o canal foi criado
  lastUploadAt?: Date           // último upload (atividade)
  // Métricas de vídeos
  avgLikes?: number
  avgComments?: number
  // YouTube Analytics deep
  watchTimeMinutes?: number
  avgViewDurationSeconds?: number
  subsGained30d?: number
}

export type TokenSet = {
  accessToken: string
  refreshToken?: string         // só TikTok/YouTube
  expiresAt?: Date              // null = não expira (raro)
}

export interface SocialProvider {
  platform: SocialPlatform
  // URL pra redirect inicial do usuário (com state CSRF embarcado)
  buildAuthUrl(state: string): string
  // Troca o ?code do callback por tokens
  exchangeCode(code: string): Promise<TokenSet>
  // Busca dados de perfil usando o access token
  fetchProfile(accessToken: string): Promise<FetchedProfile>
  // (Opcional) revogar token no provider quando o user desconecta
  revoke?(accessToken: string): Promise<void>
  // Indica se o provider está com credenciais configuradas no env
  isConfigured(): boolean
}

export function redirectUriFor(platform: SocialPlatform): string {
  const base = (process.env.OAUTH_REDIRECT_BASE || process.env.APP_BASE_URL || "http://localhost:8181").replace(/\/+$/, "")
  return `${base}/social/${platform}/callback`
}
