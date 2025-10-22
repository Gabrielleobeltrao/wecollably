// ./scheduler/reply-poller.ts
import cron from "node-cron"
import { runReplyPoller } from "../scheduler/replyPoller" // ajuste o path se for outro

let isReplyRunning = false

export async function runReplyPollerOnBoot() {
  if (isReplyRunning) return
  isReplyRunning = true
  const started = Date.now()
  console.log("[replyPoller] boot → iniciando runReplyPoller()")
  try {
    await runReplyPoller()
    console.log(`[replyPoller] boot concluído em ${Date.now() - started}ms`)
  } catch (err) {
    console.error("[replyPoller] boot erro:", err)
  } finally {
    isReplyRunning = false
  }
}

export function scheduleReplyPoller() {
  const expr = process.env.REPLY_CRON || process.env.FOLLOWUP_CRON || "*/20 * * * *"
  const tz = process.env.CRON_TZ || "America/New_York"

  if (!cron.validate(expr)) {
    console.error(`[scheduleReplyPoller] CRON inválida: "${expr}" – usando fallback "*/20 * * * *"`)
  }

  cron.schedule(
    expr,
    async () => {
      if (isReplyRunning) {
        console.log("[scheduleReplyPoller] skip: execução anterior ainda em andamento")
        return
      }
      isReplyRunning = true
      const started = Date.now()
      console.log("[scheduleReplyPoller] tick → iniciando runReplyPoller()")
      try {
        await runReplyPoller()
        console.log(`[scheduleReplyPoller] runReplyPoller() concluído em ${Date.now() - started}ms`)
      } catch (err) {
        console.error("[scheduleReplyPoller] erro:", err)
      } finally {
        isReplyRunning = false
      }
    },
    { timezone: tz }
  )

  console.log(`[scheduleReplyPoller] agendado com cron "${expr}" (TZ=${tz})`)
}