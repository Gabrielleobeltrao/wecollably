import { User } from "../models/user.js"
import { AffiliateAttribution } from "../models/affiliateAttribution.js"
import { AffiliatePayment } from "../models/affiliatePayment.js"
import { AffiliateSupportCode } from "../models/affiliateSupportCode.js"
import { AffiliatePayoutSettings, AffiliateWithdrawal, WITHDRAWAL_OPEN_STATUSES } from "../models/affiliateWithdrawal.js"
import { ensureAffiliateReferralCode } from "./affiliateCode.js"
import { ensureAffiliateSupportCode } from "./affiliateSupportCodes.js"
import { affiliateAccessQuery, isAffiliateAccessEnabled } from "./affiliateAccess.js"
import { AFFILIATE_MINIMUM_PAYOUT_CENTS, backfillAffiliatePaymentCommissions, calculateAffiliateCommissionCents, getAffiliateCommissionRateBps } from "./affiliateCommission.js"

export const AFFILIATE_MANAGER_SECTIONS = [
  "overview", "codes", "link", "referrals_recent", "referrals_active", "referrals_pending", "referrals_cancelled", "payments", "payout",
] as const
export type AffiliateManagerSection = typeof AFFILIATE_MANAGER_SECTIONS[number]

function affiliateLink(code: string) {
  const base = String(process.env.FRONT_BASE_URL || "http://localhost:5180").trim().replace(/\/+$/, "")
  const link = new URL(base)
  link.searchParams.set("ref", code)
  return link.toString()
}

function displayName(user: any) {
  return String(user?.name || [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim() || "Creator")
}

function statusForReferral({ attribution, payment, referred, ownerUserId, now }: {
  attribution: any; payment: any; referred: any; ownerUserId: string; now: number
}): "Active" | "Pending" | "Cancelled" {
  const history = Array.isArray(attribution?.history) ? attribution.history : []
  const assignments = history
    .filter((event: any) => String(event.toReferrerUserId || "") === ownerUserId && event.toReferralCode)
    .sort((a: any, b: any) => new Date(a.at).getTime() - new Date(b.at).getTime())
  const latestAssignment = assignments.at(-1)
  const currentlyAssigned = attribution?.status === "active" && String(attribution.referrerUserId) === ownerUserId
  const assignedAt = latestAssignment?.at || (currentlyAssigned ? attribution?.claimedAt || attribution?.clickedAt : null)
  const latestPaidAt = payment?.latestPayment?.paidAt ? new Date(payment.latestPayment.paidAt) : null
  const paymentAgeMs = latestPaidAt ? now - latestPaidAt.getTime() : null
  const paidInCycle = paymentAgeMs != null && paymentAgeMs >= 0 && paymentAgeMs <= 30 * 24 * 60 * 60 * 1000
  const paidInCurrentRelationship = !!latestPaidAt && (!assignedAt || latestPaidAt.getTime() >= new Date(assignedAt).getTime())
  const cancelled = referred?.stripe?.status === "canceled" || referred?.stripe?.cancelAtPeriodEnd === true
    || (attribution?.status === "cancelled" && String(attribution.referrerUserId) === ownerUserId)
  if (cancelled) return "Cancelled"
  if (paidInCycle && (!currentlyAssigned || paidInCurrentRelationship)) return "Active"
  if (currentlyAssigned && (!paidInCurrentRelationship || !paidInCycle)) return "Pending"
  return "Cancelled"
}

/** Returns a small, server-authored affiliate snapshot for the authenticated account only. */
export async function getCreatorAffiliateSnapshot(
  userId: string,
  sections: AffiliateManagerSection[],
  options: { ensureCodes?: boolean; backfillCommissions?: boolean } = {},
) {
  const owner: any = await User.findOne({ _id: userId, ...affiliateAccessQuery })
    .select({ _id: 1, affiliateAccessSetByAdmin: 1, affiliateEnabled: 1, affiliateReferralCode: 1, affiliateCommissionRateBps: 1, affiliateWithdrawalsEnabled: 1, stripeGlobalPayoutsOnboardingStatus: 1 })
    .lean()
  if (!owner || !isAffiliateAccessEnabled(owner)) return null
  const sectionSet = new Set(sections)
  const needsCodes = sectionSet.has("codes") || sectionSet.has("link") || sectionSet.has("overview")
  const needsReferrals = sectionSet.has("overview") || sections.some((section) => section.startsWith("referrals_"))
  const needsPayments = sectionSet.has("overview") || sectionSet.has("payments") || sectionSet.has("payout") || needsReferrals
  const needsPayout = sectionSet.has("payout") || sectionSet.has("overview")

  // Authenticated, read-only chat tools must not create new codes or mutate
  // legacy commission records as a side effect of a query. Existing callers
  // retain the historical behavior unless they explicitly request a pure read.
  if (needsPayments && options.backfillCommissions !== false) await backfillAffiliatePaymentCommissions(userId)
  const [referralCode, activeCodes, attributionRows, paymentRows, paymentReferralRows, paymentSummary, withdrawals, paidWithdrawals, payoutSettings, addressUser] = await Promise.all([
    needsCodes
      ? options.ensureCodes === false ? Promise.resolve(String(owner.affiliateReferralCode || "")) : ensureAffiliateReferralCode(userId)
      : Promise.resolve(String(owner.affiliateReferralCode || "")),
    needsCodes ? (async () => {
      if (options.ensureCodes !== false) await ensureAffiliateSupportCode(userId)
      return AffiliateSupportCode.find({ ownerUserId: userId, active: true }).sort({ createdAt: 1 }).select({ code: 1, label: 1, createdAt: 1 }).lean() as any
    })() : Promise.resolve([]),
    needsReferrals ? AffiliateAttribution.find({
      referredUserId: { $type: "string" },
      $or: [
        { referrerUserId: userId },
        { history: { $elemMatch: { $or: [{ fromReferrerUserId: userId }, { toReferrerUserId: userId }] } } },
      ],
    }).select({ referrerUserId: 1, referralCode: 1, referredUserId: 1, claimedAt: 1, clickedAt: 1, source: 1, status: 1, history: 1 }).lean() as any : Promise.resolve([]),
    needsPayments ? AffiliatePayment.find({ referrerUserId: userId, amountPaidCents: { $gt: 0 } }).sort({ paidAt: -1, _id: -1 }).limit(1000)
      .select({ referredUserId: 1, amountPaidCents: 1, commissionAmountCents: 1, currency: 1, paidAt: 1, referralCode: 1 }).lean() as any : Promise.resolve([]),
    needsReferrals ? AffiliatePayment.aggregate([
      { $match: { referrerUserId: userId, amountPaidCents: { $gt: 0 } } },
      { $group: {
        _id: "$referredUserId",
        paymentCount: { $sum: 1 },
        firstPaidAt: { $min: "$paidAt" },
        latestPaidAt: { $max: "$paidAt" },
        totalCommissionCents: { $sum: { $ifNull: ["$commissionAmountCents", { $floor: { $divide: [{ $add: [{ $multiply: ["$amountPaidCents", getAffiliateCommissionRateBps(owner)] }, 5_000] }, 10_000] } }] } },
      } },
    ]) : Promise.resolve([]),
    needsPayments ? AffiliatePayment.aggregate([
      { $match: { referrerUserId: userId, amountPaidCents: { $gt: 0 } } },
      { $group: { _id: "$currency", count: { $sum: 1 }, paidCents: { $sum: "$amountPaidCents" }, commissionCents: { $sum: { $ifNull: ["$commissionAmountCents", 0] } } } },
    ]) : Promise.resolve([]),
    needsPayout ? AffiliateWithdrawal.aggregate([
      { $match: { userId, currency: "usd", status: { $in: [...WITHDRAWAL_OPEN_STATUSES] } } },
      { $group: { _id: null, cents: { $sum: "$amountCents" } } },
    ]) : Promise.resolve([]),
    needsPayout ? AffiliateWithdrawal.aggregate([
      { $match: { userId, currency: "usd", status: "paid" } },
      { $group: { _id: null, cents: { $sum: "$amountCents" } } },
    ]) : Promise.resolve([]),
    needsPayout ? AffiliatePayoutSettings.findOne({ key: "primary" }).select({ withdrawalsEnabled: 1, minimumWithdrawalCents: 1 }).lean() as any : Promise.resolve(null),
    needsPayout ? User.findById(userId).select({ affiliateWithdrawalsEnabled: 1, stripeGlobalPayoutsOnboardingStatus: 1 }).lean() as any : Promise.resolve(null),
  ])

  const rateBps = getAffiliateCommissionRateBps(owner)
  const commissionFor = (payment: any) => payment.commissionAmountCents == null
    ? calculateAffiliateCommissionCents(Number(payment.amountPaidCents || 0), rateBps)
    : Number(payment.commissionAmountCents || 0)
  const snapshot: any = { referralCode, commissionRateBps: rateBps, supportCodes: activeCodes.map((code: any) => ({ code: code.code, label: code.label || "" })) }
  if (sectionSet.has("link")) snapshot.referralLink = affiliateLink(referralCode)
  if (needsReferrals) {
    // Aggregate all-time referral payment facts separately from the capped
    // recent-payment display query, so older invoices don't disappear from
    // referral status and lifetime counts after 1,000 records.
    const paymentByReferredId = new Map<string, any>(paymentReferralRows.map((row: any) => [String(row._id), {
      paymentCount: Number(row.paymentCount || 0),
      firstPaidAt: row.firstPaidAt,
      latestPayment: { paidAt: row.latestPaidAt },
      totalCommissionCents: Number(row.totalCommissionCents || 0),
    }]))
    const attributionById = new Map<string, any>()
    const ids = new Set<string>()
    for (const row of attributionRows) {
      const id = String(row.referredUserId || "")
      if (!id) continue
      ids.add(id)
      attributionById.set(id, row)
    }
    for (const id of paymentByReferredId.keys()) ids.add(id)
    const referredUsers = ids.size ? await User.find({ _id: { $in: [...ids] } }).select({ _id: 1, name: 1, firstName: 1, lastName: 1, "stripe.status": 1, "stripe.cancelAtPeriodEnd": 1 }).lean() as any[] : []
    const userById = new Map(referredUsers.map((referred: any) => [String(referred._id), referred]))
    const now = Date.now()
    const referrals = [...ids].map((id) => {
      const attribution = attributionById.get(id)
      const payment = paymentByReferredId.get(id)
      const referred = userById.get(id)
      const latestAssignment = (attribution?.history || [])
        .filter((event: any) => String(event.toReferrerUserId || "") === userId && event.toReferralCode)
        .sort((a: any, b: any) => new Date(a.at).getTime() - new Date(b.at).getTime()).at(-1)
      const assignedAt = latestAssignment?.at || (attribution?.status === "active" && String(attribution.referrerUserId) === userId ? attribution.claimedAt || attribution.clickedAt : null)
      const status = statusForReferral({ attribution, payment, referred, ownerUserId: userId, now })
      return {
        name: displayName(referred), status,
        joinedAt: assignedAt || attribution?.claimedAt || attribution?.clickedAt || payment?.latestPayment?.paidAt || null,
        lastPaymentAt: payment?.latestPayment?.paidAt || null,
        paymentCount: Number(payment?.paymentCount || 0),
        commissionCents: Number(payment?.totalCommissionCents || 0),
        code: attribution?.status === "active" && String(attribution.referrerUserId) === userId ? String(attribution.referralCode || "") : String(latestAssignment?.toReferralCode || ""),
      }
    }).sort((a, b) => new Date(b.joinedAt || 0).getTime() - new Date(a.joinedAt || 0).getTime())
    snapshot.referralCounts = {
      total: referrals.length,
      active: referrals.filter((item) => item.status === "Active").length,
      pending: referrals.filter((item) => item.status === "Pending").length,
      cancelled: referrals.filter((item) => item.status === "Cancelled").length,
      paidLifetime: paymentByReferredId.size,
      activePaidAffiliates: [...paymentByReferredId.values()].filter((payment) => now - new Date(payment.latestPayment.paidAt).getTime() <= 30 * 24 * 60 * 60 * 1000).length,
    }
    const recentLimit = 6
    const requestedStatuses = new Set(sections.flatMap((section) => section === "referrals_active" ? ["Active"] : section === "referrals_pending" ? ["Pending"] : section === "referrals_cancelled" ? ["Cancelled"] : []))
    const selectedReferralRows = requestedStatuses.size ? referrals.filter((item) => requestedStatuses.has(item.status)) : referrals
    snapshot.referrals = selectedReferralRows.slice(0, recentLimit)
  }
  if (needsPayments) {
    snapshot.paymentTotals = paymentSummary.map((row: any) => ({
      currency: String(row._id || "usd").toUpperCase(), count: Number(row.count || 0),
      paidCents: Number(row.paidCents || 0), commissionCents: Number(row.commissionCents || 0),
    }))
    snapshot.recentPayments = paymentRows.slice(0, 5).map((payment: any) => ({
      paidAt: payment.paidAt, amountCents: Number(payment.amountPaidCents || 0), currency: String(payment.currency || "usd").toUpperCase(),
      commissionCents: commissionFor(payment),
    }))
  }
  if (needsPayout) {
    const earnedCents = Number(paymentSummary.find((row: any) => String(row._id || "usd").toLowerCase() === "usd")?.commissionCents || 0)
    const reservedCents = Number(withdrawals[0]?.cents || 0)
    const paidOutCents = Number(paidWithdrawals[0]?.cents || 0)
    snapshot.payout = {
      minimumWithdrawalCents: Number(payoutSettings?.minimumWithdrawalCents || AFFILIATE_MINIMUM_PAYOUT_CENTS),
      earnedCents, reservedCents, paidOutCents, availableCents: Math.max(0, earnedCents - reservedCents - paidOutCents),
      withdrawalsEnabled: payoutSettings?.withdrawalsEnabled === true && addressUser?.affiliateWithdrawalsEnabled === true,
      onboardingStatus: String(addressUser?.stripeGlobalPayoutsOnboardingStatus || "not_started"),
    }
  }
  return snapshot
}

function money(cents: number, currency: string, locale: string) {
  try { return new Intl.NumberFormat(locale, { style: "currency", currency }).format(cents / 100) }
  catch { return `${(cents / 100).toFixed(2)} ${currency}` }
}

function date(value: unknown, locale: string) {
  const parsed = value ? new Date(value as any) : null
  return parsed && Number.isFinite(parsed.getTime()) ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(parsed) : "—"
}

export function formatCreatorAffiliateAnswer(snapshot: any, sections: AffiliateManagerSection[], language: "pt" | "en") {
  const pt = language === "pt"
  const locale = pt ? "pt-BR" : "en-US"
  const statusLabel = (status: string) => pt ? ({ Active: "Ativo", Pending: "Pendente", Cancelled: "Cancelado" } as any)[status] || status : status
  const output: string[] = []
  const counts = snapshot.referralCounts
  if (sections.includes("overview") && counts) {
    const commissionRate = `${(Number(snapshot.commissionRateBps || 0) / 100).toLocaleString(locale, { maximumFractionDigits: 2 })}%`
    output.push(pt
      ? `Seu painel tem ${counts.activePaidAffiliates} afiliados ativos no ciclo de 30 dias, ${counts.paidLifetime} que já fizeram pagamento e ${counts.pending} pendentes. Total de referências registradas: ${counts.total}. Comissão atual: ${commissionRate} sobre pagamentos elegíveis.`
      : `Your dashboard has ${counts.activePaidAffiliates} active affiliates in the 30-day cycle, ${counts.paidLifetime} who have paid, and ${counts.pending} pending. Total recorded referrals: ${counts.total}. Current commission: ${commissionRate} on qualifying payments.`)
  }
  if (sections.includes("codes")) {
    const codes = (snapshot.supportCodes || []).map((item: any) => item.label ? `${item.code} (${item.label})` : item.code)
    const rate = `${(Number(snapshot.commissionRateBps || 0) / 100).toLocaleString(locale, { maximumFractionDigits: 2 })}%`
    output.push(pt ? `Código de indicação: ${snapshot.referralCode || "não gerado"}. Códigos de suporte ativos: ${codes.join(", ") || "nenhum"}. Comissão atual: ${rate} sobre pagamentos elegíveis.` : `Referral code: ${snapshot.referralCode || "not generated"}. Active support codes: ${codes.join(", ") || "none"}. Current commission: ${rate} on qualifying payments.`)
  }
  if (sections.includes("link")) output.push(pt ? `Seu link de afiliado: ${snapshot.referralLink || "indisponível"}` : `Your affiliate link: ${snapshot.referralLink || "unavailable"}`)
  if (sections.some((section) => section.startsWith("referrals_"))) {
    const rows = snapshot.referrals || []
    output.push(rows.length
      ? `${pt ? "Referências recentes" : "Recent referrals"}:\n${rows.map((item: any) => `• ${item.name} — ${statusLabel(item.status)}; ${pt ? "entrada" : "joined"}: ${date(item.joinedAt, locale)}${item.lastPaymentAt ? `; ${pt ? "último pagamento" : "last payment"}: ${date(item.lastPaymentAt, locale)}` : ""}`).join("\n")}`
      : pt ? "Ainda não há referências nessa lista." : "There are no referrals in this list yet.")
  }
  if (sections.includes("payments")) {
    const totals = (snapshot.paymentTotals || []).map((item: any) => `${item.count} ${pt ? "pagamentos confirmados" : "confirmed payments"}, ${money(item.paidCents, item.currency, locale)} ${pt ? "pagos" : "paid"} e ${money(item.commissionCents, item.currency, locale)} ${pt ? "em comissão" : "in commission"}`).join("; ")
    output.push(totals || (pt ? "Ainda não há pagamentos confirmados atribuídos a você." : "There are no confirmed payments attributed to you yet."))
    const recent = (snapshot.recentPayments || []).slice(0, 4)
    if (recent.length) output.push(`${pt ? "Pagamentos recentes" : "Recent payments"}:\n${recent.map((item: any) => `• ${date(item.paidAt, locale)} — ${money(item.amountCents, item.currency, locale)}; ${money(item.commissionCents, item.currency, locale)} ${pt ? "de comissão" : "commission"}`).join("\n")}`)
  }
  if (sections.includes("payout")) {
    const payout = snapshot.payout
    output.push(payout
      ? pt
        ? `Saques: mínimo ${money(payout.minimumWithdrawalCents, "USD", locale)}; disponível ${money(payout.availableCents, "USD", locale)}; acumulado ${money(payout.earnedCents, "USD", locale)}. ${payout.withdrawalsEnabled ? "Saques habilitados" : "Saques não estão habilitados no momento"}; status de configuração de pagamento: ${payout.onboardingStatus}.`
        : `Withdrawals: minimum ${money(payout.minimumWithdrawalCents, "USD", locale)}; available ${money(payout.availableCents, "USD", locale)}; earned ${money(payout.earnedCents, "USD", locale)}. ${payout.withdrawalsEnabled ? "Withdrawals are enabled" : "Withdrawals are not enabled right now"}; payout setup status: ${payout.onboardingStatus}.`
      : pt ? "Não consegui carregar as informações de saque." : "I couldn’t load withdrawal details.")
  }
  return output.join("\n\n")
}
