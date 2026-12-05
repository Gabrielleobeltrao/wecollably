import { Request, Response } from "express"
import mongoose from "mongoose"
import dayjs from "dayjs"
import { randomBytes } from "node:crypto"
import { User, isPlanUpgrade, PLAN_LIMITS } from "../models/user.js"
import { Brand } from "../models/brand.js"
import { Conversation } from "../models/conversation.js"
import { Message } from "../models/message.js"
import { AiUsageLog } from "../models/aiUsageLog.js"
import { Campaign } from "../models/campaign.js"
import { AffiliateAttribution } from "../models/affiliateAttribution.js"
import { AffiliatePayment } from "../models/affiliatePayment.js"
import { AffiliateSupportCode } from "../models/affiliateSupportCode.js"
import { AffiliateWithdrawal } from "../models/affiliateWithdrawal.js"
import { PwaInstallation, WEB_PUSH_PREFERENCE_DEFAULTS, WebPushPreference, WebPushSubscription } from "../models/webPush.js"
import { getStripeRevenue } from "../services/stripeRevenue.js"
import { getStripeLifetimeRevenue } from "../services/stripeLifetimeRevenue.js"
import { getResendUsage } from "../services/resendUsage.js"
import { ensureAffiliateReferralCode } from "../services/affiliateCode.js"
import { hashAffiliateToken } from "../services/affiliateAttribution.js"
import { createAffiliateSupportCode, ensureAffiliateSupportCode } from "../services/affiliateSupportCodes.js"
import { isAffiliateAccessEnabled } from "../services/affiliateAccess.js"
import { AFFILIATE_COMMISSION_RATE_BPS, backfillAffiliatePaymentCommissions, getAffiliateCommissionRateBps } from "../services/affiliateCommission.js"
import { sanitizeFollowupSettings } from "../lib/followupLimits.js"
import { validateUsername, normalizeUsername, isUsernameAvailable } from "../lib/username.js"
import { buildQuotaUsageCarryoverSet, getBillableEmailUsage } from "../services/emailQuotaUsage.js"
import { getMailDomain } from "../services/adminEmail.js"
import { getAdminAffiliateWithdrawalSummary, getAdminUserAffiliateWithdrawals } from "./affiliateWithdrawal.controller.js"
import { sendProfilePhoto } from "./creatorProfile.controller.js"

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function affiliateLinkForCode(code: string | null | undefined): string | null {
  if (!code) return null
  const base = String(process.env.FRONT_BASE_URL || "http://localhost:5180").trim().replace(/\/+$/, "")
  const url = new URL(base)
  url.searchParams.set("ref", code)
  return url.toString()
}

/**
 * Tira o pixel de open-tracking do HTML antes de servir pro admin —
 * senão o browser do admin "abre" o email quando ele inspeciona o log
 * e infla o openCount / agenda ONR follow-up indevidamente.
 * Casa qualquer <img src=".../t/open.gif?tid=...">.
 */
function stripTrackingPixel(html: string): string {
  if (!html) return html
  return html.replace(/<img\b[^>]*\/t\/open\.gif[^>]*>/gi, "")
}

/** Resume estado de uma conta social do user. Retorna "none" se nunca foi
 *  tocada, "manual" se preencheu números à mão, "oauth" se conectou via
 *  OAuth (selo Verified). Usado no admin user detail pra dar visibilidade. */
function socialState(s: any): "none" | "manual" | "oauth" {
  if (!s) return "none"
  if (s.connected && s.source === "oauth") return "oauth"
  if (s.handle || s.followers > 0) return "manual"
  return "none"
}

/**
 * GET /admin/overview
 * Stats agregadas pro dashboard de admin.
 */
export async function getOverview(req: Request, res: Response) {
  try {
    const now = new Date()
    const fromStr = String(req.query.from || "").trim()
    const toStr   = String(req.query.to   || "").trim()
    let rangeDays: number
    let rangeStart: Date
    let rangeEnd:   Date = now
    if (fromStr && toStr && /^\d{4}-\d{2}-\d{2}$/.test(fromStr) && /^\d{4}-\d{2}-\d{2}$/.test(toStr)) {
      const from = dayjs(fromStr).startOf("day")
      const to   = dayjs(toStr).endOf("day")
      if (from.isValid() && to.isValid() && to.isAfter(from)) {
        rangeStart = from.toDate()
        rangeEnd   = to.toDate()
        rangeDays  = Math.min(365, Math.max(1, to.diff(from, "day") + 1))
      } else {
        rangeDays  = 30
        rangeStart = dayjs(now).subtract(30, "day").toDate()
      }
    } else {
      const rawDays = parseInt(String(req.query.days || "30"), 10)
      rangeDays  = [7, 30, 90].includes(rawDays) ? rawDays : 30
      rangeStart = dayjs(now).subtract(rangeDays, "day").toDate()
    }
    const monthStart = dayjs().startOf("month").toDate()
    const lastMonthStart = dayjs().subtract(1, "month").startOf("month").toDate()
    const oneHourAgo = dayjs(now).subtract(1, "hour").toDate()
    const oneDayAgo  = new Date(now.getTime() - 24 * 60 * 60 * 1000)
    const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
    const thirtyDaysAgo = dayjs(now).subtract(30, "day").toDate()

    // Sessions collection (better-auth) — usamos mongoose direto
    const sessionsModel = mongoose.connection.collection("sessions")

    const [
      // User
      totalUsers,
      newUsersThisMonth,
      newUsersLastMonth,
      usersByRole,
      usersByPlan,
      usersByPlanAndKind,
      giftsExpiringSoonCount,
      verifiedUsers,
      // Brand
      totalBrands,
      brandsThisMonth,
      brandsWithProEmails,
      brandEmailsAgg,         // total email addresses + avg
      topTagsAgg,             // top tags usadas em brands
      // Conversation
      totalConversations,
      conversationsByStatus,
      conversationsThisMonth,
      conversationsWithReply, // pra reply rate
      followupConvs,          // conversations com follow-up agendado/enviado
      // Message
      outboundThisMonth,
      inboundThisMonth,
      totalOutbound,
      totalInbound,
      failedThisMonth,
      outboundLast24h,
      outboundLast7d,
      outboundLast30d,
      outboundAllTime,
      inboundLast24h,
      inboundLast7d,
      inboundLast30d,
      emailTrafficAgg,
      // Top brands & creators
      topBrandsAgg,
      topCreatorsAgg,
      // Recent
      recentUsers,
      recentBrands,
      // Activity (sessions BA)
      onlineNowAgg,
      dau,
      wau,
      mau,
      activeSessionsCount,
      signupsTrendAgg,
      outboundTrendAgg,
      inboundTrendAgg,
      subsByStatusAgg,
      newProInRange,
      endingSoonCount,
      uniqueTagsCount,
      aiUsageLifetimeAgg,
      aiUsageMonthAgg,
      aiUsage24hAgg,
      aiUsage7dAgg,
      aiUsage30dAgg,
      aiActiveUsersRangeAgg,
      aiTrendDailyAgg,
      aiTopConsumersAgg,
      // ===== Email validity (lifetime) =====
      deliveredLifetime,
      bouncedLifetime,
      openedLifetime,
      // ===== Access log (Better Auth sessions) =====
      // Sessions agregadas: lifetime, in-range, today/week/month, trend, top users.
      // Sem instrumentação extra — só leitura da coleção `sessions` do BA.
      accessLifetimeAgg,
      accessRangeAgg,
      accessLoginsTodayCount,
      accessLoginsWeekCount,
      accessLoginsMonthCount,
      accessTrendDailyAgg,
      accessTopEngagedAgg,
      accessRecentSessionsArr,
      resendUsage,
      appInstallUserIds,
      pushUserIds,
      registeredPushDevices,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ createdAt: { $gte: monthStart } }),
      User.countDocuments({ createdAt: { $gte: lastMonthStart, $lt: monthStart } }),
      User.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]),
      User.aggregate([{ $group: { _id: "$plan", count: { $sum: 1 } } }]),
      // Quebra os users em buckets `paid` (Stripe ativo/trialing — receita
      // real) vs `gifted` (grant manual do admin, planGrantedAt setado, sem
      // sub Stripe ativa) vs `free`. Isso é o que separa MRR real de
      // presentes que não geram receita.
      //
      // "paid" exige stripe.status ativo/trialing E subscriptionId != null —
      // só ter "active" sem sub ID é estado órfão (scripts antigos / seeds /
      // webhook quebrado). Sem o ID, não tem sub real no Stripe.
      User.aggregate([
        {
          $project: {
            plan: 1,
            kind: {
              $cond: [
                { $and: [
                  { $in: ["$stripe.status", ["active", "trialing"]] },
                  { $ne: ["$stripe.subscriptionId", null] },
                ] },
                "paid",
                {
                  $cond: [
                    { $and: [
                      { $ne: ["$planGrantedAt", null] },
                      { $in: ["$plan", ["pro", "plus", "max"]] },
                    ] },
                    "gifted",
                    "free",
                  ],
                },
              ],
            },
          },
        },
        { $group: { _id: { plan: "$plan", kind: "$kind" }, count: { $sum: 1 } } },
      ]),
      // Grants expirando nos próximos 7 dias — admin pode renovar antes
      // do scheduler reverter pra free.
      User.countDocuments({
        planExpiresAt: { $gte: now, $lte: dayjs(now).add(7, "day").toDate() },
      }),
      User.countDocuments({ emailVerified: true }),
      Brand.countDocuments(),
      Brand.countDocuments({ createdAt: { $gte: monthStart } }),
      Brand.countDocuments({ "emailList.pro": true }),
      Brand.aggregate([
        { $project: { count: { $size: { $ifNull: ["$emailList", []] } } } },
        { $group: { _id: null, total: { $sum: "$count" }, brands: { $sum: 1 }, avg: { $avg: "$count" } } },
      ]),
      Brand.aggregate([
        { $unwind: "$tags" },
        { $match: { tags: { $ne: "" } } },
        { $group: { _id: "$tags", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 8 },
      ]),
      Conversation.countDocuments(),
      Conversation.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      Conversation.countDocuments({ createdAt: { $gte: monthStart } }),
      Conversation.countDocuments({ status: "replied" }),
      Conversation.countDocuments({ $or: [{ followupIndex: { $gt: 0 } }, { nextFollowupAt: { $ne: null } }] }),
      Message.countDocuments({ direction: "outbound", createdAt: { $gte: monthStart } }),
      Message.countDocuments({ direction: "inbound",  createdAt: { $gte: monthStart } }),
      Message.countDocuments({ direction: "outbound" }),
      Message.countDocuments({ direction: "inbound" }),
      Message.countDocuments({ direction: "outbound", status: { $in: ["failed", "bounced"] }, createdAt: { $gte: monthStart } }),
      // Quick-usage snapshot: sent outbound messages in rolling 24h / 7d.
      // Failed and still-queued messages are excluded; bounced messages were
      // accepted by the provider and count as dispatched.
      Message.countDocuments({
        direction: "outbound",
        status: { $in: ["sent", "delivered", "bounced"] },
        createdAt: { $gte: oneDayAgo },
      }),
      Message.countDocuments({
        direction: "outbound",
        status: { $in: ["sent", "delivered", "bounced"] },
        createdAt: { $gte: oneWeekAgo },
      }),
      Message.countDocuments({
        direction: "outbound",
        status: { $in: ["sent", "delivered", "bounced"] },
        createdAt: { $gte: thirtyDaysAgo },
      }),
      Message.countDocuments({
        direction: "outbound",
        status: { $in: ["sent", "delivered", "bounced"] },
      }),
      Message.countDocuments({ direction: "inbound", createdAt: { $gte: oneDayAgo } }),
      Message.countDocuments({ direction: "inbound", createdAt: { $gte: oneWeekAgo } }),
      Message.countDocuments({ direction: "inbound", createdAt: { $gte: thirtyDaysAgo } }),
      Message.aggregate(buildInboxEmailTrafficPipeline({ monthStart, oneDayAgo, oneWeekAgo, thirtyDaysAgo })).catch(() => []),
      // Top 5 brands by # conversations
      Conversation.aggregate([
        { $group: { _id: "$brandId", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 },
        { $lookup: { from: "brands", localField: "_id", foreignField: "_id", as: "brand" } },
        { $unwind: { path: "$brand", preserveNullAndEmptyArrays: true } },
        { $project: { _id: 0, brandId: "$_id", count: 1, name: "$brand.name", imageMime: "$brand.imageMime" } },
      ]),
      // Top 5 creators by outbound count
      Message.aggregate([
        { $match: { direction: "outbound", provider: { $ne: "internal" } } },
        { $group: { _id: "$userId", sent: { $sum: 1 } } },
        { $sort: { sent: -1 } },
        { $limit: 5 },
        { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "u" } },
        { $unwind: { path: "$u", preserveNullAndEmptyArrays: true } },
        { $project: { _id: 0, userId: "$_id", sent: 1, name: "$u.name", firstName: "$u.firstName", lastName: "$u.lastName", email: "$u.email", plan: "$u.plan" } },
      ]),
      User.find().sort({ createdAt: -1 }).limit(5)
        .select({ email: 1, firstName: 1, lastName: 1, name: 1, role: 1, plan: 1, createdAt: 1 })
        .lean(),
      Brand.find().sort({ createdAt: -1 }).limit(5)
        .select({ name: 1, tags: 1, createdAt: 1, imageMime: 1 })
        .lean(),
      // Online now: sessions ainda válidas (expiresAt > now) E criadas/atualizadas na última hora
      sessionsModel.aggregate([
        { $match: {
          expiresAt: { $gt: now },
          $or: [{ updatedAt: { $gte: oneHourAgo } }, { createdAt: { $gte: oneHourAgo } }],
        } },
        { $group: { _id: "$userId" } },
        { $count: "n" },
      ]).toArray().catch(() => [{ n: 0 }]),
      // DAU/WAU/MAU: usuários únicos com session.createdAt OU updatedAt na janela
      sessionsModel.aggregate([
        { $match: { $or: [{ updatedAt: { $gte: oneDayAgo } }, { createdAt: { $gte: oneDayAgo } }] } },
        { $group: { _id: "$userId" } }, { $count: "n" },
      ]).toArray().catch(() => [{ n: 0 }]),
      sessionsModel.aggregate([
        { $match: { $or: [{ updatedAt: { $gte: oneWeekAgo } }, { createdAt: { $gte: oneWeekAgo } }] } },
        { $group: { _id: "$userId" } }, { $count: "n" },
      ]).toArray().catch(() => [{ n: 0 }]),
      sessionsModel.aggregate([
        { $match: { $or: [{ updatedAt: { $gte: thirtyDaysAgo } }, { createdAt: { $gte: thirtyDaysAgo } }] } },
        { $group: { _id: "$userId" } }, { $count: "n" },
      ]).toArray().catch(() => [{ n: 0 }]),
      // Total active sessions (não expiradas)
      sessionsModel.countDocuments({ expiresAt: { $gt: now } }).catch(() => 0),
      // Trends — selected range (daily buckets)
      User.aggregate([
        { $match: { createdAt: { $gte: rangeStart, $lte: rangeEnd } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 } } },
      ]),
      Message.aggregate([
        { $match: { direction: "outbound", createdAt: { $gte: rangeStart, $lte: rangeEnd } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 } } },
      ]),
      Message.aggregate([
        { $match: { direction: "inbound", createdAt: { $gte: rangeStart, $lte: rangeEnd } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 } } },
      ]),
      // Subscriptions por { plan, status } — usado pra byStatus, byPlan e mrrByPlan.
      // Exige subscriptionId pra ignorar docs órfãos (status sem sub real).
      User.aggregate([
        { $match: { "stripe.status": { $ne: null }, "stripe.subscriptionId": { $ne: null } } },
        { $group: { _id: { plan: "$plan", status: "$stripe.status" }, count: { $sum: 1 } } },
      ]),
      // New paid upgrades in selected range — usa stripe.firstActiveAt (setado no webhook na 1ª ativação).
      // Exige subscriptionId pra ignorar docs órfãos com firstActiveAt fake.
      User.countDocuments({
        "stripe.firstActiveAt": { $gte: rangeStart, $lte: rangeEnd },
        "stripe.subscriptionId": { $ne: null },
      }),
      // Subs ending in next 7 days — qualquer plano pago
      User.countDocuments({
        plan: { $in: ["pro", "plus", "max"] },
        "stripe.status": "active",
        "stripe.currentPeriodEnd": { $gte: now, $lte: dayjs(now).add(7, "day").toDate() },
      }),
      // Distinct tags across all brands (real count, não capado em 8)
      Brand.distinct("tags").then((arr: any[]) => arr.filter(t => t && String(t).trim() !== "").length).catch(() => 0),
      // ===== AI usage (LLM calls) =====
      // Total lifetime: { calls, tokens, credits }
      AiUsageLog.aggregate([
        { $group: {
          _id: null,
          calls:           { $sum: 1 },
          promptTokens:    { $sum: "$tokens.prompt" },
          completionTokens:{ $sum: "$tokens.completion" },
          totalTokens:     { $sum: "$tokens.total" },
          credits:         { $sum: "$credits.cost" },
        } },
      ]).catch(() => []),
      // This month
      AiUsageLog.aggregate([
        { $match: { createdAt: { $gte: monthStart } } },
        { $group: {
          _id: null,
          calls:        { $sum: 1 },
          totalTokens:  { $sum: "$tokens.total" },
          credits:      { $sum: "$credits.cost" },
        } },
      ]).catch(() => []),
      // Last 24h
      AiUsageLog.aggregate([
        { $match: { createdAt: { $gte: oneDayAgo } } },
        { $group: {
          _id: null,
          calls:        { $sum: 1 },
          promptTokens: { $sum: "$tokens.prompt" },
          completionTokens: { $sum: "$tokens.completion" },
          totalTokens:  { $sum: "$tokens.total" },
          credits:      { $sum: "$credits.cost" },
        } },
      ]).catch(() => []),
      // Last 7 days — static quick snapshot, independent of chart range filter.
      AiUsageLog.aggregate([
        { $match: { createdAt: { $gte: oneWeekAgo } } },
        { $group: {
          _id: null,
          calls:        { $sum: 1 },
          promptTokens: { $sum: "$tokens.prompt" },
          completionTokens: { $sum: "$tokens.completion" },
          totalTokens:  { $sum: "$tokens.total" },
          credits:      { $sum: "$credits.cost" },
        } },
      ]).catch(() => []),
      // Last 30 days — quick usage snapshot, independent of chart range.
      AiUsageLog.aggregate([
        { $match: { createdAt: { $gte: thirtyDaysAgo } } },
        { $group: {
          _id: null,
          calls:        { $sum: 1 },
          promptTokens: { $sum: "$tokens.prompt" },
          completionTokens: { $sum: "$tokens.completion" },
          totalTokens:  { $sum: "$tokens.total" },
          credits:      { $sum: "$credits.cost" },
        } },
      ]).catch(() => []),
      // Active AI users (distinct userId within range)
      AiUsageLog.aggregate([
        { $match: { createdAt: { $gte: rangeStart, $lte: rangeEnd } } },
        { $group: { _id: "$userId" } },
        { $count: "n" },
      ]).catch(() => [{ n: 0 }]),
      // Trend — daily calls in selected range
      AiUsageLog.aggregate([
        { $match: { createdAt: { $gte: rangeStart, $lte: rangeEnd } } },
        { $group: {
          _id:     { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          count:   { $sum: 1 },
          credits: { $sum: "$credits.cost" },
        } },
      ]).catch(() => []),
      // Top 5 consumers by credits (range)
      AiUsageLog.aggregate([
        { $match: { createdAt: { $gte: rangeStart, $lte: rangeEnd } } },
        { $group: { _id: "$userId", credits: { $sum: "$credits.cost" }, calls: { $sum: 1 } } },
        { $sort: { credits: -1 } },
        { $limit: 5 },
        { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "u" } },
        { $unwind: { path: "$u", preserveNullAndEmptyArrays: true } },
        { $project: { _id: 0, userId: "$_id", credits: 1, calls: 1, name: "$u.name", firstName: "$u.firstName", lastName: "$u.lastName", email: "$u.email", plan: "$u.plan" } },
      ]).catch(() => []),
      // Email validity lifetime — status="delivered" / "bounced" + firstOpenAt
      Message.countDocuments({ direction: "outbound", status: "delivered" }),
      Message.countDocuments({ direction: "outbound", status: "bounced" }),
      Message.countDocuments({ direction: "outbound", firstOpenAt: { $ne: null } }),
      // Sessions — lifetime: total logins + usuários únicos que já entraram
      // + duração média de sessão (proxy de tempo na plataforma).
      sessionsModel.aggregate([
        { $group: {
          _id: null,
          totalLogins:    { $sum: 1 },
          totalTimeMs:    { $sum: { $subtract: ["$updatedAt", "$createdAt"] } },
        } },
      ]).toArray().catch(() => []),
      // Sessions — in-range (mesma janela usada nos trends de signups/messages)
      sessionsModel.aggregate([
        { $match: { createdAt: { $gte: rangeStart, $lte: rangeEnd } } },
        { $group: {
          _id: null,
          logins:        { $sum: 1 },
          totalTimeMs:   { $sum: { $subtract: ["$updatedAt", "$createdAt"] } },
        } },
      ]).toArray().catch(() => []),
      // Logins quick buckets (hoje / 7d / mês corrente)
      sessionsModel.countDocuments({ createdAt: { $gte: oneDayAgo } }).catch(() => 0),
      sessionsModel.countDocuments({ createdAt: { $gte: oneWeekAgo } }).catch(() => 0),
      sessionsModel.countDocuments({ createdAt: { $gte: monthStart } }).catch(() => 0),
      // Trend diário de logins na janela selecionada
      sessionsModel.aggregate([
        { $match: { createdAt: { $gte: rangeStart, $lte: rangeEnd } } },
        { $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          count: { $sum: 1 },
        } },
      ]).toArray().catch(() => []),
      // Top 5 usuários por tempo total na plataforma (lifetime, soma das sessões).
      // userId no BA fica como string; convertemos pra ObjectId no $lookup.
      sessionsModel.aggregate([
        { $group: {
          _id: "$userId",
          totalTimeMs:   { $sum: { $subtract: ["$updatedAt", "$createdAt"] } },
          sessionCount:  { $sum: 1 },
          lastLoginAt:   { $max: "$createdAt" },
        } },
        { $sort: { totalTimeMs: -1 } },
        { $limit: 5 },
        // BA grava userId como string; converte pra ObjectId pra casar com users._id
        { $addFields: {
          _userOid: { $convert: { input: "$_id", to: "objectId", onError: null, onNull: null } },
        } },
        { $lookup: { from: "users", localField: "_userOid", foreignField: "_id", as: "u" } },
        { $unwind: { path: "$u", preserveNullAndEmptyArrays: true } },
        { $project: {
          _id: 0,
          userId: "$_id",
          totalTimeMs: 1,
          sessionCount: 1,
          lastLoginAt: 1,
          name:      "$u.name",
          firstName: "$u.firstName",
          lastName:  "$u.lastName",
          email:     "$u.email",
          plan:      "$u.plan",
        } },
      ]).toArray().catch(() => []),
      // Últimos logins por usuário distinto (10 users únicos mais recentes).
      // Sessões adicionais do mesmo user (signup → autoSignInAfterVerification
      // → reload, etc.) ficam visíveis no card individual em /adm/users.
      sessionsModel.aggregate([
        { $sort: { createdAt: -1 } },
        { $group: {
          _id: "$userId",
          loginAt:        { $first: "$createdAt" },
          lastActivityAt: { $first: "$updatedAt" },
          expiresAt:      { $first: "$expiresAt" },
        } },
        { $sort: { loginAt: -1 } },
        { $limit: 10 },
        { $addFields: {
          _userOid: { $convert: { input: "$_id", to: "objectId", onError: null, onNull: null } },
        } },
        { $lookup: { from: "users", localField: "_userOid", foreignField: "_id", as: "u" } },
        { $unwind: { path: "$u", preserveNullAndEmptyArrays: true } },
        { $project: {
          _id: 0,
          userId: "$_id",
          loginAt: 1,
          lastActivityAt: 1,
          expiresAt: 1,
          name:      "$u.name",
          firstName: "$u.firstName",
          lastName:  "$u.lastName",
          email:     "$u.email",
          plan:      "$u.plan",
        } },
      ]).toArray().catch(() => []),
      getResendUsage(),
      PwaInstallation.distinct("userId").catch(() => []),
      WebPushSubscription.distinct("userId", { active: true }).catch(() => []),
      WebPushSubscription.countDocuments({ active: true }).catch(() => 0),
    ]) as any

    // Normaliza buckets
    const roleMap: Record<string, number> = { Creator: 0, Adm: 0 }
    for (const r of usersByRole as any[]) {
      const k = String(r._id || "Unknown")
      roleMap[k] = (roleMap[k] || 0) + r.count
    }
    const planMap: Record<string, number> = { free: 0, pro: 0 }
    for (const p of usersByPlan as any[]) {
      const k = String(p._id || "free")
      planMap[k] = (planMap[k] || 0) + p.count
    }
    // Quebra os users de plano pago em "paying" (Stripe real) vs "gifted"
    // (grant manual do admin). Soma → users.byPlan total.
    const byPlanPaid:   Record<"pro" | "plus" | "max", number> = { pro: 0, plus: 0, max: 0 }
    const byPlanGifted: Record<"pro" | "plus" | "max", number> = { pro: 0, plus: 0, max: 0 }
    for (const r of usersByPlanAndKind as any[]) {
      const plan = String(r?._id?.plan || "free") as "pro" | "plus" | "max" | "free"
      const kind = String(r?._id?.kind || "free")
      if (plan === "free") continue
      if (kind === "paid")   byPlanPaid[plan]   = (byPlanPaid[plan]   || 0) + r.count
      if (kind === "gifted") byPlanGifted[plan] = (byPlanGifted[plan] || 0) + r.count
    }
    const totalPaying = byPlanPaid.pro + byPlanPaid.plus + byPlanPaid.max
    const totalGifted = byPlanGifted.pro + byPlanGifted.plus + byPlanGifted.max
    const convStatusMap: Record<string, number> = { open: 0, replied: 0, archived: 0, closed: 0 }
    for (const c of conversationsByStatus as any[]) {
      const k = String(c._id || "open")
      convStatusMap[k] = (convStatusMap[k] || 0) + c.count
    }

    // Build trend arrays — one bucket per day in [rangeStart .. rangeEnd]
    const trendDays: string[] = []
    {
      let cursor = dayjs(rangeStart).startOf("day")
      const last = dayjs(rangeEnd).startOf("day")
      while (!cursor.isAfter(last)) {
        trendDays.push(cursor.format("YYYY-MM-DD"))
        cursor = cursor.add(1, "day")
      }
    }
    function bucket(agg: any[]): { date: string; count: number }[] {
      const map = new Map<string, number>()
      for (const r of agg) map.set(String(r._id), r.count)
      return trendDays.map((d) => ({ date: d, count: map.get(d) || 0 }))
    }
    const trends = {
      signups:  bucket(signupsTrendAgg),
      outbound: bucket(outboundTrendAgg),
      inbound:  bucket(inboundTrendAgg),
    }

    // ===== Access log payload =====
    // Lifetime + range + buckets quick + trend + top engaged + recent.
    // Logout não é registrado pelo BA; totalTimeMs é estimativa (sum de
    // updatedAt - createdAt). Avg session = total / count (mesma estimativa).
    const accessLifetime = (accessLifetimeAgg as any[])[0] || { totalLogins: 0, totalTimeMs: 0 }
    const accessRange    = (accessRangeAgg    as any[])[0] || { logins: 0, totalTimeMs: 0 }
    const lifetimeAvgSessionMs = accessLifetime.totalLogins > 0
      ? Math.round(accessLifetime.totalTimeMs / accessLifetime.totalLogins)
      : 0
    const rangeAvgSessionMs = accessRange.logins > 0
      ? Math.round(accessRange.totalTimeMs / accessRange.logins)
      : 0
    const accessLogTrend = bucket(accessTrendDailyAgg as any[])
    const accessTopEngaged = (accessTopEngagedAgg as any[]).map((r) => ({
      userId:       String(r.userId || ""),
      name:         r.name || [r.firstName, r.lastName].filter(Boolean).join(" ").trim() || r.email || "(unknown)",
      email:        r.email || "",
      plan:         r.plan || "free",
      totalTimeMs:  r.totalTimeMs || 0,
      sessionCount: r.sessionCount || 0,
      lastLoginAt:  r.lastLoginAt || null,
    }))
    const accessRecent = (accessRecentSessionsArr as any[]).map((r) => ({
      userId:         String(r.userId || ""),
      name:           r.name || [r.firstName, r.lastName].filter(Boolean).join(" ").trim() || r.email || "(unknown)",
      email:          r.email || "",
      plan:           r.plan || "free",
      loginAt:        r.loginAt || null,
      lastActivityAt: r.lastActivityAt || null,
      active:         r.expiresAt ? new Date(r.expiresAt).getTime() > Date.now() : false,
    }))

    const brandEmailStats = (brandEmailsAgg as any[])[0] || { total: 0, brands: 0, avg: 0 }
    const emailTraffic = (emailTrafficAgg as any[])[0] || {}
    const replyRate = totalConversations > 0
      ? Math.round((conversationsWithReply / totalConversations) * 100)
      : 0

    // ===== Revenue — tenta Stripe real, fallback no estimado =====
    // Catálogo de preços — env per-tier, com fallback ao legado PRO_PRICE_USD pra
    // ambientes que ainda não foram migrados (deploy em prod sem renomear vars).
    const LEGACY_PRO_PRICE = Number(process.env.PRO_PRICE_USD || 0)
    const PRICES = {
      pro:  Number(process.env.PRO_PRICE_USD  || 9.99),
      plus: Number(process.env.PLUS_PRICE_USD || (LEGACY_PRO_PRICE && LEGACY_PRO_PRICE > 9.99 ? LEGACY_PRO_PRICE : 29.99)),
      max:  Number(process.env.MAX_PRICE_USD  || 59.99),
    }
    const CURRENCY_FALLBACK = process.env.PRO_PRICE_CURRENCY || "USD"

    // Buckets — desmembra agregado por { plan, status }.
    const subStatusMap: Record<string, number> = {
      active: 0, trialing: 0, past_due: 0, canceled: 0, unpaid: 0, incomplete: 0, paused: 0,
    }
    const activeByPlan: Record<"pro" | "plus" | "max", number> = { pro: 0, plus: 0, max: 0 }
    for (const r of subsByStatusAgg as any[]) {
      const status = String(r?._id?.status || "unknown")
      const plan   = String(r?._id?.plan   || "free")
      subStatusMap[status] = (subStatusMap[status] || 0) + r.count
      if (status === "active" && (plan === "pro" || plan === "plus" || plan === "max")) {
        activeByPlan[plan as "pro" | "plus" | "max"] += r.count
      }
    }
    const localActiveSubs = subStatusMap.active || 0
    const localTrialing   = subStatusMap.trialing || 0

    // Stripe real (cacheado 5min)
    const [stripeRev, stripeLifetimeRev] = await Promise.all([
      getStripeRevenue().catch(() => null),
      getStripeLifetimeRevenue().catch(() => null),
    ])
    const usingStripe = !!stripeRev

    // Confirmed affiliate invoices remain the commission source of truth.
    // Withdrawal requests reserve this balance; paid requests consume it.
    let affiliateFinanceGroups: any[] = []
    let affiliateWithdrawalSummary: any = null
    try {
      await backfillAffiliatePaymentCommissions()
      const [groups, summary] = await Promise.all([
        AffiliatePayment.aggregate([
        { $group: {
          _id: "$currency",
          referredRevenueCents: { $sum: "$amountPaidCents" },
          commissionDueCents: { $sum: { $ifNull: ["$commissionAmountCents", 0] } },
          paidInvoiceCount: { $sum: 1 },
          creatorIds: { $addToSet: "$referrerUserId" },
        } },
        { $sort: { _id: 1 } },
        ]),
        getAdminAffiliateWithdrawalSummary(),
      ])
      affiliateFinanceGroups = groups
      affiliateWithdrawalSummary = summary
    } catch (error) {
      console.error("[admin] failed to load affiliate finance summary:", error)
    }

    // MRR estimado a partir do mix local — usa preços do env.
    const mrrByPlan = {
      pro:  Math.round(activeByPlan.pro  * PRICES.pro  * 100) / 100,
      plus: Math.round(activeByPlan.plus * PRICES.plus * 100) / 100,
      max:  Math.round(activeByPlan.max  * PRICES.max  * 100) / 100,
    }
    const localMrrEstimate = mrrByPlan.pro + mrrByPlan.plus + mrrByPlan.max

    const currency   = stripeRev?.currency ?? CURRENCY_FALLBACK
    const activeSubs = stripeRev?.activeSubscriptions ?? localActiveSubs
    const trialing   = stripeRev?.trialing            ?? localTrialing
    const mrr        = stripeRev?.mrr                 ?? localMrrEstimate
    const arr        = stripeRev?.arr                 ?? (mrr * 12)
    // Receita projetada das novas assinaturas — pondera pelo mix atual de planos
    // (proxy razoável: assume que novas signups distribuem como a base ativa).
    const totalActivePaid = activeByPlan.pro + activeByPlan.plus + activeByPlan.max
    const weightedPrice   = totalActivePaid > 0
      ? localMrrEstimate / totalActivePaid
      : PRICES.plus
    const newProRevenue = Math.round(newProInRange * weightedPrice * 100) / 100

    return res.json({
      generatedAt: now,
      resend: resendUsage,
      appAdoption: {
        accountsWithInstallSignal: appInstallUserIds.length,
        accountsWithPushSubscription: pushUserIds.length,
        registeredPushDevices,
      },
      rangeDays,
      rangeStart,
      rangeEnd,
      activity: {
        onlineNow:           (onlineNowAgg as any[])[0]?.n || 0,
        dau:                 (dau as any[])[0]?.n || 0,
        wau:                 (wau as any[])[0]?.n || 0,
        mau:                 (mau as any[])[0]?.n || 0,
        activeSessionsTotal: activeSessionsCount,
      },
      users: {
        total: totalUsers,
        verified: verifiedUsers,
        unverified: totalUsers - verifiedUsers,
        newThisMonth: newUsersThisMonth,
        newLastMonth: newUsersLastMonth,
        byRole: roleMap,
        byPlan: planMap,             // totais (paying + gifted juntos) — backward compat
        byPlanPaid,                  // só Stripe ativo/trialing — receita real
        byPlanGifted,                // grants do admin (sem Stripe ou Stripe inativo)
        totalPaying,                 // soma dos buckets paid
        totalGifted,                 // soma dos buckets gifted
        giftsExpiringSoon: giftsExpiringSoonCount, // próximos 7 dias
      },
      brands: {
        total: totalBrands,
        newThisMonth: brandsThisMonth,
        withProEmails: brandsWithProEmails,
        totalEmailAddresses: brandEmailStats.total || 0,
        avgEmailsPerBrand: brandEmailStats.brands ? Math.round((brandEmailStats.avg || 0) * 10) / 10 : 0,
        uniqueTags:        uniqueTagsCount as number,
        topTags: (topTagsAgg as any[]).map((t) => ({ tag: String(t._id), count: t.count })),
      },
      conversations: {
        total: totalConversations,
        newThisMonth: conversationsThisMonth,
        byStatus: convStatusMap,
        replyRate,
        withFollowups: followupConvs,
      },
      messages: {
        totalOutbound,
        totalInbound,
        outboundThisMonth,
        inboundThisMonth,
        outboundLast24h,
        outboundLast7d,
        outboundLast30d,
        outboundAllTime,
        inboundLast24h,
        inboundLast7d,
        inboundLast30d,
        inboundAllTime: totalInbound,
        emailTrafficThisMonth: { wecollab: emailTraffic.wecollabThisMonth || 0, resend: emailTraffic.resendThisMonth || 0 },
        emailTrafficLast24h: { wecollab: emailTraffic.wecollabLast24h || 0, resend: emailTraffic.resendLast24h || 0 },
        emailTrafficLast7d: { wecollab: emailTraffic.wecollabLast7d || 0, resend: emailTraffic.resendLast7d || 0 },
        emailTrafficLast30d: { wecollab: emailTraffic.wecollabLast30d || 0, resend: emailTraffic.resendLast30d || 0 },
        emailTrafficAllTime: { wecollab: emailTraffic.wecollabAllTime || 0, resend: emailTraffic.resendAllTime || 0 },
        failedThisMonth,
        // Lifetime delivery signals (do webhook do Resend)
        deliveredLifetime,
        bouncedLifetime,
        openedLifetime,
      },
      ai: (() => {
        const lifetime = (aiUsageLifetimeAgg as any[])[0] || {}
        const month    = (aiUsageMonthAgg    as any[])[0] || {}
        const day24    = (aiUsage24hAgg      as any[])[0] || {}
        const week7    = (aiUsage7dAgg       as any[])[0] || {}
        const month30  = (aiUsage30dAgg      as any[])[0] || {}
        // Cost estimate: gpt-4o-mini $0.15/M input, $0.60/M output (USD)
        const estCostUSD = ((lifetime.promptTokens || 0) * 0.15 + (lifetime.completionTokens || 0) * 0.60) / 1_000_000
        const estCost24hUSD = ((day24.promptTokens || 0) * 0.15 + (day24.completionTokens || 0) * 0.60) / 1_000_000
        const estCost7dUSD = ((week7.promptTokens || 0) * 0.15 + (week7.completionTokens || 0) * 0.60) / 1_000_000
        const estCost30dUSD = ((month30.promptTokens || 0) * 0.15 + (month30.completionTokens || 0) * 0.60) / 1_000_000
        const trendMap = new Map<string, { count: number; credits: number }>()
        for (const r of (aiTrendDailyAgg as any[])) {
          trendMap.set(String(r._id), { count: r.count, credits: r.credits || 0 })
        }
        const trend = trendDays.map((d) => ({
          date: d,
          count:   trendMap.get(d)?.count   || 0,
          credits: trendMap.get(d)?.credits || 0,
        }))
        return {
          lifetime: {
            calls:            lifetime.calls            || 0,
            promptTokens:     lifetime.promptTokens     || 0,
            completionTokens: lifetime.completionTokens || 0,
            totalTokens:      lifetime.totalTokens      || 0,
            credits:          lifetime.credits          || 0,
            estCostUSD:       Math.round(estCostUSD * 10000) / 10000, // 4 decimals
          },
          thisMonth: {
            calls:       month.calls       || 0,
            totalTokens: month.totalTokens || 0,
            credits:     month.credits     || 0,
          },
          last24h: {
            calls:            day24.calls            || 0,
            promptTokens:     day24.promptTokens     || 0,
            completionTokens: day24.completionTokens || 0,
            totalTokens:      day24.totalTokens      || 0,
            credits:          day24.credits          || 0,
            estCostUSD:       Math.round(estCost24hUSD * 10000) / 10000,
          },
          last7d: {
            calls:            week7.calls            || 0,
            promptTokens:     week7.promptTokens     || 0,
            completionTokens: week7.completionTokens || 0,
            totalTokens:      week7.totalTokens      || 0,
            credits:          week7.credits          || 0,
            estCostUSD:       Math.round(estCost7dUSD * 10000) / 10000,
          },
          last30d: {
            calls:            month30.calls            || 0,
            promptTokens:     month30.promptTokens     || 0,
            completionTokens: month30.completionTokens || 0,
            totalTokens:      month30.totalTokens      || 0,
            credits:          month30.credits          || 0,
            estCostUSD:       Math.round(estCost30dUSD * 10000) / 10000,
          },
          activeUsersInRange: (aiActiveUsersRangeAgg as any[])[0]?.n || 0,
          trend,
          topConsumers: (aiTopConsumersAgg as any[]).map((u) => ({
            userId:  String(u.userId),
            name:    u.name || [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.email || "(unknown)",
            email:   u.email,
            plan:    u.plan || "free",
            calls:   u.calls,
            credits: u.credits,
          })),
        }
      })(),
      topBrands: (topBrandsAgg as any[]).map((b) => ({
        brandId: String(b.brandId),
        name: b.name || "(unknown)",
        count: b.count,
        imageUrl: b.imageMime ? `/brands/${b.brandId}/image/file` : null,
      })),
      topCreators: (topCreatorsAgg as any[]).map((u) => ({
        userId: String(u.userId),
        name:   u.name || [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.email || "(unknown)",
        email:  u.email,
        plan:   u.plan || "free",
        sent:   u.sent,
      })),
      recentUsers: (recentUsers as any[]).map((u) => ({
        id: String(u._id),
        name: u.name || [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.email,
        email: u.email,
        role: u.role || "Creator",
        plan: u.plan || "free",
        createdAt: u.createdAt,
      })),
      recentBrands: (recentBrands as any[]).map((b) => ({
        id: String(b._id),
        name: b.name,
        tags: Array.isArray(b.tags) ? b.tags : [],
        imageUrl: b.imageMime ? `/brands/${b._id}/image/file` : null,
        createdAt: b.createdAt,
      })),
      trends,
      revenue: {
        estimated:          !usingStripe,
        source:             usingStripe ? "stripe" : "local",
        fetchedAt:          stripeRev?.fetchedAt ?? null,
        currency,
        prices:             PRICES,
        proPrice:           PRICES.pro, // legado — mantido pra back-compat
        mrr,
        arr,
        mrrByPlan,
        activeSubscriptions: activeSubs,
        activeByPlan,
        trialing,
        pastDue:             stripeRev?.pastDue  ?? (subStatusMap.past_due || 0),
        canceled:            stripeRev?.canceled ?? (subStatusMap.canceled || 0),
        byStatus:            subStatusMap,
        byInterval:          stripeRev?.byInterval ?? null,
        newSubsInRange:      newProInRange,
        newSubsRevenue:      newProRevenue,
        newProInRange,     // legado
        newProRevenue,     // legado
        endingSoon:          endingSoonCount,
        lifetimeCollectedByCurrency: stripeLifetimeRev?.byCurrency ?? null,
        lifetimeCollectedFetchedAt: stripeLifetimeRev?.fetchedAt ?? null,
      },
      affiliateFinance: {
        commissionRateBps: AFFILIATE_COMMISSION_RATE_BPS,
        payoutTrackingConfigured: true,
        withdrawals: affiliateWithdrawalSummary,
        byCurrency: affiliateFinanceGroups.map((group: any) => ({
          currency: String(group._id || "USD").toUpperCase(),
          referredRevenueCents: group.referredRevenueCents || 0,
          earnedCommissionCents: group.commissionDueCents || 0,
          availableToWithdrawCents: String(group._id || "usd").toLowerCase() === "usd"
            ? Math.max(0, Number(group.commissionDueCents || 0) - Number(affiliateWithdrawalSummary?.paidOutGrossCents || 0) - Number(affiliateWithdrawalSummary?.reservedCents || 0))
            : group.commissionDueCents || 0,
          paidOutCents: String(group._id || "usd").toLowerCase() === "usd" ? Number(affiliateWithdrawalSummary?.paidOutGrossCents || 0) : 0,
          paidInvoiceCount: group.paidInvoiceCount || 0,
          creatorCount: Array.isArray(group.creatorIds) ? group.creatorIds.length : 0,
        })),
      },
      // ===== Access log =====
      // Lifetime: total logins desde sempre + tempo total + avg duration.
      // Range: respeita o filtro from/to/days (mesma janela dos trends).
      // Trend: contagem diária de logins na janela selecionada.
      // Top engaged: 5 maiores por tempo total (lifetime).
      // Recent: 10 logins mais recentes com nome/plano.
      accessLog: {
        lifetime: {
          totalLogins:     accessLifetime.totalLogins || 0,
          totalTimeMs:     accessLifetime.totalTimeMs || 0,
          avgSessionMs:    lifetimeAvgSessionMs,
        },
        range: {
          logins:          accessRange.logins || 0,
          totalTimeMs:     accessRange.totalTimeMs || 0,
          avgSessionMs:    rangeAvgSessionMs,
        },
        buckets: {
          loginsToday:     accessLoginsTodayCount,
          loginsLast7Days: accessLoginsWeekCount,
          loginsThisMonth: accessLoginsMonthCount,
        },
        trend:        accessLogTrend,
        topEngaged:   accessTopEngaged,
        recentLogins: accessRecent,
      },
    })
  } catch (err: any) {
    console.error("[admin/overview] error:", err)
    return res.status(500).json({ error: "failed_to_load_overview" })
  }
}

/** Aggregate Creator inbox traffic in one pass. Internal WeCollab messages
 * remain part of the overall volume but are reported separately from Resend. */
function buildInboxEmailTrafficPipeline(windows: {
  monthStart: Date
  oneDayAgo: Date
  oneWeekAgo: Date
  thirtyDaysAgo: Date
}) {
  const acceptedTraffic = {
    $or: [
      { $and: [{ $eq: ["$direction", "outbound"] }, { $in: ["$status", ["sent", "delivered", "bounced"]] }] },
      { $and: [{ $eq: ["$direction", "inbound"] }, { $eq: ["$status", "received"] }] },
    ],
  }
  const sum = (provider: "internal" | "external", since?: Date) => {
    const providerMatch = provider === "internal"
      ? { $eq: ["$provider", "internal"] }
      : { $ne: ["$provider", "internal"] }
    return {
      $sum: {
        $cond: [{
          $and: [
            providerMatch,
            acceptedTraffic,
            ...(since ? [{ $gte: ["$createdAt", since] }] : []),
          ],
        }, 1, 0],
      },
    }
  }

  return [
    { $match: { direction: { $in: ["outbound", "inbound"] }, status: { $in: ["sent", "delivered", "bounced", "received"] } } },
    { $group: {
      _id: null,
      wecollabThisMonth: sum("internal", windows.monthStart),
      resendThisMonth: sum("external", windows.monthStart),
      wecollabLast24h: sum("internal", windows.oneDayAgo),
      resendLast24h: sum("external", windows.oneDayAgo),
      wecollabLast7d: sum("internal", windows.oneWeekAgo),
      resendLast7d: sum("external", windows.oneWeekAgo),
      wecollabLast30d: sum("internal", windows.thirtyDaysAgo),
      resendLast30d: sum("external", windows.thirtyDaysAgo),
      wecollabAllTime: sum("internal"),
      resendAllTime: sum("external"),
    } },
  ]
}

/**
 * GET /admin/conversations/:id
 * Detalhe completo de qualquer conversation (read-only). Bypassa o
 * filtro userId que o /inbox/conversations/:id aplica.
 */
export async function adminGetConversation(req: Request, res: Response) {
  try {
    let oid: mongoose.Types.ObjectId
    try { oid = new mongoose.Types.ObjectId(req.params.id) }
    catch { return res.status(400).json({ error: "invalid_id" }) }

    const conv = await Conversation.findById(oid).lean() as any
    if (!conv) return res.status(404).json({ error: "not_found" })

    const [brand, owner, messages] = await Promise.all([
      Brand.findById(conv.brandId).select({ name: 1, tags: 1, imageMime: 1 }).lean() as any,
      User.findById(conv.userId).select({ email: 1, name: 1, firstName: 1, lastName: 1 }).lean() as any,
      Message.find({ conversationId: conv._id })
        .sort({ createdAt: 1 })
        .select({ providerEvents: 0 })
        .lean(),
    ])

    const enriched = (messages as any[]).map((m) => {
      const isFollowup = m.direction === "outbound" && !!m.isFollowup
      const followupIndex: number | null = isFollowup ? (m.followupIndex || null) : null
      return {
        id:           String(m._id),
        direction:    m.direction,
        fromName:     m.fromName,
        fromAddress:  m.direction === "outbound" ? m.fromAddress : null,
        subject:      m.subject,
        html:         stripTrackingPixel(m.html || ""),
        text:         m.text,
        status:       m.status,
        createdAt:    m.createdAt,
        isFollowup,
        followupIndex,
        firstOpenAt:  m.firstOpenAt || null,
        openCount:    Array.isArray(m.openEvents) ? m.openEvents.length : 0,
        error:        m.error || null,
      }
    })

    return res.json({
      conversation: {
        id:                String(conv._id),
        brandId:           String(conv.brandId),
        brandName:         brand?.name || "(unknown)",
        brandImageUrl:     brand?.imageMime ? `/brands/${conv.brandId}/image/file` : null,
        brandTags:         brand?.tags || [],
        brandEmail:        conv.brandEmail || null,
        subject:           conv.subject,
        status:            conv.status,
        unreadCount:       conv.unreadCount,
        lastMessageAt:     conv.lastMessageAt,
        followupIndex:     conv.followupIndex || 0,
        followupMax:       conv.followupMax || 0,
        followupDelayDays: conv.followupDelayDays || null,
        nextFollowupAt:    conv.nextFollowupAt || null,
      },
      owner: owner ? {
        id:    String(owner._id),
        email: owner.email,
        name:  owner.name || [owner.firstName, owner.lastName].filter(Boolean).join(" ").trim(),
      } : null,
      messages: enriched,
    })
  } catch (err) {
    console.error("[admin/conv:get] error:", err)
    return res.status(500).json({ error: "failed_to_load_conversation" })
  }
}

/**
 * GET /admin/users
 * Lista paginada com search (nome/email) + filtros role/plan/verified.
 */
export async function listAllUsers(req: Request, res: Response) {
  try {
    const q       = String((req.query.q as string) || "").trim()
    const role    = String((req.query.role as string) || "").trim()
    const plan    = String((req.query.plan as string) || "").trim()
    const page    = Math.max(parseInt(String(req.query.page  || "1"), 10) || 1, 1)
    const limit   = Math.min(Math.max(parseInt(String(req.query.limit || "20"), 10) || 20, 1), 100)

    const filter: any = {}
    if (q) {
      const rx = new RegExp(escapeRegex(q), "i")
      const domain = getMailDomain() || "wecollably.com"
      const usernameQuery = q.toLowerCase().endsWith(`@${domain}`)
        ? q.slice(0, -(domain.length + 1)).trim()
        : q
      filter.$or = [
        { email: rx }, { name: rx }, { firstName: rx }, { lastName: rx },
        ...(usernameQuery ? [
          { username: new RegExp(escapeRegex(usernameQuery), "i") },
          { reservedPlatformEmailHandles: new RegExp(escapeRegex(usernameQuery), "i") },
        ] : []),
      ]
    }
    if (role) filter.role = role
    // "plan" pode ser um plano (free|pro|plus|max) OU "gifted" — esse último
    // não é um valor de plan, mas um filtro sintético: user tem grant ativo
    // do admin (planGrantedAt setado E plan != free).
    if (plan === "gifted") {
      filter.planGrantedAt = { $ne: null }
      filter.plan          = { $in: ["pro", "plus", "max"] }
    } else if (plan) {
      filter.plan = plan
    }

    const [rows, total] = await Promise.all([
      User.find(filter)
        .select({ email: 1, username: 1, name: 1, firstName: 1, lastName: 1, role: 1, plan: 1, planExpiresAt: 1, planGrantedAt: 1, emailVerified: 1, createdAt: 1, updatedAt: 1, totalEmailsSent: 1, profilePhotoMime: 1 })
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ])

    const platformDomain = getMailDomain() || "wecollably.com"
    return res.json({
      data: (rows as any[]).map((u) => ({
        id:            String(u._id),
        email:         u.email,
        username:      u.username || "",
        platformEmail: u.username ? `${u.username}@${platformDomain}` : "",
        profilePhotoUrl: u.profilePhotoMime
          ? `/admin/users/${encodeURIComponent(String(u._id))}/profile-photo?v=${encodeURIComponent(String(u.updatedAt?.getTime?.() || ""))}`
          : null,
        name:          u.name || [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.email,
        firstName:     u.firstName || "",
        lastName:      u.lastName || "",
        role:          u.role || "Creator",
        plan:          u.plan || "free",
        planExpiresAt: u.planExpiresAt || null,
        planGrantedAt: u.planGrantedAt || null,
        // Flag derivada — true se o plano atual veio de um grant do admin
        // (não Stripe). Frontend usa pra mostrar ícone de presente.
        isGifted:      !!u.planGrantedAt && ["pro", "plus", "max"].includes(u.plan),
        emailVerified: !!u.emailVerified,
        totalEmailsSent: u.totalEmailsSent || 0,
        createdAt:     u.createdAt,
      })),
      page, limit, total,
      totalPages: Math.max(Math.ceil(total / limit), 1),
    })
  } catch (err) {
    console.error("[admin/users:list] error:", err)
    return res.status(500).json({ error: "failed_to_list_users" })
  }
}

/** GET /admin/users/:id/profile-photo — image scoped to an exact account ID. */
export async function getAdminUserProfilePhoto(req: Request, res: Response) {
  let oid: mongoose.Types.ObjectId
  try { oid = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).send("invalid_id") }

  try {
    const user = await User.findById(oid).select("+profilePhotoData profilePhotoMime").lean() as any
    if (!user) return res.status(404).send("user_not_found")
    return sendProfilePhoto(res, user.profilePhotoData, user.profilePhotoMime)
  } catch (error) {
    console.error("[admin/users:profile-photo] error:", error)
    return res.status(500).send("could_not_load_profile_photo")
  }
}

/**
 * GET /admin/users/:id
 * Detalhe completo: campos + stats agregadas + últimas mensagens outbound.
 */
export async function getUserDetail(req: Request, res: Response) {
  try {
    let oid: mongoose.Types.ObjectId
    try { oid = new mongoose.Types.ObjectId(req.params.id) }
    catch { return res.status(400).json({ error: "invalid_id" }) }

    const user = await User.findById(oid).select("+reservedPlatformEmailHandles").lean() as any
    if (!user) return res.status(404).json({ error: "user_not_found" })

    // Computa quota period + AI credits (mesmas helpers usadas no toJSON do user)
    const { getQuotaPeriodKey, getNextResetDate } = await import("../lib/quotaPeriod.js")
    const { PLAN_LIMITS } = await import("../models/user.js")
    const periodKey = getQuotaPeriodKey(user)
    const resetAt   = getNextResetDate(user)
    const plan      = (user.plan || "free") as keyof typeof PLAN_LIMITS
    const aiLimit   = PLAN_LIMITS[plan]?.aiCredits ?? PLAN_LIMITS.free.aiCredits
    const aiUsed    = user?.aiCreditsUsage?.monthKey === periodKey ? (user.aiCreditsUsage.used || 0) : 0
    const emailLimit = PLAN_LIMITS[plan]?.emailsPerMonth ?? PLAN_LIMITS.free.emailsPerMonth
    const emailUsed = await getBillableEmailUsage(oid, user)

    // Sessions collection (Better Auth) — sem model próprio, vamos direto.
    // BA grava userId como string; pra evitar dor de cabeça matchamos os dois
    // formatos (string + ObjectId) caso a versão do adapter mude no futuro.
    const sessionsCol = mongoose.connection.collection("sessions")
    const userIdStr = String(oid)
    const sessionMatch = { $or: [{ userId: userIdStr }, { userId: oid }] }
    const nowDate = new Date()
    const [pwaInstallations, activePushDevices, pushPreferences] = await Promise.all([
      PwaInstallation.find({ userId: userIdStr }).sort({ lastSeenAt: -1 }).limit(20).lean(),
      WebPushSubscription.find({ userId: userIdStr, active: true }).sort({ lastUsedAt: -1, createdAt: -1 }).limit(20).lean(),
      WebPushPreference.findOne({ userId: userIdStr }).lean(),
    ])

    const [
      conversationCount, outboundCount, inboundCount, recentMessages, recentConvs,
      // Novos: email validity stats + campaign + addresses count
      deliveredCount, bouncedCount, openedCount, repliedConvCount,
      campaigns,
      // ===== Access log (Better Auth sessions) =====
      // Agregado e lista das últimas 10 sessões. Sem instrumentação extra:
      // session.createdAt = login, session.updatedAt = última atividade,
      // session.expiresAt > now = sessão ativa. Logout real não é registrado
      // pelo BA — sessão só some quando expira.
      sessionAggArr,
      recentSessionsArr,
    ] = await Promise.all([
      Conversation.countDocuments({ userId: oid }),
      Message.countDocuments({ userId: oid, direction: "outbound" }),
      Message.countDocuments({ userId: oid, direction: "inbound"  }),
      Message.find({ userId: oid, direction: "outbound" })
        .sort({ createdAt: -1 }).limit(10)
        .select({ subject: 1, toAddress: 1, status: 1, createdAt: 1, conversationId: 1 })
        .lean(),
      Conversation.find({ userId: oid })
        .sort({ lastMessageAt: -1 }).limit(10)
        .select({ brandId: 1, subject: 1, status: 1, unreadCount: 1, lastMessageAt: 1, campaignId: 1 })
        .lean(),
      // Email validity:
      //   delivered = messages com status="delivered" (Resend confirmou)
      //   bounced   = status="bounced" (hard/soft bounce)
      //   opened    = mensagens com firstOpenAt set
      //   replied   = conversations com status="replied"
      Message.countDocuments({ userId: oid, direction: "outbound", status: "delivered" }),
      Message.countDocuments({ userId: oid, direction: "outbound", status: "bounced" }),
      Message.countDocuments({ userId: oid, direction: "outbound", firstOpenAt: { $ne: null } }),
      Conversation.countDocuments({ userId: oid, status: "replied" }),
      // Todas as campanhas do user — admin escolhe via select no popup.
      // Ordem: active > paused > draft > completed > archived; tie-break por data desc.
      Campaign.find({ userId: oid }).sort({ status: 1, createdAt: -1 }).lean(),
      // Stats de sessão agregadas
      sessionsCol.aggregate([
        { $match: sessionMatch },
        { $group: {
          _id: null,
          totalSessions:  { $sum: 1 },
          firstLoginAt:   { $min: "$createdAt" },
          lastLoginAt:    { $max: "$createdAt" },
          lastActivityAt: { $max: "$updatedAt" },
          activeSessions: { $sum: { $cond: [{ $gt: ["$expiresAt", nowDate] }, 1, 0] } },
          // Tempo total na plataforma = soma de (updatedAt - createdAt) por sessão.
          // É uma estimativa: BA atualiza updatedAt a cada request autenticado,
          // então sessões abandonadas (browser fechado sem logout) marcam só até
          // o último request. Não é "tempo exato" — é um lower bound utilizável.
          totalTimeMs: { $sum: { $subtract: ["$updatedAt", "$createdAt"] } },
        } },
      ]).toArray().catch(() => []),
      // Últimas 10 sessões pra mostrar lista no card
      sessionsCol.find(sessionMatch)
        .sort({ createdAt: -1 })
        .limit(10)
        .project({ createdAt: 1, updatedAt: 1, expiresAt: 1 })
        .toArray().catch(() => []),
    ])

    // brand names das conversations (recentes + dos recentMessages)
    const convIds = (recentMessages as any[]).map((m) => m.conversationId).filter(Boolean)
    const convs = await Conversation.find({ _id: { $in: convIds } })
      .select({ brandId: 1 })
      .lean()
    const allBrandIds = [
      ...(convs as any[]).map((c) => c.brandId),
      ...(recentConvs as any[]).map((c) => c.brandId),
    ].filter(Boolean)
    const brands = await Brand.find({ _id: { $in: allBrandIds } }).select({ name: 1 }).lean()
    const convToBrand = new Map(
      (convs as any[]).map((c) => [String(c._id), String(c.brandId)]),
    )
    const brandNameById = new Map(
      (brands as any[]).map((b) => [String(b._id), b.name]),
    )

    const sessionAgg = (sessionAggArr as any[])[0] || {}
    const recentSessions = (recentSessionsArr as any[]).map((s) => {
      const created = s.createdAt ? new Date(s.createdAt).getTime() : 0
      const updated = s.updatedAt ? new Date(s.updatedAt).getTime() : 0
      const expires = s.expiresAt ? new Date(s.expiresAt).getTime() : 0
      return {
        loginAt:        s.createdAt || null,
        lastActivityAt: s.updatedAt || null,
        expiresAt:      s.expiresAt || null,
        active:         expires > Date.now(),
        durationMs:     Math.max(0, updated - created),
      }
    })

    // ===== Campaigns enrichment =====
    // Pra cada campanha do user, anexa:
    //  - events (últimos 10 do array embutido no doc — pause/resume/launch/...)
    //  - recentEmails (últimas 10 messages associadas a conv.campaignId = c._id)
    // 1 lookup de conversations + 1 de messages por campanha. Admin only — custo OK.
    const campaignStatusOrder: Record<string, number> = {
      active: 0, paused: 1, draft: 2, completed: 3, archived: 4,
    }
    const sortedCampaigns = [...(campaigns as any[])].sort((a, b) => {
      const oa = campaignStatusOrder[a.status] ?? 99
      const ob = campaignStatusOrder[b.status] ?? 99
      if (oa !== ob) return oa - ob
      return +new Date(b.createdAt) - +new Date(a.createdAt)
    })
    const campaignsEnriched = await Promise.all(sortedCampaigns.map(async (c: any) => {
      const convs = await Conversation.find({ userId: oid, $or: [{ campaignId: c._id }, { campaignIds: c._id }] })
        .select({ _id: 1, brandId: 1, brandEmail: 1 }).lean() as any[]
      const convMap = new Map<string, any>(convs.map((cv) => [String(cv._id), cv]))
      const convIds = convs.map((cv) => cv._id)
      const recentMsgs = convIds.length > 0
        ? await Message.find({ conversationId: { $in: convIds } })
            .sort({ createdAt: -1 }).limit(10)
            .select({ subject: 1, toAddress: 1, fromAddress: 1, direction: 1, status: 1, createdAt: 1, firstOpenAt: 1, isFollowup: 1, conversationId: 1 })
            .lean() as any[]
        : []
      return {
        id:           String(c._id),
        name:         c.name,
        status:       c.status,
        brandIds:     (c.brandIds || []).map((b: any) => String(b)),
        queueSize:    Array.isArray(c.queue)
          ? c.queue.reduce((sum: number, q: any) => sum + (Array.isArray(q.emails) ? q.emails.length : 0), 0)
          : 0,
        stats: {
          totalSent:    c.stats?.totalSent    || 0,
          totalReplied: c.stats?.totalReplied || 0,
          totalOpened:  c.stats?.totalOpened  || 0,
          lastSentAt:   c.stats?.lastSentAt   || null,
        },
        schedule: c.schedule ? {
          sendDays:         Array.isArray(c.schedule.sendDays) ? c.schedule.sendDays : [],
          sendHourStart:    Number(c.schedule.sendHourStart),
          sendHourEnd:      Number(c.schedule.sendHourEnd),
          contactsPerWeek:  Number(c.schedule.contactsPerWeek),
          loopCooldownDays: Number(c.schedule.loopCooldownDays),
        } : null,
        followup: c.followup ? {
          enabled:   !!c.followup.enabled,
          delayDays: Number(c.followup.delayDays || 0),
          steps:     Array.isArray(c.followup.templateIds) ? c.followup.templateIds.filter(Boolean).length : 0,
        } : null,
        openedNoreply: c.openedNoreply ? {
          enabled:   !!c.openedNoreply.enabled,
          delayDays: Number(c.openedNoreply.delayDays || 0),
        } : null,
        templateRulesCount: Array.isArray(c.templateRules) ? c.templateRules.length : 0,
        createdAt:   c.createdAt,
        launchedAt:  c.launchedAt,
        pausedAt:    c.pausedAt,
        completedAt: c.completedAt,
        events: Array.isArray(c.events)
          ? c.events.slice(-10).reverse().map((e: any) => ({
              kind:   e.kind,
              text:   e.text,
              detail: e.detail || null,
              at:     e.at,
            }))
          : [],
        recentEmails: recentMsgs.map((m: any) => {
          const cv = convMap.get(String(m.conversationId))
          return {
            id:          String(m._id),
            subject:     m.subject || "",
            direction:   m.direction,
            status:      m.status || null,
            toAddress:   m.toAddress || "",
            fromAddress: m.fromAddress || "",
            isFollowup:  !!m.isFollowup,
            opened:      !!m.firstOpenAt,
            createdAt:   m.createdAt,
            brandId:     cv ? String(cv.brandId) : null,
            brandEmail:  cv ? cv.brandEmail : null,
          }
        }),
      }
    }))

    // ===== Affiliate attribution =====
    const accountId = String(oid)
    await backfillAffiliatePaymentCommissions(accountId)
    const [affiliateReferrals, referredByRecord, pendingAffiliateVisits, affiliateSupportCodes, affiliatePaymentGroups] = await Promise.all([
      AffiliateAttribution.find({ referredUserId: { $exists: true }, referrerUserId: accountId })
        .sort({ claimedAt: -1 }).lean() as any,
      AffiliateAttribution.findOne({ referredUserId: accountId }).lean() as any,
      AffiliateAttribution.countDocuments({
        referrerUserId: accountId,
        referredUserId: { $exists: false },
        expiresAt: { $gt: new Date() },
      }),
      AffiliateSupportCode.find({ ownerUserId: accountId }).sort({ createdAt: 1 }).lean() as any,
      AffiliatePayment.aggregate([
        { $match: { referrerUserId: accountId } },
        { $group: {
          _id: "$currency",
          paymentCount: { $sum: 1 },
          paymentVolumeCents: { $sum: "$amountPaidCents" },
          commissionAmountCents: { $sum: { $ifNull: ["$commissionAmountCents", 0] } },
          commissionPaymentCount: { $sum: { $cond: [{ $ne: ["$commissionAmountCents", null] }, 1, 0] } },
          pendingCommissionPayments: { $sum: { $cond: [{ $eq: ["$commissionAmountCents", null] }, 1, 0] } },
        } },
        { $sort: { _id: 1 } },
      ]),
    ])
    const relatedAffiliateUserIds = [...new Set([
      ...affiliateReferrals.map((record: any) => String(record.referredUserId)),
      ...(referredByRecord ? [String(referredByRecord.referrerUserId)] : []),
    ])].filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id))
    const relatedAffiliateUsers = relatedAffiliateUserIds.length
      ? await User.find({ _id: { $in: relatedAffiliateUserIds } })
          .select({ name: 1, firstName: 1, lastName: 1, email: 1, affiliateReferralCode: 1 }).lean() as any[]
      : []
    const affiliateUsersById = new Map(relatedAffiliateUsers.map((related: any) => [String(related._id), related]))
    const affiliateUserSummary = (id: string) => {
      const related: any = affiliateUsersById.get(id)
      return {
        userId: id,
        name: related
          ? related.name || [related.firstName, related.lastName].filter(Boolean).join(" ").trim() || related.email
          : "Account unavailable",
        email: related?.email || "",
        referralCode: related?.affiliateReferralCode || null,
      }
    }
    const mapAffiliateHistory = (record: any) => (record.history || []).map((event: any) => ({
      action: event.action,
      fromReferrerUserId: event.fromReferrerUserId || null,
      fromReferralCode: event.fromReferralCode || null,
      toReferrerUserId: event.toReferrerUserId || null,
      toReferralCode: event.toReferralCode || null,
      performedByUserId: event.performedByUserId,
      at: event.at,
    }))
    const affiliateSummary = {
      enabled: isAffiliateAccessEnabled(user),
      commissionRateBps: getAffiliateCommissionRateBps(user),
      payouts: await getAdminUserAffiliateWithdrawals(accountId),
      referralCode: user.affiliateReferralCode || null,
      referralLink: affiliateLinkForCode(user.affiliateReferralCode),
      supportCodes: affiliateSupportCodes.map((code: any) => ({
        id: String(code._id),
        code: code.code,
        label: code.label || "",
        active: code.active !== false,
        createdAt: code.createdAt,
      })),
      pendingVisits: pendingAffiliateVisits,
      totalReferrals: affiliateReferrals.length,
      activeReferrals: affiliateReferrals.filter((record: any) => record.status !== "cancelled").length,
      cancelledReferrals: affiliateReferrals.filter((record: any) => record.status === "cancelled").length,
      confirmedPayments: affiliatePaymentGroups.reduce((sum: number, group: any) => sum + group.paymentCount, 0),
      pendingCommissionPayments: affiliatePaymentGroups.reduce((sum: number, group: any) => sum + group.pendingCommissionPayments, 0),
      paymentVolumeByCurrency: affiliatePaymentGroups.map((group: any) => ({ currency: group._id, amountCents: group.paymentVolumeCents })),
      commissionByCurrency: affiliatePaymentGroups
        .filter((group: any) => group.commissionPaymentCount > 0)
        .map((group: any) => ({ currency: group._id, amountCents: group.commissionAmountCents })),
      referredBy: referredByRecord ? {
        ...affiliateUserSummary(String(referredByRecord.referrerUserId)),
        codeUsed: referredByRecord.referralCode,
        status: referredByRecord.status || "active",
        source: referredByRecord.source || "link",
        claimedAt: referredByRecord.claimedAt || null,
        cancelledAt: referredByRecord.cancelledAt || null,
        history: mapAffiliateHistory(referredByRecord),
      } : null,
      referrals: affiliateReferrals.map((record: any) => ({
        id: String(record._id),
        ...affiliateUserSummary(String(record.referredUserId)),
        codeUsed: record.referralCode,
        status: record.status || "active",
        source: record.source || "link",
        claimedAt: record.claimedAt || null,
        cancelledAt: record.cancelledAt || null,
        history: mapAffiliateHistory(record),
      })),
    }

    return res.json({
      user: {
        id:            String(user._id),
        email:         user.email,
        username:      user.username || "",
        platformEmailAliases: (Array.isArray(user.reservedPlatformEmailHandles) ? user.reservedPlatformEmailHandles : [])
          .filter((handle: unknown) => String(handle || "").toLowerCase() !== String(user.username || "").toLowerCase())
          .map((handle: unknown) => String(handle)),
        platformEmailChangeCount: Math.max(0, Number(user.platformEmailChangeCount || 0)),
        profilePhotoUrl: user.profilePhotoMime
          ? `/admin/users/${encodeURIComponent(String(user._id))}/profile-photo?v=${encodeURIComponent(String(user.updatedAt?.getTime?.() || ""))}`
          : null,
        name:          user.name || [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.email,
        firstName:     user.firstName || "",
        lastName:      user.lastName || "",
        role:          user.role || "Creator",
        plan:          user.plan || "free",
        planExpiresAt: user.planExpiresAt || null,
        planGrantedAt: user.planGrantedAt || null,
        emailVerified: !!user.emailVerified,
        phone:         user.phone || "",
        country:       user.country || "",
        city:          user.city || "",
        timezone:      user.timezone || "",
        address: {
          street:       user.address?.street       || "",
          number:       user.address?.number       || "",
          complement:   user.address?.complement   || "",
          neighborhood: user.address?.neighborhood || "",
          state:        user.address?.state        || "",
          zipCode:      user.address?.zipCode      || "",
        },
        // Lista de endereços (multi-país) — UI principal usa esse array.
        // Cada entry tem _id pra delete/edit estável + isPrimary pra default.
        addresses: Array.isArray(user.addresses) ? user.addresses.map((a: any) => ({
          id:           String(a._id || ""),
          label:        a.label || "",
          country:      a.country || "",
          city:         a.city || "",
          street:       a.street || "",
          number:       a.number || "",
          complement:   a.complement || "",
          neighborhood: a.neighborhood || "",
          state:        a.state || "",
          zipCode:      a.zipCode || "",
          isPrimary:    !!a.isPrimary,
          showOnProfile: !!a.showOnProfile,
        })) : [],
        birthday:      user.birthday || "",
        status:        user.status || "active",
        totalEmailsSent:         user.totalEmailsSent || 0,
        totalFollowupEmailsSent: user.totalFollowupEmailsSent || 0,
        emailUsage:              user.emailUsage || { sent: 0, monthKey: null },
        emailQuota: {
          limit: emailLimit,
          used: emailUsed,
          remaining: Math.max(0, emailLimit - emailUsed),
          periodKey,
          resetAt: resetAt.toISOString(),
        },
        followupSettings:        user.followupSettings || {},
        followupTemplates:       Array.isArray(user.followupTemplates) ? user.followupTemplates : [],
        templates:               Array.isArray(user.templates) ? user.templates : [],
        // AI credits (com período aplicado) + billing info pra admin ver renovação
        aiCredits: {
          limit:     aiLimit,
          used:      aiUsed,
          remaining: Math.max(0, aiLimit - aiUsed),
          monthKey:  periodKey,
          resetAt:   resetAt.toISOString(),
        },
        stripe: {
          status:             user?.stripe?.status             ?? null,
          currentPeriodStart: user?.stripe?.currentPeriodStart ?? null,
          currentPeriodEnd:   user?.stripe?.currentPeriodEnd   ?? null,
          cancelAtPeriodEnd:  !!user?.stripe?.cancelAtPeriodEnd,
          firstActiveAt:      user?.stripe?.firstActiveAt      ?? null,
        },
        createdAt:               user.createdAt,
        updatedAt:               user.updatedAt,
      },
      affiliate: affiliateSummary,
      appExperience: {
        installSignals: pwaInstallations.length,
        latestInstallSignalAt: pwaInstallations[0]?.lastSeenAt || null,
        installations: pwaInstallations.map((record: any) => ({
          platform: record.platform || "other",
          source: record.source,
          firstInstalledAt: record.firstInstalledAt || record.createdAt,
          lastSeenAt: record.lastSeenAt || record.updatedAt,
        })),
        activePushDevices: activePushDevices.length,
        pushPreferences: {
          inbox: pushPreferences?.inbox ?? WEB_PUSH_PREFERENCE_DEFAULTS.inbox,
          usage: pushPreferences?.usage ?? WEB_PUSH_PREFERENCE_DEFAULTS.usage,
          billing: pushPreferences?.billing ?? WEB_PUSH_PREFERENCE_DEFAULTS.billing,
          affiliate: pushPreferences?.affiliate ?? WEB_PUSH_PREFERENCE_DEFAULTS.affiliate,
          productUpdates: pushPreferences?.productUpdates ?? WEB_PUSH_PREFERENCE_DEFAULTS.productUpdates,
        },
        pushDevices: activePushDevices.map((record: any) => ({
          platform: /iphone|ipad|ipod/i.test(record.userAgent || "") ? "iOS"
            : /android/i.test(record.userAgent || "") ? "Android"
            : /mac|windows|linux/i.test(record.userAgent || "") ? "Desktop" : "Other",
          userAgent: record.userAgent || "",
          createdAt: record.createdAt,
          lastUsedAt: record.lastUsedAt || null,
        })),
      },
      stats: {
        conversations: conversationCount,
        outbound:      outboundCount,
        inbound:       inboundCount,
        templates:     Array.isArray(user.templates) ? user.templates.length : 0,
      },
      // ===== Email validity stats =====
      // Derivado dos Messages do user. Resend webhook popula status (delivered
      // / bounced) e firstOpenAt; Conversation.status="replied" indica reply.
      // rates calculados frontend-side (cuidado com divisão por zero).
      emailStats: {
        outbound:  outboundCount,
        delivered: deliveredCount,
        bounced:   bouncedCount,
        opened:    openedCount,
        replied:   repliedConvCount,
      },
      campaigns: campaignsEnriched,
      // ===== Access log =====
      // Da coleção `sessions` do Better Auth. Sem instrumentação extra de
      // login/logout: createdAt = login; updatedAt = última atividade;
      // expiresAt > now = sessão ativa. Logout não é registrado (BA só apaga
      // a sessão), então totalTimeMs é estimativa pelo updatedAt.
      accessLog: {
        totalSessions:  sessionAgg.totalSessions  || 0,
        activeSessions: sessionAgg.activeSessions || 0,
        firstLoginAt:   sessionAgg.firstLoginAt   || null,
        lastLoginAt:    sessionAgg.lastLoginAt    || null,
        lastActivityAt: sessionAgg.lastActivityAt || null,
        totalTimeMs:    sessionAgg.totalTimeMs    || 0,
        recent:         recentSessions,
      },
      // ===== Profile counts =====
      // Pra admin ver quantos endereços + quais socials o user configurou.
      profileCounts: {
        addresses:  Array.isArray(user.addresses) ? user.addresses.length : 0,
        socials: {
          instagram: socialState(user?.socialAccounts?.instagram),
          tiktok:    socialState(user?.socialAccounts?.tiktok),
          youtube:   socialState(user?.socialAccounts?.youtube),
        },
      },
      // ===== Social accounts (slim) — só campos visíveis no admin =====
      socialAccounts: (() => {
        const pick = (s: any) => s ? {
          connected:        !!s.connected,
          source:           s.source || null,
          verified:         !!s.verified,
          handle:           s.handle || null,
          followers:        Number(s.followers || 0),
          mediaCount:       Number(s.mediaCount || 0),
          engagementRate:   Number(s.engagementRate || 0),
          accountType:      s.accountType || null,
          platformVerified: !!s.platformVerified,
          lastSyncedAt:     s.lastSyncedAt || null,
          connectedAt:      s.connectedAt || null,
        } : null
        return {
          instagram: pick(user?.socialAccounts?.instagram),
          tiktok:    pick(user?.socialAccounts?.tiktok),
          youtube:   pick(user?.socialAccounts?.youtube),
        }
      })(),
      recentMessages: (recentMessages as any[]).map((m) => {
        const brandIdStr = convToBrand.get(String(m.conversationId)) || ""
        const brandName = brandNameById.get(brandIdStr) || ""
        return {
          id:        String(m._id),
          subject:   m.subject,
          to:        m.toAddress,
          brandName,
          status:    m.status,
          createdAt: m.createdAt,
        }
      }),
      recentConversations: (recentConvs as any[]).map((c) => {
        const campId = c.campaignId ? String(c.campaignId) : null
        const camp = campId ? campaignsEnriched.find((x) => x.id === campId) : null
        return {
          id:            String(c._id),
          brandId:       String(c.brandId),
          brandName:     brandNameById.get(String(c.brandId)) || "(unknown)",
          subject:       c.subject || "",
          status:        c.status,
          unreadCount:   c.unreadCount || 0,
          lastMessageAt: c.lastMessageAt,
          campaign:      camp ? { id: camp.id, name: camp.name } : null,
        }
      }),
    })
  } catch (err) {
    console.error("[admin/users:detail] error:", err)
    return res.status(500).json({ error: "failed_to_load_user" })
  }
}

/**
 * GET /admin/users/:id/activity?window=7d|30d|60d|90d|all
 * Contagens de atividade da Inbox. "Sent" inclui replies e follow-ups;
 * os dois últimos também são retornados separados para explicar o volume.
 */
export async function getAdminUserActivity(req: Request, res: Response) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "invalid_id" })
    }

    const window = String(req.query.window || "all")
    const daysByWindow: Record<string, number> = { "7d": 7, "30d": 30, "60d": 60, "90d": 90 }
    if (window !== "all" && !Object.prototype.hasOwnProperty.call(daysByWindow, window)) {
      return res.status(400).json({ error: "invalid_window" })
    }

    const userId = new mongoose.Types.ObjectId(req.params.id)
    const dateFilter = window === "all"
      ? {}
      : { createdAt: { $gte: dayjs().subtract(daysByWindow[window], "day").toDate() } }
    const outboundBase = {
      userId,
      direction: "outbound",
      status: { $in: ["sent", "delivered", "bounced"] },
      ...dateFilter,
    }
    const inboundBase = { userId, direction: "inbound", ...dateFilter }
    const [conversations, outbound, replies, followups, inbound, wecollab] = await Promise.all([
      Conversation.countDocuments({ userId, ...dateFilter }),
      Message.countDocuments(outboundBase),
      Message.countDocuments({
        ...outboundBase,
        provider: { $ne: "internal" },
        $or: [
          { countsTowardEmailQuota: false },
          {
            countsTowardEmailQuota: { $exists: false },
            isFollowup: { $ne: true },
            inReplyTo: { $exists: true, $nin: [null, ""] },
          },
        ],
      }),
      Message.countDocuments({ ...outboundBase, isFollowup: true }),
      Message.countDocuments(inboundBase),
      Message.countDocuments({
        userId,
        provider: "internal",
        ...dateFilter,
        $or: [
          { direction: "outbound", status: { $in: ["sent", "delivered", "bounced"] } },
          { direction: "inbound", status: "received" },
        ],
      }),
    ])

    return res.json({ window, conversations, outbound, replies, followups, inbound, wecollab })
  } catch (error) {
    console.error("[admin/users/activity]", error)
    return res.status(500).json({ error: "activity_load_failed" })
  }
}

/** PATCH /admin/affiliate/referrals/:referredUserId
 * Admin can reassign or cancel a referral attribution. Changes are audited and
 * the original record is retained instead of deleting the signup trail.
 */
export async function adminUpdateAffiliateAccess(req: Request, res: Response) {
  let userObjectId: mongoose.Types.ObjectId
  try { userObjectId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }
  if (typeof req.body?.enabled !== "boolean") return res.status(400).json({ error: "enabled_must_be_boolean" })

  const user = await User.findById(userObjectId).select({ _id: 1 }).lean()
  if (!user) return res.status(404).json({ error: "user_not_found" })
  const adminUserId = String((req as any).user?._id || "admin")

  try {
    await User.updateOne({ _id: userObjectId }, { $set: { affiliateEnabled: req.body.enabled, affiliateAccessSetByAdmin: true } })
    if (req.body.enabled) await ensureAffiliateSupportCode(String(userObjectId), adminUserId)
    return res.json({ ok: true, enabled: req.body.enabled })
  } catch (error: any) {
    console.error("[admin/affiliate] could not update access:", error)
    return res.status(500).json({ error: "failed_to_update_affiliate_access" })
  }
}

export async function adminUpdateAffiliateCommissionRate(req: Request, res: Response) {
  let userObjectId: mongoose.Types.ObjectId
  try { userObjectId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  const rateBps = Number(req.body?.commissionRateBps)
  if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10_000) {
    return res.status(400).json({ error: "commission_rate_must_be_between_0_and_100_percent" })
  }

  const user = await User.findById(userObjectId).select({ _id: 1 }).lean()
  if (!user) return res.status(404).json({ error: "user_not_found" })
  try {
    await User.updateOne({ _id: userObjectId }, { $set: { affiliateCommissionRateBps: rateBps } })
    return res.json({ ok: true, commissionRateBps: rateBps })
  } catch (error) {
    console.error("[admin/affiliate] could not update commission rate:", error)
    return res.status(500).json({ error: "failed_to_update_affiliate_commission_rate" })
  }
}

export async function adminCreateAffiliateSupportCode(req: Request, res: Response) {
  let userObjectId: mongoose.Types.ObjectId
  try { userObjectId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }
  const user = await User.findById(userObjectId).select({ _id: 1 }).lean()
  if (!user) return res.status(404).json({ error: "user_not_found" })

  try {
    const code = await createAffiliateSupportCode({
      ownerUserId: String(userObjectId),
      createdByUserId: String((req as any).user?._id || "admin"),
      code: typeof req.body?.code === "string" ? req.body.code : undefined,
      label: typeof req.body?.label === "string" ? req.body.label : undefined,
    })
    return res.status(201).json({
      code: { id: String(code._id), code: code.code, label: code.label || "", active: code.active, createdAt: code.createdAt },
    })
  } catch (error: any) {
    if (error?.message === "invalid_affiliate_code") return res.status(400).json({ error: "invalid_affiliate_code" })
    if (error?.message === "affiliate_code_taken" || error?.code === 11000) return res.status(409).json({ error: "affiliate_code_taken" })
    console.error("[admin/affiliate] could not create support code:", error)
    return res.status(500).json({ error: "failed_to_create_affiliate_code" })
  }
}

export async function adminUpdateAffiliateSupportCode(req: Request, res: Response) {
  let userObjectId: mongoose.Types.ObjectId
  let codeObjectId: mongoose.Types.ObjectId
  try {
    userObjectId = new mongoose.Types.ObjectId(req.params.id)
    codeObjectId = new mongoose.Types.ObjectId(req.params.codeId)
  } catch { return res.status(400).json({ error: "invalid_id" }) }

  const $set: Record<string, unknown> = {}
  if (typeof req.body?.active === "boolean") {
    $set.active = req.body.active
    $set.deactivatedAt = req.body.active ? null : new Date()
    $set.deactivatedByUserId = req.body.active ? null : String((req as any).user?._id || "admin")
  }
  if (typeof req.body?.label === "string") $set.label = req.body.label.trim().slice(0, 50)
  if (!Object.keys($set).length) return res.status(400).json({ error: "no_valid_changes" })

  const code = await AffiliateSupportCode.findOneAndUpdate(
    { _id: codeObjectId, ownerUserId: String(userObjectId) },
    { $set },
    { new: true },
  ).lean() as any
  if (!code) return res.status(404).json({ error: "affiliate_code_not_found" })
  return res.json({ code: { id: String(code._id), code: code.code, label: code.label || "", active: code.active, createdAt: code.createdAt } })
}

export async function adminUpdateAffiliateReferral(req: Request, res: Response) {
  let referredObjectId: mongoose.Types.ObjectId
  try { referredObjectId = new mongoose.Types.ObjectId(req.params.referredUserId) }
  catch { return res.status(400).json({ error: "invalid_referred_user_id" }) }

  const action = String(req.body?.action || "")
  if (action !== "assign" && action !== "cancel") {
    return res.status(400).json({ error: "invalid_action" })
  }

  const referredUser = await User.findById(referredObjectId).select({ _id: 1 }).lean() as any
  if (!referredUser) return res.status(404).json({ error: "referred_user_not_found" })

  const referredUserId = String(referredObjectId)
  const adminUserId = String((req as any).user?._id || "admin")
  const current = await AffiliateAttribution.findOne({ referredUserId }).lean() as any
  const now = new Date()

  try {
    if (action === "cancel") {
      if (!current) return res.status(404).json({ error: "referral_attribution_not_found" })
      if (current.status === "cancelled") return res.json({ ok: true, changed: false })

      const result = await AffiliateAttribution.updateOne(
        { _id: current._id, status: { $ne: "cancelled" } },
        {
          $set: { status: "cancelled", cancelledAt: now, cancelledByUserId: adminUserId },
          $push: { history: {
            action: "cancelled",
            fromReferrerUserId: String(current.referrerUserId),
            fromReferralCode: String(current.referralCode),
            performedByUserId: adminUserId,
            at: now,
          } },
        },
      )
      if (result.modifiedCount === 0) return res.status(409).json({ error: "referral_changed_concurrently" })
      return res.json({ ok: true, changed: true })
    }

    let referrerObjectId: mongoose.Types.ObjectId
    try { referrerObjectId = new mongoose.Types.ObjectId(String(req.body?.referrerUserId || "")) }
    catch { return res.status(400).json({ error: "invalid_referrer_user_id" }) }
    const referrerUserId = String(referrerObjectId)
    if (referrerUserId === referredUserId) return res.status(400).json({ error: "self_referral_not_allowed" })

    const referrer = await User.findById(referrerObjectId).select({ _id: 1 }).lean()
    if (!referrer) return res.status(404).json({ error: "referrer_user_not_found" })
    const referralCode = await ensureAffiliateReferralCode(referrerObjectId)

    if (current?.status === "active" && String(current.referrerUserId) === referrerUserId) {
      return res.json({ ok: true, changed: false })
    }

    if (current) {
      const historyAction = current.status === "cancelled"
        ? "restored"
        : current.source === "admin" ? "reassigned" : "reassigned"
      const result = await AffiliateAttribution.updateOne(
        { _id: current._id },
        {
          $set: {
            referrerUserId,
            referralCode,
            status: "active",
            source: "admin",
          },
          $unset: { cancelledAt: 1, cancelledByUserId: 1, expiresAt: 1 },
          $push: { history: {
            action: historyAction,
            fromReferrerUserId: String(current.referrerUserId),
            fromReferralCode: String(current.referralCode),
            toReferrerUserId: referrerUserId,
            toReferralCode: referralCode,
            performedByUserId: adminUserId,
            at: now,
          } },
        },
      )
      if (result.modifiedCount === 0) return res.status(409).json({ error: "referral_changed_concurrently" })
      return res.json({ ok: true, changed: true })
    }

    const tokenId = randomBytes(32).toString("base64url")
    await AffiliateAttribution.create({
      referrerUserId,
      referralCode,
      tokenHash: hashAffiliateToken(tokenId),
      clickedAt: now,
      referredUserId,
      claimedAt: now,
      source: "admin",
      status: "active",
      history: [{
        action: "admin_assigned",
        toReferrerUserId: referrerUserId,
        toReferralCode: referralCode,
        performedByUserId: adminUserId,
        at: now,
      }],
    })
    return res.json({ ok: true, changed: true })
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "referral_attribution_conflict" })
    console.error("[admin/affiliate] update failed:", error)
    return res.status(500).json({ error: "failed_to_update_referral" })
  }
}

/**
 * PATCH /admin/users/:id
 * Atualiza campos editáveis pelo admin: firstName/lastName, role, plan,
 * emailVerified, phone, country, city.
 */
export async function updateUserByAdmin(req: Request, res: Response) {
  try {
    let oid: mongoose.Types.ObjectId
    try { oid = new mongoose.Types.ObjectId(req.params.id) }
    catch { return res.status(400).json({ error: "invalid_id" }) }

    const previousUser: any = await User.findById(oid).lean()
    if (!previousUser) return res.status(404).json({ error: "user_not_found" })

    const allowed = ["firstName", "lastName", "role", "plan", "emailVerified", "phone", "country", "city", "timezone"] as const
    const $set: Record<string, any> = {}
    const $unset: Record<string, any> = {}
    const $addToSet: Record<string, any> = {}
    for (const k of allowed) {
      if (k in req.body) $set[k] = req.body[k]
    }
    if (previousUser.role === "Business" && "role" in req.body) {
      return res.status(409).json({ error: "business_account_role_managed_by_workspace" })
    }
    // Valida timezone via Intl. Aceita null/"" pra resetar (cai pro SCHEDULER_TZ).
    if ("timezone" in req.body) {
      const tz = String(req.body.timezone || "").trim()
      if (tz) {
        try { new Intl.DateTimeFormat("en", { timeZone: tz }).format(new Date()) }
        catch { return res.status(400).json({ error: "invalid_timezone" }) }
        $set.timezone = tz
      } else {
        delete $set.timezone
        $unset.timezone = ""
      }
    }
    // Admin plan grant. Changing its expiration must not restart the quota
    // cycle; initialize planGrantedAt only when creating/reactivating a grant.
    if ("planExpiresAt" in req.body) {
      const raw = req.body.planExpiresAt
      const requestedPlan = String($set.plan ?? previousUser.plan ?? "free")
      const isPaidPlan = ["pro", "plus", "max"].includes(requestedPlan)
      const previousGrantActive =
        ["pro", "plus", "max"].includes(String(previousUser.plan || "free")) &&
        Boolean(previousUser.planGrantedAt) &&
        Boolean(previousUser.planExpiresAt) &&
        new Date(previousUser.planExpiresAt).getTime() > Date.now()
      if (raw === null || raw === "") {
        if (previousUser.planExpiresAt) $unset.planExpiresAt = ""
        // Removing an expiration makes this a permanent manual grant. Keep its
        // original anchor, or create one for a newly assigned paid plan.
        if (isPaidPlan && !previousUser.planGrantedAt) $set.planGrantedAt = new Date()
      } else {
        const d = new Date(raw)
        if (!isNaN(d.getTime()) && d.getTime() > Date.now()) {
          $set.planExpiresAt = d
          if (isPaidPlan && !previousGrantActive) $set.planGrantedAt = new Date()
        } else {
          return res.status(400).json({ error: "invalid_planExpiresAt" })
        }
      }
    }
    // Se admin baixou pra "free", limpa qualquer grant ativo (expiração + âncora)
    if ($set.plan === "free") {
      $unset.planExpiresAt = ""
      $unset.planGrantedAt = ""
    }
    // Username (admin pode forçar com validação + check de colisão)
    if (typeof req.body.username === "string") {
      const next = normalizeUsername(req.body.username)
      const v = validateUsername(next)
      if (!v.ok) return res.status(400).json({ error: "invalid_username", reason: v.reason })
      const current = normalizeUsername(String(previousUser.username || ""))
      if (next !== current) {
        const free = await isUsernameAvailable(next, String(oid))
        if (!free) return res.status(409).json({ error: "username_taken" })
      }
      $set.username = next
      $addToSet.reservedPlatformEmailHandles = {
        $each: [normalizeUsername(String(previousUser.username || "")), next].filter(Boolean),
      }
    }
    // Address (dot-set granular)
    if (req.body?.address && typeof req.body.address === "object") {
      const a = req.body.address as Record<string, unknown>
      for (const key of ["street", "number", "complement", "neighborhood", "state", "zipCode"] as const) {
        if (typeof a[key] === "string") $set[`address.${key}`] = (a[key] as string).trim()
      }
    }
    // addresses[] — substitui o array inteiro. Cada entry tem _id estável
    // (preservamos quando vem; geramos quando vazio). Garante que UM e só um
    // tem isPrimary=true (auto-marca o primeiro se admin não escolheu nenhum).
    if (Array.isArray(req.body.addresses)) {
      const norm = (req.body.addresses as any[])
        .map((a) => ({
          ...(a?.id ? { _id: a.id } : {}),
          label:        String(a?.label || "").trim().slice(0, 60),
          country:      String(a?.country || "").trim().slice(0, 80),
          city:         String(a?.city || "").trim().slice(0, 100),
          street:       String(a?.street || "").trim().slice(0, 200),
          number:       String(a?.number || "").trim().slice(0, 30),
          complement:   String(a?.complement || "").trim().slice(0, 100),
          neighborhood: String(a?.neighborhood || "").trim().slice(0, 100),
          state:        String(a?.state || "").trim().slice(0, 60),
          zipCode:      String(a?.zipCode || "").trim().slice(0, 20),
          isPrimary:    !!a?.isPrimary,
          showOnProfile: a?.showOnProfile === true,
        }))
        // Pula entries 100% vazias (admin removeu de fato)
        .filter((a) => a.label || a.country || a.city || a.street || a.zipCode)
      // Garante 1 primary só. Se nenhum marcado e tem entries, o 1º vira primary.
      let primarySeen = false
      for (const a of norm) {
        if (a.isPrimary && !primarySeen) { primarySeen = true }
        else a.isPrimary = false
      }
      if (!primarySeen && norm.length > 0) norm[0].isPrimary = true
      $set.addresses = norm
    }
    // Validações
    if ($set.role && !["Creator", "Adm"].includes($set.role)) {
      return res.status(400).json({ error: "invalid_role" })
    }
    if ($set.plan && !["free", "pro", "plus", "max"].includes($set.plan)) {
      return res.status(400).json({ error: "invalid_plan" })
    }
    if (typeof $set.emailVerified !== "undefined") {
      $set.emailVerified = !!$set.emailVerified
    }

    // followupSettings — sanitização rígida (anti-spam)
    if (req.body.followupSettings && typeof req.body.followupSettings === "object") {
      const clean = sanitizeFollowupSettings(req.body.followupSettings)
      $set["followupSettings.enabled"]      = clean.enabled
      $set["followupSettings.delayDays"]    = clean.delayDays
      $set["followupSettings.maxCount"]     = clean.maxCount
      $set["followupSettings.monthlyLimit"] = clean.monthlyLimit
    }

    // templates (array completo substitui)
    if (Array.isArray(req.body.templates)) {
      $set.templates = (req.body.templates as any[])
        .map((t) => ({
          id:    String(t?.id || ""),
          name:  String(t?.name || "").trim(),
          title: String(t?.title || "").trim(),
          body:  String(t?.body || "").trim(),
        }))
        .filter((t) => t.name.length > 0)
    }

    // followupTemplates (array completo substitui)
    if (Array.isArray(req.body.followupTemplates)) {
      $set.followupTemplates = (req.body.followupTemplates as any[])
        .map((t) => ({ id: t?.id || undefined, body: String(t?.body || "").trim() }))
        .filter((t) => t.body.length > 0)
    }
    // socialAccounts — admin pode preencher/sobrescrever manualmente.
    // Preserva source="oauth" (não rouba o vínculo OAuth real); senão marca
    // "manual" quando tem qualquer conteúdo. Sanitização: handle clamp, números
    // não-negativos, engagementRate ∈ [0, 100].
    if (req.body.socialAccounts && typeof req.body.socialAccounts === "object") {
      const platforms = ["instagram", "tiktok", "youtube"] as const
      const currentDoc: any = await User.findById(oid).select({ socialAccounts: 1 }).lean()
      for (const p of platforms) {
        const sa = (req.body.socialAccounts as any)[p]
        if (!sa || typeof sa !== "object") continue
        const handle = sa.handle != null ? String(sa.handle).trim().replace(/^@/, "").slice(0, 100) : ""
        const followers      = Math.max(0, Math.floor(Number(sa.followers)      || 0))
        const mediaCount     = Math.max(0, Math.floor(Number(sa.mediaCount)     || 0))
        const engagementRate = Math.max(0, Math.min(100, Number(sa.engagementRate) || 0))
        const hasContent = !!handle || followers > 0 || mediaCount > 0 || engagementRate > 0
        const currentSource = currentDoc?.socialAccounts?.[p]?.source || null
        const newSource = currentSource === "oauth" ? "oauth" : (hasContent ? "manual" : null)
        $set[`socialAccounts.${p}.handle`]         = handle || null
        $set[`socialAccounts.${p}.followers`]      = followers
        $set[`socialAccounts.${p}.mediaCount`]     = mediaCount
        $set[`socialAccounts.${p}.engagementRate`] = engagementRate
        $set[`socialAccounts.${p}.connected`]      = hasContent
        $set[`socialAccounts.${p}.source`]         = newSource
      }
    }

    // Recalcula `name` se firstName/lastName foram alterados
    if ($set.firstName !== undefined || $set.lastName !== undefined) {
      const fn = $set.firstName ?? previousUser.firstName ?? ""
      const ln = $set.lastName  ?? previousUser.lastName  ?? ""
      const composed = [fn, ln].filter(Boolean).join(" ").trim()
      if (composed) $set.name = composed
    }
    if (Object.keys($set).length === 0 && Object.keys($unset).length === 0) {
      return res.status(400).json({ error: "no_fields_to_update" })
    }

    const prevPlan: string | null = previousUser.plan ?? null
    const nextUserForQuota: any = {
      ...previousUser,
      ...(typeof $set.plan === "string" ? { plan: $set.plan } : {}),
    }
    if (Object.prototype.hasOwnProperty.call($set, "planExpiresAt")) {
      nextUserForQuota.planExpiresAt = $set.planExpiresAt
    }
    if (Object.prototype.hasOwnProperty.call($set, "planGrantedAt")) {
      nextUserForQuota.planGrantedAt = $set.planGrantedAt
    }
    if ("planExpiresAt" in $unset) delete nextUserForQuota.planExpiresAt
    if ("planGrantedAt" in $unset) delete nextUserForQuota.planGrantedAt

    // If the plan transition changes the quota-period key, carry this cycle's
    // consumed email/AI/follow-up usage into the new key instead of granting a
    // fresh allowance. Expiration edits on an active gift keep their anchor.
    Object.assign($set, await buildQuotaUsageCarryoverSet(oid, previousUser, nextUserForQuota))

    const update: Record<string, any> = {}
    if (Object.keys($set).length   > 0) update.$set   = $set
    if (Object.keys($unset).length > 0) update.$unset = $unset
    if (Object.keys($addToSet).length > 0) update.$addToSet = $addToSet
    let doc
    try {
      doc = await User.findByIdAndUpdate(oid, update, { new: true, runValidators: true })
    } catch (error: any) {
      if (error?.code === 11000 && typeof req.body.username === "string") {
        return res.status(409).json({ error: "username_taken" })
      }
      throw error
    }
    if (!doc) return res.status(404).json({ error: "user_not_found" })

    // Pós-update: se foi upgrade real, seta o pendingPlanWelcome.
    // Update separado pra não interferir com o update principal (válido sempre).
    if ($set.plan && prevPlan && isPlanUpgrade(prevPlan, $set.plan)) {
      await User.updateOne(
        { _id: oid },
        {
          $set: {
            "pendingPlanWelcome.fromPlan":    prevPlan,
            "pendingPlanWelcome.toPlan":      $set.plan,
            "pendingPlanWelcome.triggeredAt": new Date(),
            "pendingPlanWelcome.source":      "admin",
          },
        },
      )
      // Re-fetch pra response refletir o estado novo
      const fresh = await User.findById(oid)
      if (fresh) return res.json({ user: fresh.toJSON() })
    }

    return res.json({ ok: true, user: (doc as any).toJSON ? (doc as any).toJSON() : doc })
  } catch (err: any) {
    console.error("[admin/users:update] error:", err)
    return res.status(500).json({ error: "failed_to_update_user" })
  }
}

/**
 * GET /admin/emails
 * Lista paginada de mensagens (in/out) com filtros.
 */
export async function listAllEmails(req: Request, res: Response) {
  try {
    const q         = String((req.query.q as string) || "").trim()
    const direction = String((req.query.direction as string) || "").trim() // "outbound" | "inbound" | ""
    const status    = String((req.query.status as string) || "").trim()
    const userId    = String((req.query.userId as string) || "").trim()
    const brandId   = String((req.query.brandId as string) || "").trim()
    const fromStr   = String((req.query.from as string) || "").trim()
    const toStr     = String((req.query.to   as string) || "").trim()
    const page      = Math.max(parseInt(String(req.query.page  || "1"), 10) || 1, 1)
    const limit     = Math.min(Math.max(parseInt(String(req.query.limit || "20"), 10) || 20, 1), 100)

    const filter: any = {}
    if (direction === "outbound" || direction === "inbound") filter.direction = direction
    if (status) filter.status = status
    if (userId)  { try { filter.userId  = new mongoose.Types.ObjectId(userId)  } catch {} }
    if (brandId) {
      try {
        const convs = await Conversation.find({ brandId: new mongoose.Types.ObjectId(brandId) }).select({ _id: 1 }).lean()
        filter.conversationId = { $in: convs.map((c: any) => c._id) }
      } catch {}
    }
    if (q) {
      const rx = new RegExp(escapeRegex(q), "i")
      filter.$or = [{ subject: rx }, { fromAddress: rx }, { toAddress: rx }, { fromName: rx }]
    }
    if (fromStr && /^\d{4}-\d{2}-\d{2}$/.test(fromStr)) {
      filter.createdAt = filter.createdAt || {}
      filter.createdAt.$gte = dayjs(fromStr).startOf("day").toDate()
    }
    if (toStr && /^\d{4}-\d{2}-\d{2}$/.test(toStr)) {
      filter.createdAt = filter.createdAt || {}
      filter.createdAt.$lte = dayjs(toStr).endOf("day").toDate()
    }

    const [rows, total] = await Promise.all([
      Message.find(filter)
        .select({ html: 0, text: 0, providerEvents: 0 })
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Message.countDocuments(filter),
    ])

    // Lookup users + conversations + brands in batch
    const userIds  = [...new Set(rows.map((r: any) => String(r.userId)))]
    const convIds  = [...new Set(rows.map((r: any) => String(r.conversationId)))]
    const [users, convs] = await Promise.all([
      User.find({ _id: { $in: userIds } }).select({ email: 1, name: 1, firstName: 1, lastName: 1 }).lean(),
      Conversation.find({ _id: { $in: convIds } }).select({ brandId: 1, subject: 1, campaignId: 1 }).lean(),
    ])
    // Pula convs sem brandId (sender desconhecido) — String(null)="null" quebra ObjectId cast
    const brandIds = [...new Set(convs.map((c: any) => c.brandId ? String(c.brandId) : null).filter(Boolean))]
    const campIds  = [...new Set(convs.map((c: any) => c.campaignId ? String(c.campaignId) : null).filter(Boolean))]
    const [brands, camps] = await Promise.all([
      brandIds.length > 0
        ? Brand.find({ _id: { $in: brandIds } }).select({ name: 1, imageMime: 1 }).lean()
        : Promise.resolve([] as any[]),
      campIds.length > 0
        ? Campaign.find({ _id: { $in: campIds } }).select({ name: 1 }).lean()
        : Promise.resolve([] as any[]),
    ])

    const uMap = new Map<string, any>(users.map((u: any) => [String(u._id), u]))
    const cMap = new Map<string, any>(convs.map((c: any) => [String(c._id), c]))
    const bMap = new Map<string, any>(brands.map((b: any) => [String(b._id), b]))
    const campMap = new Map<string, any>((camps as any[]).map((k: any) => [String(k._id), k]))

    return res.json({
      data: (rows as any[]).map((m) => {
        const u = uMap.get(String(m.userId))
        const c = cMap.get(String(m.conversationId))
        const b = c ? bMap.get(String(c.brandId)) : null
        const k = c?.campaignId ? campMap.get(String(c.campaignId)) : null
        return {
          id:           String(m._id),
          direction:    m.direction,
          status:       m.status,
          provider:     m.provider || null,
          subject:      m.subject || "",
          fromName:     m.fromName || "",
          fromAddress:  m.fromAddress,
          toAddress:    m.toAddress,
          createdAt:    m.createdAt,
          firstOpenAt:  m.firstOpenAt || null,
          openCount:    Array.isArray(m.openEvents) ? m.openEvents.length : 0,
          error:        m.error || null,
          isFollowup:   !!m.isFollowup,
          followupIndex: m.followupIndex ?? null,
          conversationId: String(m.conversationId),
          user: u ? {
            id: String(u._id),
            email: u.email,
            name:  u.name || [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.email,
          } : null,
          brand: b ? {
            id:       String(b._id),
            name:     b.name,
            imageUrl: b.imageMime ? `/brands/${b._id}/image/file` : null,
          } : null,
          campaign: k ? { id: String(k._id), name: k.name } : null,
        }
      }),
      page, limit, total,
      totalPages: Math.max(Math.ceil(total / limit), 1),
    })
  } catch (err) {
    console.error("[admin/emails:list] error:", err)
    return res.status(500).json({ error: "failed_to_list_emails" })
  }
}

/**
 * GET /admin/emails/:id
 * Detalhe completo de uma mensagem (html, text, events).
 */
export async function getEmailDetail(req: Request, res: Response) {
  try {
    let oid: mongoose.Types.ObjectId
    try { oid = new mongoose.Types.ObjectId(req.params.id) }
    catch { return res.status(400).json({ error: "invalid_id" }) }

    const m = await Message.findById(oid).lean() as any
    if (!m) return res.status(404).json({ error: "not_found" })

    const [u, c] = await Promise.all([
      User.findById(m.userId).select({ email: 1, name: 1, firstName: 1, lastName: 1 }).lean() as any,
      Conversation.findById(m.conversationId).select({ brandId: 1, subject: 1, campaignId: 1 }).lean() as any,
    ])
    const [b, k] = await Promise.all([
      c?.brandId    ? Brand.findById(c.brandId).select({ name: 1, imageMime: 1 }).lean() as any : Promise.resolve(null),
      c?.campaignId ? Campaign.findById(c.campaignId).select({ name: 1 }).lean() as any        : Promise.resolve(null),
    ])

    return res.json({
      id:            String(m._id),
      direction:     m.direction,
      status:        m.status,
      provider:      m.provider || null,
      providerMsgId: m.providerMsgId || null,
      providerEvents: Array.isArray(m.providerEvents) ? m.providerEvents.map((e: any) => ({
        type: e.type, at: e.at,
      })) : [],
      subject:       m.subject || "",
      fromName:      m.fromName || "",
      fromAddress:   m.fromAddress,
      toAddress:     m.toAddress,
      html:          stripTrackingPixel(m.html || ""),
      text:          m.text || "",
      messageId:     m.messageId || null,
      inReplyTo:     m.inReplyTo || null,
      references:    m.references || null,
      createdAt:     m.createdAt,
      firstOpenAt:   m.firstOpenAt || null,
      openCount:     Array.isArray(m.openEvents) ? m.openEvents.length : 0,
      openEvents:    Array.isArray(m.openEvents) ? m.openEvents.slice(0, 50).map((e: any) => ({
        at: e.at, ip: e.ip || "", ua: e.ua || "",
      })) : [],
      error:         m.error || null,
      isFollowup:    !!m.isFollowup,
      followupIndex: m.followupIndex ?? null,
      conversationId: String(m.conversationId),
      user: u ? {
        id: String(u._id),
        email: u.email,
        name:  u.name || [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.email,
      } : null,
      brand: b ? {
        id: String(b._id),
        name: b.name,
        imageUrl: b.imageMime ? `/brands/${b._id}/image/file` : null,
      } : null,
      campaign: k ? { id: String(k._id), name: k.name } : null,
    })
  } catch (err) {
    console.error("[admin/email:get] error:", err)
    return res.status(500).json({ error: "failed_to_load_email" })
  }
}

/**
 * GET /admin/ai-logs
 * Query: ?page=1&limit=50&userId=...&feature=...&search=...
 *
 * Lista paginada de chamadas à LLM. Inclui input/output truncado pra preview;
 * /admin/ai-logs/:id devolve o full body. Mais novo primeiro.
 */
export async function listAiUsageLogs(req: Request, res: Response) {
  try {
    const page  = Math.max(1, Number(req.query.page  || 1))
    const limit = Math.min(100, Math.max(10, Number(req.query.limit || 50)))
    const skip  = (page - 1) * limit

    const filter: any = {}
    if (req.query.userId) {
      try { filter.userId = new mongoose.Types.ObjectId(String(req.query.userId)) }
      catch { /* invalid id → no match */ filter.userId = null }
    }
    if (req.query.feature) filter.feature = String(req.query.feature)
    // Scope: filtra dentro de template_generate — drafts ad-hoc pra brand específica
    // (com brandId) vs templates genéricos.
    // - $in [null, ""] casa null/empty/missing (Mongo trata $in:[null] como
    //   match em docs SEM o campo também — cobre logs antigos pré-brandId).
    // - "brand" exige campo presente E não-null/empty.
    const scope = String(req.query.scope || "")
    if (scope === "brand") {
      filter["input.brandId"] = { $exists: true, $nin: [null, ""] }
    } else if (scope === "generic") {
      filter["input.brandId"] = { $in: [null, ""] }
    }
    // Date range — espera "YYYY-MM-DD"
    const fromStr = String(req.query.from || "").trim()
    const toStr   = String(req.query.to   || "").trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(fromStr) || /^\d{4}-\d{2}-\d{2}$/.test(toStr)) {
      filter.createdAt = {} as any
      if (/^\d{4}-\d{2}-\d{2}$/.test(fromStr)) filter.createdAt.$gte = dayjs(fromStr).startOf("day").toDate()
      if (/^\d{4}-\d{2}-\d{2}$/.test(toStr))   filter.createdAt.$lte = dayjs(toStr).endOf("day").toDate()
    }
    if (req.query.search) {
      const s = String(req.query.search).trim()
      if (s) filter.$or = [
        { "input.prompt":    { $regex: s, $options: "i" } },
        { "input.brandName": { $regex: s, $options: "i" } },
        { "output.name":     { $regex: s, $options: "i" } },
        { "output.subject":  { $regex: s, $options: "i" } },
      ]
    }

    const [logs, total] = await Promise.all([
      AiUsageLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      AiUsageLog.countDocuments(filter),
    ])

    // Hydrate user info pra UI — pula userId null (logs system-wide tipo brand_context_fetch)
    const userIds = Array.from(new Set(
      (logs as any[])
        .map((l) => l.userId)
        .filter((id) => id != null && mongoose.Types.ObjectId.isValid(id))
        .map((id) => String(id))
    ))
    const users = await User.find({ _id: { $in: userIds } })
      .select({ email: 1, firstName: 1, lastName: 1, plan: 1 }).lean() as any[]
    const userMap = new Map(users.map((u) => [String(u._id), u]))

    const items = (logs as any[]).map((l) => {
      const u = userMap.get(String(l.userId))
      // Previews variam por feature — template_generate tem prompt/name/subject,
      // brand_context_fetch tem brandName/summary, etc.
      let inputPreview = ""
      let outputPreview = ""
      if (l.feature === "brand_context_fetch") {
        inputPreview  = String(l.input?.brandName || "")
        outputPreview = String(l.output?.summary  || "").slice(0, 160)
      } else {
        inputPreview  = String(l.input?.prompt || "").slice(0, 160)
        outputPreview = String(l.output?.name  || "") + (l.output?.subject ? ` — ${l.output.subject}` : "")
      }
      // userId pode ser null (ex: brand_context_fetch é system-wide, não user-bound)
      const userObj = u ? {
        id:    String(u._id),
        email: u.email,
        name:  [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.email,
        plan:  u.plan || "free",
      } : l.userId == null
        ? { id: "", email: "(system)", name: "(system)", plan: "free" }
        : { id: String(l.userId), email: "(deleted user)", name: "(deleted user)", plan: "free" }
      return {
        id:        String(l._id),
        createdAt: l.createdAt,
        feature:   l.feature,
        provider:  l.provider,
        model:     l.model,
        user:      userObj,
        inputPreview,
        outputPreview,
        tokens:    l.tokens,
        credits:   l.credits,
      }
    })

    return res.json({ items, total, page, limit, pages: Math.ceil(total / limit) })
  } catch (err) {
    console.error("[admin/ai-logs] error:", err)
    return res.status(500).json({ error: "failed_to_load_logs" })
  }
}

/**
 * GET /admin/ai-logs/:id
 * Detalhe completo de uma chamada — input/output full, sem truncate.
 */
export async function getAiUsageLogDetail(req: Request, res: Response) {
  try {
    let oid: mongoose.Types.ObjectId
    try { oid = new mongoose.Types.ObjectId(req.params.id) }
    catch { return res.status(400).json({ error: "invalid_id" }) }

    const log = await AiUsageLog.findById(oid).lean() as any
    if (!log) return res.status(404).json({ error: "log_not_found" })

    const user = await User.findById(log.userId).select({ email: 1, firstName: 1, lastName: 1, plan: 1 }).lean() as any
    return res.json({
      log: {
        id:        String(log._id),
        createdAt: log.createdAt,
        feature:   log.feature,
        provider:  log.provider,
        model:     log.model,
        input:     log.input,
        output:    log.output,
        tokens:    log.tokens,
        credits:   log.credits,
        raw:       log.raw || null,
        user: user ? {
          id:    String(user._id),
          email: user.email,
          name:  [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.email,
          plan:  user.plan || "free",
        } : { id: String(log.userId), email: "(deleted user)", name: "(deleted user)", plan: "free" },
      },
    })
  } catch (err) {
    console.error("[admin/ai-logs:get] error:", err)
    return res.status(500).json({ error: "failed_to_load_log" })
  }
}

/**
 * POST /admin/campaigns/:id/action
 * Body: { action: "start" | "pause" | "resume" | "complete" | "archive" }
 *
 * Admin pode operar qualquer campanha (não filtra por userId). Replica a
 * lógica das ações do user (pause silencia FUs+ONR, resume re-agenda) sem
 * exigir que o admin esteja logado como o dono da campanha.
 */
export async function adminCampaignAction(req: Request, res: Response) {
  try {
    let oid: mongoose.Types.ObjectId
    try { oid = new mongoose.Types.ObjectId(req.params.id) }
    catch { return res.status(400).json({ error: "invalid_id" }) }

    const action = String((req.body as any)?.action || "").trim()
    const camp = await Campaign.findById(oid) as any
    if (!camp) return res.status(404).json({ error: "campaign_not_found" })

    const now = new Date()
    const currentStatus = camp.status as string

    // Tabela de transições válidas — protege contra estados inválidos.
    const transitions: Record<string, string[]> = {
      start:    ["draft"],
      pause:    ["active"],
      resume:   ["paused"],
      complete: ["active", "paused"],
      archive:  ["draft", "active", "paused", "completed"],
    }
    if (!transitions[action]) return res.status(400).json({ error: "invalid_action" })
    if (!transitions[action].includes(currentStatus)) {
      return res.status(400).json({ error: "invalid_transition", from: currentStatus, action })
    }

    if (action === "start") {
      camp.status = "active"
      camp.launchedAt = now
      camp.events.push({ kind: "launched", at: now, text: "Campaign launched (by admin)" })
      await camp.save()
    } else if (action === "pause") {
      camp.status = "paused"
      camp.pausedAt = now
      camp.events.push({ kind: "paused", at: now, text: "Campaign paused (by admin)" })
      await camp.save()
      // Silencia FUs/ONR pendentes nessa campanha
      await Conversation.updateMany(
        { campaignId: oid, status: "open" },
        { $set: { nextFollowupAt: null, nextOnrFollowupAt: null, stopReason: "campaign_paused" } },
      )
    } else if (action === "resume") {
      camp.status = "active"
      camp.events.push({ kind: "resumed", at: now, text: "Campaign resumed (by admin)" })
      await camp.save()
      // Re-agenda FUs pendentes pra "now + delay" (mesma regra do user controller)
      await Conversation.updateMany(
        {
          campaignId: oid,
          status: "open",
          $expr: { $lt: ["$followupIndex", "$followupMax"] },
          stopReason: "campaign_paused",
        },
        [
          {
            $set: {
              nextFollowupAt: {
                $dateAdd: { startDate: now, unit: "day", amount: { $ifNull: ["$followupDelayDays", 7] } },
              },
              stopReason: null,
            },
          },
        ],
      )
    } else if (action === "complete") {
      camp.status = "completed"
      camp.completedAt = now
      camp.events.push({ kind: "completed", at: now, text: "Campaign completed (by admin)" })
      await camp.save()
      await Conversation.updateMany(
        { campaignId: oid, status: "open" },
        { $set: { nextFollowupAt: null, nextOnrFollowupAt: null, stopReason: "campaign_completed" } },
      )
    } else if (action === "archive") {
      camp.status = "archived"
      camp.events.push({ kind: "completed", at: now, text: "Campaign archived (by admin)", detail: "archived" })
      await camp.save()
    }

    return res.json({ campaign: { id: String(camp._id), status: camp.status } })
  } catch (err) {
    console.error("[admin/campaigns:action] error:", err)
    return res.status(500).json({ error: "failed_to_apply_action" })
  }
}

/**
 * PATCH /admin/campaigns/:id
 * Atualiza settings da campanha (qualquer user) sem mexer em queue/brands/
 * templates. Aceita: name, schedule.*, followup.*, openedNoreply.*.
 * Sanitização defensiva pra valores inválidos cairem em defaults safe.
 */
export async function adminUpdateCampaignSettings(req: Request, res: Response) {
  try {
    let oid: mongoose.Types.ObjectId
    try { oid = new mongoose.Types.ObjectId(req.params.id) }
    catch { return res.status(400).json({ error: "invalid_id" }) }

    const body = req.body || {}
    const $set: Record<string, any> = {}

    if (typeof body.name === "string") {
      const n = body.name.trim().slice(0, 120)
      if (n) $set.name = n
    }

    if (body.schedule && typeof body.schedule === "object") {
      const s = body.schedule
      // sendDays: array de 0..6 únicos
      if (Array.isArray(s.sendDays)) {
        const days = Array.from(new Set(
          s.sendDays.map((d: any) => Math.floor(Number(d))).filter((d: number) => d >= 0 && d <= 6),
        )).sort()
        if (days.length > 0) $set["schedule.sendDays"] = days
      }
      if (Number.isFinite(Number(s.sendHourStart))) {
        $set["schedule.sendHourStart"] = Math.max(0, Math.min(23, Math.floor(Number(s.sendHourStart))))
      }
      if (Number.isFinite(Number(s.sendHourEnd))) {
        $set["schedule.sendHourEnd"]   = Math.max(1, Math.min(24, Math.floor(Number(s.sendHourEnd))))
      }
      if (Number.isFinite(Number(s.contactsPerWeek))) {
        $set["schedule.contactsPerWeek"] = Math.max(1, Math.min(200, Math.floor(Number(s.contactsPerWeek))))
      }
      if (Number.isFinite(Number(s.loopCooldownDays))) {
        $set["schedule.loopCooldownDays"] = Math.max(7, Math.min(365, Math.floor(Number(s.loopCooldownDays))))
      }
      if (typeof s.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.startDate)) {
        $set["schedule.startDate"] = new Date(s.startDate + "T00:00:00")
      }
    }

    if (body.followup && typeof body.followup === "object") {
      if (typeof body.followup.enabled === "boolean") {
        $set["followup.enabled"] = body.followup.enabled
      }
      if (Number.isFinite(Number(body.followup.delayDays))) {
        $set["followup.delayDays"] = Math.max(1, Math.min(60, Math.floor(Number(body.followup.delayDays))))
      }
      if (Array.isArray(body.followup.templateIds)) {
        $set["followup.templateIds"] = body.followup.templateIds
          .map((id: any) => String(id || "").trim())
          .filter(Boolean)
          .slice(0, 3)
      }
    }

    if (body.openedNoreply && typeof body.openedNoreply === "object") {
      if (typeof body.openedNoreply.enabled === "boolean") {
        $set["openedNoreply.enabled"] = body.openedNoreply.enabled
      }
      if (Number.isFinite(Number(body.openedNoreply.delayDays))) {
        $set["openedNoreply.delayDays"] = Math.max(0, Math.min(14, Math.floor(Number(body.openedNoreply.delayDays))))
      }
      if (typeof body.openedNoreply.templateId === "string") {
        $set["openedNoreply.templateId"] = body.openedNoreply.templateId.trim()
      }
    }

    if (typeof body.initialTemplateId === "string" && body.initialTemplateId.trim()) {
      $set.initialTemplateId = body.initialTemplateId.trim()
    }

    if (Number.isFinite(Number(body.campaignQuotaPct))) {
      const v = Number(body.campaignQuotaPct)
      $set.campaignQuotaPct = Math.max(0.1, Math.min(1, v))
    }

    // brandIds + queue — substitui ambos. Frontend é responsável por keep em
    // sync (admin remove brand → remove de ambos). Sanitiza: cada queue item
    // tem brandId válido + emails lowercase/dedup.
    if (Array.isArray(body.queue)) {
      const queue = (body.queue as any[])
        .map((q) => ({
          brandId: q?.brandId ? new mongoose.Types.ObjectId(String(q.brandId)) : null,
          emails: Array.isArray(q?.emails)
            ? Array.from(new Set(q.emails.map((e: any) => String(e || "").toLowerCase().trim()).filter(Boolean)))
            : [],
        }))
        .filter((q) => q.brandId && q.emails.length > 0)
      $set.queue = queue
      // brandIds = únicos derivados da queue (source-of-truth são os brandId no queue)
      $set.brandIds = Array.from(new Set(queue.map((q) => String(q.brandId)))).map((id) => new mongoose.Types.ObjectId(id))
    }

    if (Object.keys($set).length === 0) {
      return res.status(400).json({ error: "no_fields_to_update" })
    }

    const updated = await Campaign.findByIdAndUpdate(oid, { $set }, { new: true })
    if (!updated) return res.status(404).json({ error: "campaign_not_found" })
    return res.json({ campaign: { id: String(updated._id), status: updated.status } })
  } catch (err) {
    console.error("[admin/campaigns:update] error:", err)
    return res.status(500).json({ error: "failed_to_update_campaign" })
  }
}

/**
 * GET /admin/campaigns/:id
 * Devolve a queue completa + config da campanha pra admin poder simular o
 * schedule no popup do user (usando o mesmo buildContactSchedule do creator).
 * Inclui brand names pra renderizar bonito sem segunda chamada.
 */
export async function adminGetCampaignSchedule(req: Request, res: Response) {
  try {
    let oid: mongoose.Types.ObjectId
    try { oid = new mongoose.Types.ObjectId(req.params.id) }
    catch { return res.status(400).json({ error: "invalid_id" }) }

    const camp = await Campaign.findById(oid).lean() as any
    if (!camp) return res.status(404).json({ error: "campaign_not_found" })

    // Mapa brandId → name pra renderizar a lista de envios sem 2ª query
    const brandIds = Array.from(new Set(
      (camp.queue || []).map((q: any) => String(q.brandId)).filter(Boolean),
    ))
    const brands = brandIds.length > 0
      ? await Brand.find({ _id: { $in: brandIds } }).select({ name: 1 }).lean() as any[]
      : []
    const brandNameById = new Map<string, string>(brands.map((b) => [String(b._id), b.name]))

    // Status por (brandId, email) baseado em Conversation — replied > sent > pending
    const convs = await Conversation.find({ $or: [{ campaignId: oid }, { campaignIds: oid }] })
      .select({ brandId: 1, brandEmail: 1, status: 1 }).lean() as any[]
    const statusMap = new Map<string, string>()
    for (const c of convs) {
      const key = `${String(c.brandId)}|${String(c.brandEmail || "").toLowerCase()}`
      const cur = statusMap.get(key)
      // replied tem prioridade total — preserva mesmo se houver convs antigas com outro status
      if (c.status === "replied") statusMap.set(key, "replied")
      else if (!cur || cur === "pending") statusMap.set(key, c.status === "open" ? "sent" : (c.status || "pending"))
    }

    // Limite mensal do user (pro buildContactSchedule respeitar a cota)
    const user = await User.findById(camp.userId).lean() as any
    const userPlan = (user?.plan || "free") as keyof typeof PLAN_LIMITS
    const accountMonthlyLimit = PLAN_LIMITS[userPlan]?.emailsPerMonth ?? PLAN_LIMITS.free.emailsPerMonth

    return res.json({
      campaign: {
        id:           String(camp._id),
        userId:       String(camp.userId),
        name:         camp.name,
        status:       camp.status,
        createdAt:    camp.createdAt,
        launchedAt:   camp.launchedAt || null,
        accountMonthlyEmailLimit: accountMonthlyLimit,
        campaignQuotaPct: Number(camp.campaignQuotaPct ?? 0.8),
        initialTemplateId: camp.initialTemplateId || "",
        schedule: camp.schedule ? {
          sendDays:         Array.isArray(camp.schedule.sendDays) ? camp.schedule.sendDays : [1,2,3,4,5],
          sendHourStart:    Number(camp.schedule.sendHourStart ?? 9),
          sendHourEnd:      Number(camp.schedule.sendHourEnd   ?? 18),
          contactsPerWeek:  Number(camp.schedule.contactsPerWeek  ?? 5),
          loopCooldownDays: Number(camp.schedule.loopCooldownDays ?? 30),
          startDate:        camp.schedule.startDate || null,
        } : null,
        followup: camp.followup ? {
          enabled:     !!camp.followup.enabled,
          delayDays:   Number(camp.followup.delayDays || 7),
          steps:       Array.isArray(camp.followup.templateIds) ? camp.followup.templateIds.filter(Boolean).length : 0,
          templateIds: Array.isArray(camp.followup.templateIds) ? camp.followup.templateIds.filter(Boolean) : [],
        } : null,
        openedNoreply: camp.openedNoreply ? {
          enabled:    !!camp.openedNoreply.enabled,
          delayDays:  Number(camp.openedNoreply.delayDays ?? 2),
          templateId: camp.openedNoreply.templateId || "",
        } : null,
        queue: (camp.queue || []).map((q: any) => {
          const bid = String(q.brandId)
          const emails: string[] = Array.isArray(q.emails) ? q.emails : []
          const emailStatus: Record<string, string> = {}
          for (const e of emails) {
            emailStatus[e] = statusMap.get(`${bid}|${String(e).toLowerCase()}`) || "pending"
          }
          return { brandId: bid, brandName: brandNameById.get(bid) || "(unknown)", emails, emailStatus }
        }),
      },
    })
  } catch (err) {
    console.error("[admin/campaigns:get] error:", err)
    return res.status(500).json({ error: "failed_to_load_campaign" })
  }
}

/**
 * POST /admin/brands/:id/emails/unbounce — limpa bouncedAt + bounceReason
 * de um email específico de uma brand. Permite ao admin reabilitar um
 * endereço marcado erroneamente como bounced (provider falso positivo,
 * mailbox temporariamente cheia, etc.) sem ter que recriar o email.
 * Body: { email: string }
 */
export async function adminClearBrandEmailBounce(req: Request, res: Response) {
  try {
    const id = req.params.id
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: "invalid_brand_id" })
    }
    const email = String(req.body?.email || "").trim().toLowerCase()
    if (!email) return res.status(400).json({ error: "missing_email" })

    // Clear both the live contact and the durable history so the next
    // Business directory sync cannot reapply an old bounce to this address.
    const normalizedEmail = email.toLowerCase()
    const result = await Brand.updateOne(
      { _id: new mongoose.Types.ObjectId(id) },
      [{
        $set: {
          emailList: {
            $map: {
              input: { $ifNull: ["$emailList", []] },
              as: "row",
              in: {
                $cond: [
                  { $eq: [{ $toLower: "$$row.email" }, { $literal: normalizedEmail }] },
                  { $mergeObjects: ["$$row", { bouncedAt: null, bounceReason: null }] },
                  "$$row",
                ],
              },
            },
          },
          emailVerificationHistory: {
            $map: {
              input: { $ifNull: ["$emailVerificationHistory", []] },
              as: "row",
              in: {
                $cond: [
                  { $eq: [{ $toLower: "$$row.email" }, { $literal: normalizedEmail }] },
                  { $mergeObjects: ["$$row", { bouncedAt: null, bounceReason: null }] },
                  "$$row",
                ],
              },
            },
          },
        },
      }] as any,
    )

    if (result.matchedCount === 0) return res.status(404).json({ error: "brand_not_found" })
    return res.json({ ok: true, modified: result.modifiedCount })
  } catch (err) {
    console.error("[admin/brands:unbounce] error:", err)
    return res.status(500).json({ error: "failed_to_clear_bounce" })
  }
}

const BRAND_ACTIVITY_SENT_STATUSES = ["sent", "delivered", "bounced"]

/**
 * Retorna o escopo de conversas de uma brand. Conversas novas guardam brandId;
 * as antigas criadas pelo envio manual podem não ter o id, então associamos
 * pelo endereço da brand quando ele aparece em uma única brand.
 */
async function getBrandActivityScope(brandId: mongoose.Types.ObjectId) {
  const brand = await Brand.findById(brandId).select({ _id: 1, emailList: 1 }).lean() as any
  if (!brand) return null

  const emails: string[] = [...new Set<string>((brand.emailList || [])
    .map((row: any) => String(typeof row === "string" ? row : row?.email || "").trim().toLowerCase())
    .filter(Boolean))]
  const emailOwners = new Map<string, Set<string>>(emails.map((email) => [email, new Set([String(brand._id)])]))
  if (emails.length) {
    const otherBrands = await Brand.find({ _id: { $ne: brand._id }, "emailList.email": { $in: emails } })
      .select({ _id: 1, emailList: 1 })
      .lean() as any[]
    for (const otherBrand of otherBrands) {
      for (const row of otherBrand.emailList || []) {
        const email = String(typeof row === "string" ? row : row?.email || "").trim().toLowerCase()
        if (!emails.includes(email)) continue
        emailOwners.get(email)?.add(String(otherBrand._id))
      }
    }
  }
  const uniqueEmails = emails.filter((email) => emailOwners.get(email)?.size === 1)
  const conversations = await Conversation.find({
    $or: [
      { brandId: brand._id },
      ...(uniqueEmails.length ? [{ brandId: null, brandEmail: { $in: uniqueEmails } }] : []),
    ],
  }).select({ _id: 1 }).lean()

  return { brand, conversationIds: conversations.map((row: any) => row._id as mongoose.Types.ObjectId) }
}

function isBrandActivityMessageMatch() {
  return {
    $or: [
      { direction: "inbound" },
      { direction: "outbound", status: { $in: BRAND_ACTIVITY_SENT_STATUSES } },
    ],
  }
}

/** GET /admin/brands/email-activity-summary?ids=id1,id2 — totals for the visible admin page. */
export async function getAdminBrandEmailActivitySummary(req: Request, res: Response) {
  try {
    const rawIds = String(req.query.ids || "").split(",").map((id) => id.trim()).filter(Boolean)
    const ids = [...new Set(rawIds)].filter((id) => mongoose.Types.ObjectId.isValid(id)).slice(0, 100)
    if (!ids.length) return res.json({ data: {} })

    const objectIds = ids.map((id) => new mongoose.Types.ObjectId(id))
    const brands = await Brand.find({ _id: { $in: objectIds } }).select({ _id: 1, emailList: 1 }).lean() as any[]
    const summaries: Record<string, { sentCount: number; replyCount: number }> = {}
    const brandById = new Map<string, string>()
    const emailOwners = new Map<string, Set<string>>()
    for (const id of ids) summaries[id] = { sentCount: 0, replyCount: 0 }
    for (const brand of brands) {
      const brandId = String(brand._id)
      brandById.set(brandId, brandId)
      for (const row of brand.emailList || []) {
        const email = String(typeof row === "string" ? row : row?.email || "").trim().toLowerCase()
        if (!email) continue
        const owners = emailOwners.get(email) || new Set<string>()
        owners.add(brandId)
        emailOwners.set(email, owners)
      }
    }

    const uniqueEmails = [...emailOwners.entries()].filter(([, owners]) => owners.size === 1).map(([email]) => email)
    const conversations = await Conversation.find({
      $or: [
        { brandId: { $in: objectIds } },
        ...(uniqueEmails.length ? [{ brandId: null, brandEmail: { $in: uniqueEmails } }] : []),
      ],
    }).select({ _id: 1, brandId: 1, brandEmail: 1 }).lean() as any[]

    const conversationBrand = new Map<string, string>()
    for (const conversation of conversations) {
      const explicitBrandId = conversation.brandId ? String(conversation.brandId) : ""
      const resolvedBrandId = explicitBrandId && brandById.has(explicitBrandId)
        ? explicitBrandId
        : emailOwners.get(String(conversation.brandEmail || "").toLowerCase())?.size === 1
          ? [...(emailOwners.get(String(conversation.brandEmail || "").toLowerCase()) || [])][0]
          : ""
      if (resolvedBrandId) conversationBrand.set(String(conversation._id), resolvedBrandId)
    }

    const conversationIds = [...conversationBrand.keys()].map((id) => new mongoose.Types.ObjectId(id))
    if (conversationIds.length) {
      const grouped = await Message.aggregate([
        { $match: { conversationId: { $in: conversationIds }, ...isBrandActivityMessageMatch() } },
        { $group: { _id: { conversationId: "$conversationId", direction: "$direction" }, count: { $sum: 1 } } },
      ])
      for (const row of grouped) {
        const brandId = conversationBrand.get(String(row._id.conversationId))
        if (!brandId) continue
        if (row._id.direction === "outbound") summaries[brandId].sentCount += Number(row.count || 0)
        else if (row._id.direction === "inbound") summaries[brandId].replyCount += Number(row.count || 0)
      }
    }

    return res.json({ data: summaries })
  } catch (err) {
    console.error("[admin/brands:activity-summary] error:", err)
    return res.status(500).json({ error: "failed_to_load_brand_activity" })
  }
}

/** GET /admin/brands/:id/email-activity — all-time totals plus paginated message log. */
export async function getAdminBrandEmailActivity(req: Request, res: Response) {
  try {
    const id = String(req.params.id || "")
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ error: "invalid_brand_id" })
    const scope = await getBrandActivityScope(new mongoose.Types.ObjectId(id))
    if (!scope) return res.status(404).json({ error: "brand_not_found" })

    const page = Math.max(1, Math.min(100000, Number.parseInt(String(req.query.page || "1"), 10) || 1))
    const limit = Math.max(1, Math.min(50, Number.parseInt(String(req.query.limit || "10"), 10) || 10))
    const conversationIds = scope.conversationIds
    const match = { conversationId: { $in: conversationIds }, ...isBrandActivityMessageMatch() }

    const [counts, total, messages] = await Promise.all([
      conversationIds.length
        ? Message.aggregate([
            { $match: match },
            { $group: { _id: "$direction", count: { $sum: 1 } } },
          ])
        : Promise.resolve([]),
      conversationIds.length ? Message.countDocuments(match) : Promise.resolve(0),
      conversationIds.length
        ? Message.find(match)
            .sort({ createdAt: -1, _id: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .select({ conversationId: 1, userId: 1, direction: 1, fromAddress: 1, fromName: 1, toAddress: 1, subject: 1, status: 1, isFollowup: 1, createdAt: 1 })
            .lean()
        : Promise.resolve([]),
    ])

    const countByDirection = new Map<string, number>(counts.map((row: any) => [String(row._id), Number(row.count || 0)]))
    const userIds = [...new Set((messages as any[]).map((message) => String(message.userId)).filter(Boolean))]
    const users = userIds.length
      ? await User.find({ _id: { $in: userIds.map((userId) => new mongoose.Types.ObjectId(userId)) } })
          .select({ _id: 1, firstName: 1, lastName: 1, username: 1, email: 1 })
          .lean() as any[]
      : []
    const userById = new Map(users.map((user: any) => [String(user._id), user]))
    const data = (messages as any[]).map((message) => {
      const user = userById.get(String(message.userId))
      const creatorName = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim()
      return {
        id: String(message._id),
        conversationId: String(message.conversationId),
        direction: message.direction,
        fromAddress: message.fromAddress,
        fromName: message.fromName || "",
        toAddress: message.toAddress,
        subject: message.subject || "",
        status: message.status,
        isFollowup: !!message.isFollowup,
        createdAt: message.createdAt,
        creatorName: creatorName || user?.username || user?.email || "Unknown creator",
        creatorEmail: user?.email || "",
      }
    })

    return res.json({
      brandId: id,
      sentCount: countByDirection.get("outbound") || 0,
      replyCount: countByDirection.get("inbound") || 0,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      data,
    })
  } catch (err) {
    console.error("[admin/brands:activity] error:", err)
    return res.status(500).json({ error: "failed_to_load_brand_activity" })
  }
}
