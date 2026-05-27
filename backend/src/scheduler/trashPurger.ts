/**
 * Purge automático de Conversations soft-deleted há mais de TRASH_TTL_DAYS dias.
 * Roda 1x por dia via node-cron (registrado em server.ts).
 *
 * Apaga as messages relacionadas + as conversations.
 */
import cron from "node-cron"
import dayjs from "dayjs"
import { Conversation } from "../models/conversation.js"
import { Message } from "../models/message.js"
import { TRASH_TTL_DAYS } from "../controllers/inbox.controller.js"

export async function runTrashPurger() {
  const cutoff = dayjs().subtract(TRASH_TTL_DAYS, "day").toDate()
  const stale = await Conversation.find({ deletedAt: { $ne: null, $lt: cutoff } })
    .select({ _id: 1, userId: 1 })
    .limit(500)
    .lean() as any[]

  if (stale.length === 0) return
  const convIds = stale.map((c) => c._id)
  const msgRes  = await Message.deleteMany({ conversationId: { $in: convIds } })
  const convRes = await Conversation.deleteMany({ _id: { $in: convIds } })
  console.log(`[trashPurger] purged ${convRes.deletedCount} conversation(s) + ${msgRes.deletedCount} message(s) older than ${TRASH_TTL_DAYS}d`)
}

let running = false
export function scheduleTrashPurger() {
  // Roda diariamente às 03:15 (horário do servidor). Configurável via env.
  const expr = (process.env.TRASH_PURGE_CRON || "15 3 * * *").trim()
  if (!cron.validate(expr)) {
    console.error(`[scheduleTrashPurger] invalid cron "${expr}" — fallback to "15 3 * * *"`)
  }
  cron.schedule(cron.validate(expr) ? expr : "15 3 * * *", async () => {
    if (running) { console.log("[trashPurger] skip: previous run still in progress"); return }
    running = true
    const started = Date.now()
    console.log("[trashPurger] tick → starting")
    try {
      await runTrashPurger()
      console.log(`[trashPurger] done in ${Date.now() - started}ms`)
    } catch (err) {
      console.error("[trashPurger] error:", err)
    } finally {
      running = false
    }
  })
}

/** Roda uma vez ao subir o backend pra limpar atraso. */
export async function runTrashPurgerOnBoot() {
  try { await runTrashPurger() } catch (err) { console.error("[trashPurger boot] error:", err) }
}
