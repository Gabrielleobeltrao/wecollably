type BrandReplyStats = {
  conversationCount?: number | null
  replyCount?: number | null
}

/** Reply rate das conversas iniciadas por creators, limitado ao intervalo válido. */
export function getBrandReplyRate(stats?: BrandReplyStats | null): number | null {
  const conversations = Number(stats?.conversationCount ?? 0)
  const replies = Number(stats?.replyCount ?? 0)
  if (!Number.isFinite(conversations) || conversations < 3) return null
  if (!Number.isFinite(replies) || replies <= 0) return 0

  return Math.min(100, Math.round((replies / conversations) * 100))
}
