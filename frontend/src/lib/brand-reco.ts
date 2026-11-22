// src/lib/brand-reco.ts
import { listBrands, getBrand, listConversations, type Brand as ApiBrand, type BrandEmail } from "./api"
import { normalizeBrandEmails } from "./brand-normalize"

// ---------- utils ----------
const DAY = 24 * 60 * 60 * 1000
const now = () => Date.now()

export function hashStr(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

function daysSince(iso?: string) {
  if (!iso) return Infinity
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return Infinity
  return (now() - t) / DAY
}

function countProEmails(list: BrandEmail[]) {
  return list.reduce((acc, e) => acc + (e?.pro ? 1 : 0), 0)
}

// evita recomendar a mesma brand dentro do período
const LS_KEY = "featuredBrand.lastShownAt" // guarda { [brandId]: timestamp }
function getLastShownMap(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}") } catch { return {} }
}
function setLastShown(brandId: string) {
  const m = getLastShownMap()
  m[brandId] = now()
  localStorage.setItem(LS_KEY, JSON.stringify(m))
}
function isInCooldown(brandId: string, days = 14) {
  const m = getLastShownMap()
  const t = m[brandId]
  if (!t) return false
  return now() - t < days * DAY
}

// ---------- scoring ----------
type Scored = { brand: ApiBrand; score: number; why: Record<string, number> }

function scoreBrand(opts: {
  brand: ApiBrand
  recentHits: number // frequência em atividades
  recentRank: number // 0 = mais recente
  seed: string
}) : Scored {
  const b = normalizeBrandEmails(opts.brand)
  const why: Record<string, number> = {}

  // 1) atividade recente (peso maior)
  const recencyBoost = Math.max(0, 1 - opts.recentRank * 0.1)      // 1, 0.9, 0.8...
  const activityScore = opts.recentHits * 2.5 * recencyBoost
  why.activity = +activityScore.toFixed(2)

  // 2) completude de contato (emails + pro)
  const emailCount = Math.min(b.emailList.length, 6)               // cap
  const proCount = Math.min(countProEmails(b.emailList), 3)
  const contactScore = emailCount * 0.6 + proCount * 1.2
  why.contact = +contactScore.toFixed(2)

  // 3) frescor (updatedAt recente vence)
  const d = daysSince(b.updatedAt || b.createdAt)
  const freshnessScore = d === Infinity ? 0 : Math.max(0, 4 - d / 15) // ~ decai em ~2 meses
  why.freshness = +freshnessScore.toFixed(2)

  // 4) imagem (melhor UX)
  const imageScore = b.imageUrl ? 0.8 : 0
  why.image = +imageScore.toFixed(2)

  // 5) leve aleatoriedade determinística p/ empates
  const jitter = (hashStr(opts.seed + b._id) % 100) / 1000          // 0..0.099
  why.jitter = +jitter.toFixed(3)

  const score = activityScore + contactScore + freshnessScore + imageScore + jitter
  return { brand: b, score: +score.toFixed(3), why }
}

// ---------- main ----------
export async function recommendFeaturedBrand(user: { id?: string; firstName?: string }) {
  // 1) puxar conversas recentes p/ priorizar marcas tocadas (post-migração: Conversation = atividade)
  const recent = await listConversations({ limit: 30, globalLoading: false }).catch(() => ({ items: [] as any[], totalUnread: 0 }))
  const items: Array<{ brandId?: string; createdAt?: string }> = (recent?.items ?? []).map((c: any) => ({
    brandId: c.brandId,
    createdAt: c.lastMessageAt,
  }))

  // contar hits por brand e ordenar por recência
  const ordered = items.filter(i => i?.brandId).slice(0, 20) // até 20 com brandId
  const seen: Record<string, { hits: number; firstIdx: number }> = {}
  ordered.forEach((it, idx) => {
    const id = it.brandId!
    if (!seen[id]) seen[id] = { hits: 0, firstIdx: idx }
    seen[id].hits++
  })
  const recentBrandIds = Object.keys(seen)

  // 2) montar pool de candidatos
  //    - marcas das atividades recentes (getBrand)
  //    - + primeira página com busca por q (firstName)
  //    - + fallback primeira página sem filtro
  const seed = user.id || user.firstName || "seed"
  const [byActivity, listQ, listAll] = await Promise.all([
    Promise.all(recentBrandIds.map(id => getBrand(id, { globalLoading: false }).catch(() => null))),
    listBrands({ page: 1, q: user.firstName?.trim() || undefined, globalLoading: false }).catch(() => null),
    listBrands({ page: 1, globalLoading: false }).catch(() => null),
  ])

  const poolMap = new Map<string, ApiBrand>()

  byActivity.forEach(b => { if (b) poolMap.set(b._id, b) })
  ;(listQ?.data || []).forEach(b => poolMap.set(b._id, b))
  ;(listAll?.data || []).forEach(b => poolMap.set(b._id, b))

  const pool = Array.from(poolMap.values())
  if (pool.length === 0) return { brand: null, reason: "empty-pool" as const }

  // 3) pontuar e aplicar cooldown
  const scored: Scored[] = pool
    .filter(b => !isInCooldown(b._id, 14)) // não repetir a mesma brand por 14 dias
    .map(b => {
      const rh = seen[b._id]?.hits ?? 0
      const rr = seen[b._id]?.firstIdx ?? 999
      return scoreBrand({ brand: b, recentHits: rh, recentRank: rr, seed })
    })

  // se todos caíram no cooldown, libera o cooldown desta vez:
  const candidates = scored.length ? scored : pool.map(b => {
    const rh = seen[b._id]?.hits ?? 0
    const rr = seen[b._id]?.firstIdx ?? 999
    return scoreBrand({ brand: b, recentHits: rh, recentRank: rr, seed })
  })

  // 4) ordenar por score desc
  candidates.sort((a, b) => b.score - a.score)

  const winner = candidates[0]
  if (!winner) return { brand: null, reason: "no-winner" as const }

  // 5) marcar cooldown p/ próxima vez
  setLastShown(winner.brand._id)

  return { brand: winner.brand, score: winner.score, why: winner.why }
}
