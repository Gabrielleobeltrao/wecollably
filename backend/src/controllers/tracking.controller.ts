import { Request, Response } from "express"
import { EmailLog } from "../models/emailLog.js"
import { Message } from "../models/message.js"
import { Conversation } from "../models/conversation.js"
import { Brand, computeBrandScore } from "../models/brand.js"
import { MarketingSend, MarketingCampaign, EmailTrigger } from "../models/marketing.js"
import { AdminEmailMessage } from "../models/adminEmail.js"
import {
  classifyOpenSignal,
  OPEN_SIGNAL_BURST_WINDOW_MS,
  OPEN_SIGNAL_BURST_MESSAGE_COUNT,
} from "../services/openSignalClassifier.js"

const ONE_BY_ONE_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
  "base64"
)

export async function trackOpen(req: Request, res: Response) {
  try {
    const tid = String(req.query.tid || "")
    if (tid) {
      const now = new Date()
      const ip  = String(req.ip || "")
      const ua  = req.get("user-agent") || ""

      // Atualiza a Message da inbox e também procura o EmailLog histórico
      // (analytics legado), MarketingSend (campanhas) e a caixa administrativa.
      const [msg, log, mktSend, adminMessage] = await Promise.all([
        Message.findOne({ trackingId: tid }).select("_id firstOpenAt firstActionableOpenAt conversationId createdAt sentAt").lean(),
        EmailLog.findOne({ trackingId: tid }).select("_id firstOpenAt").lean(),
        MarketingSend.findOne({ trackingId: tid }).select("_id firstOpenAt campaignId triggerId").lean(),
        AdminEmailMessage.findOne({ trackingId: tid }).select("_id firstOpenAt").lean(),
      ])

      let actionableOpenRecorded = false
      if (msg) {
        let priorMessagesInBurst = 0
        if (ip && ua) {
          const burstCutoff = new Date(now.getTime() - OPEN_SIGNAL_BURST_WINDOW_MS)
          const previous = await Message.find({
            _id: { $ne: msg._id },
            direction: "outbound",
            openEvents: { $elemMatch: { ip, ua, at: { $gte: burstCutoff } } },
          }).select({ _id: 1 }).limit(OPEN_SIGNAL_BURST_MESSAGE_COUNT - 1).lean()
          priorMessagesInBurst = previous.length
        }

        const classified = classifyOpenSignal({
          sentAt: (msg as any).sentAt || (msg as any).createdAt,
          openedAt: now,
          userAgent: ua,
          priorMessagesInBurst,
        })
        const openEvent = {
          at: now,
          ip,
          ua,
          classification: classified.classification,
          reason: classified.reason,
          reasons: classified.reasons,
          secondsAfterSend: classified.secondsAfterSend,
          proxyHint: classified.proxyHint,
        }
        const msgUpdate: Record<string, any> = {
          $inc: { openSignalCount: 1 },
          $push: { openEvents: openEvent },
        }
        if (!(msg as any).firstOpenAt) msgUpdate.$set = { firstOpenAt: now }
        await Message.updateOne({ _id: msg._id }, msgUpdate)

        if (classified.followupEligible) {
          const marked = await Message.updateOne(
            { _id: msg._id, firstActionableOpenAt: null },
            { $set: { firstActionableOpenAt: now } },
          )
          actionableOpenRecorded = marked.modifiedCount === 1
        }
      }

      const logUpdate: Record<string, any> = {
        $push: { openEvents: { at: now, ip, ua } },
      }
      if (log && !log.firstOpenAt) logUpdate.$set = { firstOpenAt: now }

      await Promise.all([
        log ? EmailLog.updateOne({ _id: log._id }, logUpdate) : Promise.resolve(),
        adminMessage ? AdminEmailMessage.updateOne(
          { _id: adminMessage._id, firstOpenAt: null },
          { $set: { firstOpenAt: now } },
        ) : Promise.resolve(),
      ])

      // ===== MarketingSend (broadcasts / triggers) =====
      // Primeira abertura → firstOpenAt + incrementa campaign.stats.opened
      // (ou trigger.stats.totalOpened pra trigger-sourced).
      if (mktSend) {
        // Filtro condicional torna a operação idempotente mesmo quando o pixel
        // e o webhook do Resend chegam quase ao mesmo tempo.
        const marked = await MarketingSend.updateOne(
          { _id: mktSend._id, firstOpenAt: null },
          { $set: { firstOpenAt: now } },
        )
        if (marked.modifiedCount === 1) {
          if ((mktSend as any).campaignId) {
            await MarketingCampaign.updateOne(
              { _id: (mktSend as any).campaignId },
              { $inc: { "stats.opened": 1 } },
            ).catch(() => {})
          } else if ((mktSend as any).triggerId) {
            await EmailTrigger.updateOne(
              { _id: (mktSend as any).triggerId },
              { $inc: { "stats.totalOpened": 1 } },
            ).catch(() => {})
          }
        }
      }

      // ===== Brand stats and opened-no-reply follow-up =====
      if (msg && (msg as any).conversationId && actionableOpenRecorded) {
        const conv = await Conversation.findById((msg as any).conversationId)
          .select("_id brandId nextOnrFollowupAt onrSent openedNoreplyEnabled openedNoreplyDelayDays openedNoreplyMode openedNoreplyTemplateId openedNoreplyBody").lean() as any

        // Stats count actionable pixel signals once per message, not proof of a
        // human read. Signals flagged as automated are kept for audit only.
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

        if (conv?.openedNoreplyEnabled && !conv.onrSent) {
          const hasContent = conv.openedNoreplyMode === "template"
            ? !!conv.openedNoreplyTemplateId
            : !!String(conv.openedNoreplyBody || "").replace(/<[^>]*>/g, "").trim()
          if (hasContent) {
            const delayDays = Math.max(0, Math.min(14, Number(conv.openedNoreplyDelayDays ?? 2)))
            const fireAt = new Date(now.getTime() + delayDays * 86_400_000)
            await Conversation.updateOne(
              { _id: conv._id, onrSent: { $ne: true }, nextOnrFollowupAt: null },
              { $set: { nextOnrFollowupAt: fireAt, onrTriggerMessageId: msg._id } },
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

/**
 * Click tracking pra marketing emails.
 * GET /t/click?tid=<trackingId>&u=<base64url(targetUrl)>
 *
 * Decodifica `u`, registra o clique em MarketingSend.clicks[],
 * incrementa firstClickAt + counters do campaign/trigger, e 302 pro destino.
 * Falha de log nunca segura o redirect — UX > analytics.
 */
export async function trackClick(req: Request, res: Response) {
  const tid = String(req.query.tid || "")
  const uRaw = String(req.query.u || "")
  let target = ""
  try {
    // base64url → utf8. Validamos que é http(s) pra evitar open-redirect
    // arbitrário (javascript:, data:, etc.).
    const buf = Buffer.from(uRaw.replace(/-/g, "+").replace(/_/g, "/"), "base64")
    target = buf.toString("utf8")
    if (!/^https?:\/\//i.test(target)) target = ""
  } catch { target = "" }

  if (!target) return res.status(400).send("Invalid link")

  // Best-effort: registra clique e segue. Não bloqueia em caso de falha.
  ;(async () => {
    if (!tid) return
    try {
      const [send, adminMessage]: any[] = await Promise.all([
        MarketingSend.findOne({ trackingId: tid }).select("_id firstClickAt campaignId triggerId").lean(),
        AdminEmailMessage.findOne({ trackingId: tid }).select("_id firstClickAt").lean(),
      ])
      if (!send && !adminMessage) return
      const now = new Date()
      if (send) {
        const marked = await MarketingSend.updateOne(
          { _id: send._id, firstClickAt: null },
          { $set: { firstClickAt: now } },
        )
        await MarketingSend.updateOne(
          { _id: send._id },
          {
            $inc: { clickCount: 1 },
            $push: { clicks: { at: now, url: target, ip: req.ip, ua: req.get("user-agent") || "" } },
          },
        )
        if (marked.modifiedCount === 1) {
          if (send.campaignId) {
            await MarketingCampaign.updateOne(
              { _id: send.campaignId },
              { $inc: { "stats.clicked": 1 } },
            ).catch(() => {})
          } else if (send.triggerId) {
            await EmailTrigger.updateOne(
              { _id: send.triggerId },
              { $inc: { "stats.totalClicked": 1 } },
            ).catch(() => {})
          }
        }
      }
      if (adminMessage) {
        await AdminEmailMessage.updateOne(
          { _id: adminMessage._id, firstClickAt: null },
          { $set: { firstClickAt: now } },
        )
        await AdminEmailMessage.updateOne(
          { _id: adminMessage._id },
          { $inc: { clickCount: 1 }, $push: { clicks: { at: now, url: target } } },
        )
      }
    } catch (e) {
      console.error("[trackClick] log failed:", e)
    }
  })()

  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate")
  return res.redirect(302, target)
}
