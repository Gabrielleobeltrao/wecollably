import { Request, Response } from "express"
import { EmailLog } from "../models/emailLog.js"
import { Message } from "../models/message.js"
import { Conversation } from "../models/conversation.js"
import { Campaign } from "../models/campaign.js"
import { Brand, computeBrandScore } from "../models/brand.js"

const ONE_BY_ONE_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
  "base64"
)

export async function trackOpen(req: Request, res: Response) {
  try {
    const tid = String(req.query.tid || "")
    if (tid) {
      const now = new Date()
      const ip  = req.ip
      const ua  = req.get("user-agent") || ""

      // Atualiza Message (mostrado na thread do /inbox) — em paralelo
      // procura também o EmailLog histórico (mantido pro admin analytics).
      const [msg, log] = await Promise.all([
        Message.findOne({ trackingId: tid }).select("_id firstOpenAt conversationId").lean(),
        EmailLog.findOne({ trackingId: tid }).select("_id firstOpenAt").lean(),
      ])

      const isFirstOpen = !!(msg && !(msg as any).firstOpenAt)

      const msgUpdate: Record<string, any> = {
        $push: { openEvents: { at: now, ip, ua } },
      }
      if (msg && !(msg as any).firstOpenAt) msgUpdate.$set = { firstOpenAt: now }

      const logUpdate: Record<string, any> = {
        $push: { openEvents: { at: now, ip, ua } },
      }
      if (log && !log.firstOpenAt) logUpdate.$set = { firstOpenAt: now }

      await Promise.all([
        msg ? Message.updateOne({ _id: msg._id }, msgUpdate) : Promise.resolve(),
        log ? EmailLog.updateOne({ _id: log._id }, logUpdate) : Promise.resolve(),
      ])

      // ===== Campaign hooks (só dispara em FIRST open por message) =====
      // Updates de campaign não devem segurar a response do pixel; ficam atrás
      // do early-finish do GIF, mas await aqui pra evitar dropped writes em
      // ambientes serverless. Em prod com long-running processo, ok.
      if (msg && (msg as any).conversationId && isFirstOpen) {
        const conv = await Conversation.findById((msg as any).conversationId)
          .select("_id brandId campaignId nextOnrFollowupAt onrSent").lean() as any

        // Stats: incrementa openCount da brand na PRIMEIRA abertura de cada msg.
        // Conta uma vez por message (não por re-open) → mais fiel a "engajamento".
        if (conv?.brandId) {
          Brand.findByIdAndUpdate(conv.brandId, {
            $inc: { "stats.openCount": 1 },
            $set: { "stats.updatedAt": now },
          }, { new: true }).then((b) => {
            if (!b) return
            const newScore = computeBrandScore({
              conversationCount: b.stats?.conversationCount,
              replyCount:        b.stats?.replyCount,
              openCount:         b.stats?.openCount,
            })
            return Brand.updateOne({ _id: b._id }, { $set: { "stats.score": newScore } })
          }).catch((err) => console.error("[trackOpen] brand stats update failed:", err))
        }

        if (conv && conv.campaignId) {
          // Bump stats.totalOpened (uma vez por mensagem)
          await Campaign.updateOne(
            { _id: conv.campaignId },
            {
              $inc: { "stats.totalOpened": 1 },
              $push: { events: { kind: "sent", at: now, text: "Open detected", detail: String(msg._id) } },
            },
          )
          // Schedule ONR follow-up se a campaign tem openedNoreply.enabled
          // e ainda não foi enviado pra essa conv.
          const camp = await Campaign.findById(conv.campaignId).select("openedNoreply").lean() as any
          if (camp?.openedNoreply?.enabled && camp.openedNoreply.templateId && !conv.onrSent) {
            const delayDays = Number.isFinite(camp.openedNoreply.delayDays) ? camp.openedNoreply.delayDays : 2
            const fireAt = new Date(now.getTime() + delayDays * 86_400_000)
            await Conversation.updateOne(
              { _id: conv._id },
              { $set: { nextOnrFollowupAt: fireAt } },
            )
          }
        }
      }
    }
  } catch (e) {
    console.error("[trackOpen] error:", e)
  } finally {
    res.setHeader("Content-Type", "image/gif")
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate")
    res.status(200).send(ONE_BY_ONE_GIF)
  }
}
