import { Request, Response } from "express"
import { EmailLog } from "../models/emailLog.js"
import { Message } from "../models/message.js"
import { Conversation } from "../models/conversation.js"
import { Campaign } from "../models/campaign.js"
import { Brand, computeBrandScore } from "../models/brand.js"
import { MarketingSend, MarketingCampaign, EmailTrigger } from "../models/marketing.js"
import { AdminEmailMessage } from "../models/adminEmail.js"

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
      // procura também o EmailLog histórico (mantido pro admin analytics) e
      // o MarketingSend (pra opens de campaigns/triggers de marketing).
      const [msg, log, mktSend, adminMessage] = await Promise.all([
        Message.findOne({ trackingId: tid }).select("_id firstOpenAt conversationId").lean(),
        EmailLog.findOne({ trackingId: tid }).select("_id firstOpenAt").lean(),
        MarketingSend.findOne({ trackingId: tid }).select("_id firstOpenAt campaignId triggerId").lean(),
        AdminEmailMessage.findOne({ trackingId: tid }).select("_id firstOpenAt").lean(),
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

      // ===== Campaign hooks (só dispara em FIRST open por message) =====
      // Updates de campaign não devem segurar a response do pixel; ficam atrás
      // do early-finish do GIF, mas await aqui pra evitar dropped writes em
      // ambientes serverless. Em prod com long-running processo, ok.
      if (msg && (msg as any).conversationId && isFirstOpen) {
        const conv = await Conversation.findById((msg as any).conversationId)
          .select("_id brandId campaignId nextOnrFollowupAt onrSent openedNoreplyEnabled openedNoreplyDelayDays openedNoreplyMode openedNoreplyTemplateId openedNoreplyBody").lean() as any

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

        if (conv?.openedNoreplyEnabled && !conv.onrSent) {
          const hasContent = conv.openedNoreplyMode === "template"
            ? !!conv.openedNoreplyTemplateId
            : !!String(conv.openedNoreplyBody || "").replace(/<[^>]*>/g, "").trim()
          if (hasContent) {
            const delayDays = Math.max(0, Math.min(14, Number(conv.openedNoreplyDelayDays ?? 2)))
            const fireAt = new Date(now.getTime() + delayDays * 86_400_000)
            await Conversation.updateOne(
              { _id: conv._id, onrSent: { $ne: true }, nextOnrFollowupAt: null },
              { $set: { nextOnrFollowupAt: fireAt } },
            )
          }
        } else if (conv && conv.campaignId) {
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
          const camp = await Campaign.findById(conv.campaignId)
            .select("openedNoreply aiGeneration").lean() as any
          // Campanha com IA não tem template de ONR — o corpo é gerado na hora
          // do disparo, então basta o toggle estar ligado.
          const onrReady = camp?.openedNoreply?.enabled
            && (camp.aiGeneration?.enabled || !!camp.openedNoreply.templateId)
          if (onrReady && !conv.onrSent) {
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
