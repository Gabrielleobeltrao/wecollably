/**
 * Anti-spam pra envios manuais: bloqueia reenvio pro mesmo email
 * por X horas após o último outbound do usuário.
 *
 * Regra "conversa viva": se a marca **respondeu depois do último outbound**,
 * o cooldown é quebrado — a thread está engajada, o user pode responder na hora.
 *
 * Não tem nada a ver com follow-up automático.
 */
import mongoose from "mongoose"
import { Message } from "../models/message.js"

export const MANUAL_COOLDOWN_HOURS = Number(process.env.MANUAL_SEND_COOLDOWN_HOURS || 24)
export const MANUAL_COOLDOWN_MS = MANUAL_COOLDOWN_HOURS * 60 * 60 * 1000

export type CooldownStatus = {
  email: string
  allowed: boolean
  lastSentAt: Date | null
  lastReplyAt: Date | null   // última vez que a brand respondeu (libera cooldown se for > lastSentAt)
  nextAllowedAt: Date | null
  remainingMs: number
  cooldownHours: number
}

function normEmail(e: string) {
  return String(e || "").trim().toLowerCase()
}

/** Mapeia cada email pro status atual de cooldown. */
export async function getCooldownFor(userId: string, emails: string[]): Promise<CooldownStatus[]> {
  const list = [...new Set(emails.map(normEmail).filter(Boolean))]
  if (list.length === 0) return []

  let oid: mongoose.Types.ObjectId
  try { oid = new mongoose.Types.ObjectId(userId) }
  catch { return list.map(email => buildStatus(email, null, null)) }

  // Roda os 2 lookups em paralelo:
  //  - último outbound DO USER pra esse email
  //  - última inbound de QUALQUER usuário desse email (a brand respondeu)
  const [outboundAgg, inboundAgg] = await Promise.all([
    Message.aggregate([
      { $match: { userId: oid, direction: "outbound", toAddress: { $in: list } } },
      { $sort: { createdAt: -1 } },
      { $group: { _id: "$toAddress", at: { $first: "$createdAt" } } },
    ]),
    Message.aggregate([
      { $match: { userId: oid, direction: "inbound", fromAddress: { $in: list } } },
      { $sort: { createdAt: -1 } },
      { $group: { _id: "$fromAddress", at: { $first: "$createdAt" } } },
    ]),
  ])

  const outMap = new Map<string, Date>(outboundAgg.map((l: any) => [String(l._id), l.at]))
  const inMap  = new Map<string, Date>(inboundAgg.map((l: any) => [String(l._id), l.at]))
  return list.map(email => buildStatus(email, outMap.get(email) || null, inMap.get(email) || null))
}

function buildStatus(email: string, lastSentAt: Date | null, lastReplyAt: Date | null): CooldownStatus {
  const now = Date.now()
  // Uma resposta só libera o cooldown quando ocorreu DEPOIS do último envio.
  // Respostas antigas não podem liberar um novo outreach enviado recentemente.
  const repliedAfterLastSend = Boolean(lastReplyAt && (!lastSentAt || lastReplyAt.getTime() > lastSentAt.getTime()))
  if (repliedAfterLastSend) {
    return {
      email,
      allowed:        true,
      lastSentAt,
      lastReplyAt,
      nextAllowedAt:  null,
      remainingMs:    0,
      cooldownHours:  MANUAL_COOLDOWN_HOURS,
    }
  }
  const nextAllowedAt = lastSentAt ? new Date(lastSentAt.getTime() + MANUAL_COOLDOWN_MS) : null
  const remainingMs = nextAllowedAt ? Math.max(0, nextAllowedAt.getTime() - now) : 0
  return {
    email,
    allowed:        remainingMs === 0,
    lastSentAt,
    lastReplyAt,
    nextAllowedAt,
    remainingMs,
    cooldownHours:  MANUAL_COOLDOWN_HOURS,
  }
}

/** Atalho pra um único email. */
export async function checkCooldown(userId: string, email: string): Promise<CooldownStatus> {
  const r = await getCooldownFor(userId, [email])
  return r[0] || buildStatus(normEmail(email), null, null)
}
