import { createHmac } from "node:crypto"
import { Request, Response } from "express"
import { Brand } from "../models/brand.js"
import { HunterDiscoverCatalog, HunterDomainCache, HunterRefreshLock, HunterReview, HunterSuppression, HunterUsage } from "../models/hunterReview.js"
import { HunterAudit } from "../models/hunterAudit.js"
import { HUNTER_CATALOG_CATEGORIES } from "../lib/hunterCatalog.js"

const DAY = 86_400_000
const retentionDays = 90
const hunterEmailFilterVersion = 2
const hunterUsLocationFilter = { include: [{ country: "US" }] }
const monthKey = () => new Date().toISOString().slice(0, 7)
const emailHash = (email: string) => createHmac("sha256", process.env.HUNTER_SUPPRESSION_SECRET || process.env.BETTER_AUTH_SECRET || process.env.MONGO_URI || "").update(email.trim().toLowerCase()).digest("hex")
const cleanDomain = (value: unknown) => String(value || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/:?#]/)[0]

function hunterKey() { return String(process.env.HUNTER_API_KEY || "").trim() }

function hunterFailureReason(error: any) {
  const message = String(error?.message || "Hunter refresh failed").replace(/\s+/g, " ").trim()
  const status = Number(error?.status || 0)
  const lower = message.toLowerCase()
  const kind = status === 402 || /credit|quota|balance|monthly limit/.test(lower)
    ? "Hunter credits unavailable"
    : status === 429
      ? "Hunter rate limit reached"
      : "Hunter search failed"
  return `${kind}: ${message}`.slice(0, 240)
}

async function hunterRequest(path: string, query: Record<string, string | number | undefined> = {}, bodyPayload?: Record<string, unknown>) {
  const key = hunterKey()
  if (!key) throw Object.assign(new Error("hunter_not_configured"), { status: 503 })
  const url = new URL(`https://api.hunter.io/v2/${path}`)
  if (!bodyPayload) for (const [name, value] of Object.entries(query)) if (value !== undefined && value !== "") url.searchParams.set(name, String(value))
  const response = await fetch(url, { method: bodyPayload ? "POST" : "GET", headers: { "X-API-KEY": key, Accept: "application/json", ...(bodyPayload ? { "Content-Type": "application/json" } : {}) }, ...(bodyPayload ? { body: JSON.stringify(bodyPayload) } : {}), signal: AbortSignal.timeout(20_000) })
  const body: any = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(body?.errors?.[0]?.details || body?.errors?.[0]?.id || `hunter_http_${response.status}`), { status: response.status })
  return { body, credits: Number(response.headers.get("x-credits-used") || 0), unit: response.headers.get("x-credits-unit") || null }
}

async function accountRequest(discoverDelta = 0, creditDelta = 0, request = false) {
  const month = monthKey()
  return HunterUsage.findOneAndUpdate({ month }, { $inc: { discoverSearches: discoverDelta, emailCreditsUsed: creditDelta, requests: request ? 1 : 0 }, $set: { lastRequestAt: new Date() } }, { upsert: true, new: true }).lean()
}

async function writeHunterAudit(event: Record<string, unknown>) {
  try { await HunterAudit.create(event) }
  catch (error: any) { console.warn("[hunter] audit write failed:", error?.message || error) }
}

export async function hunterStatus(_req: Request, res: Response) {
  const usage: any = await HunterUsage.findOne({ month: monthKey() }).lean()
  let provider: any = null
  let providerError: string | null = null
  if (hunterKey()) {
    try {
      const result = await hunterRequest("account")
      const data = result.body?.data || {}
      provider = { planName: data.plan_name || null, resetDate: data.reset_date || null, requests: data.requests || null }
    } catch (error: any) { providerError = error.message || "hunter_usage_unavailable" }
  }
  return res.json({ configured: Boolean(hunterKey()), month: monthKey(), discoverSearches: usage?.discoverSearches || 0, emailCreditsUsed: usage?.emailCreditsUsed || 0, requests: usage?.requests || 0, provider, providerError, pendingCount: await HunterReview.countDocuments({ state: "pending" }), dueCount: await Brand.countDocuments({ emailList: { $elemMatch: { source: "hunter", hunterExpiresAt: { $lte: new Date(Date.now() + 14 * DAY) } } } }) })
}

export async function hunterDomainCacheStatus(req: Request, res: Response) {
  const domain = cleanDomain(req.query.domain)
  if (!domain || !domain.includes(".")) return res.status(400).json({ error: "valid_domain_required" })
  const cached: any = await HunterDomainCache.findOne({ domain, filterVersion: hunterEmailFilterVersion, expiresAt: { $gt: new Date() } }).select("fetchedAt expiresAt contacts").lean()
  return res.json({ cached: Boolean(cached), fetchedAt: cached?.fetchedAt || null, expiresAt: cached?.expiresAt || null, contacts: Array.isArray(cached?.contacts) ? cached.contacts.length : 0 })
}

export async function discoverHunterBrands(req: Request, res: Response) {
  const query = String(req.body?.query || "").trim()
  if (query.length < 2 || query.length > 300) return res.status(400).json({ error: "query_must_be_2_to_300_characters" })
  try {
    const { body } = await hunterRequest("discover", {}, { query, limit: 100 })
    const rows = Array.isArray(body?.data) ? body.data : []
    await accountRequest(1, 0, true)
    await writeHunterAudit({ action: "discover", trigger: "manual", query, resultCount: rows.length, outcome: "success", details: rows.slice(0, 100).map((row: any) => ({ name: String(row.name || row.organization || ""), domain: cleanDomain(row.domain) })), actorUserId: String((req as any).user?._id || "") })
    return res.json({ data: rows.map((row: any) => ({ name: row.name || row.organization || "", domain: cleanDomain(row.domain), description: row.description || "", industry: row.industry || "", country: row.country || "", linkedin: row.linkedin || "", website: row.website || (row.domain ? `https://${cleanDomain(row.domain)}` : "") })).filter((row: any) => row.name && row.domain) })
  } catch (error: any) {
    await writeHunterAudit({ action: "discover", trigger: "manual", query, outcome: "failed", failureCount: 1, actorUserId: String((req as any).user?._id || ""), details: [{ error: String(error?.message || "hunter_discover_failed").slice(0, 200) }] })
    return res.status(error.status || 502).json({ error: error.message || "hunter_discover_failed" })
  }
}

function normalizeDiscoveredCompanies(rows: any[]) {
  return rows.map((row: any) => ({ name: row.name || row.organization || "", domain: cleanDomain(row.domain), description: row.description || "", industry: row.industry || "", country: row.country || "", linkedin: row.linkedin || "", website: row.website || (row.domain ? `https://${cleanDomain(row.domain)}` : "") })).filter((row: any) => row.name && row.domain)
}

/** Daily Discover search cache. It stores company directory results only; it
 * never performs Domain Search or stores email addresses. */
export async function refreshHunterDiscoverCatalog(now = new Date()) {
  const summary = { refreshed: 0, failed: 0 }
  if (!hunterKey()) return summary
  for (const category of HUNTER_CATALOG_CATEGORIES) {
    const cached: any = await HunterDiscoverCatalog.findOne({ category: category.id }).lean()
    if (cached?.refreshedAt && now.getTime() - new Date(cached.refreshedAt).getTime() < DAY) continue
    try {
      const categoryQuery = `Daily catalog category: ${category.id}`
      // Structured filters avoid spending Hunter's monthly AI prompt allowance.
      const { body } = await hunterRequest("discover", {}, { ...JSON.parse(JSON.stringify(category.filters)), limit: 100 })
      const companies = normalizeDiscoveredCompanies(Array.isArray(body?.data) ? body.data : [])
      await HunterDiscoverCatalog.findOneAndUpdate({ category: category.id }, { $set: { category: category.id, query: categoryQuery, companies, refreshedAt: now, lastError: "" } }, { upsert: true, new: true, setDefaultsOnInsert: true })
      await accountRequest(1, 0, true)
      await writeHunterAudit({ action: "discover", trigger: "automatic", query: categoryQuery, resultCount: companies.length, outcome: "success", details: companies.slice(0, 100).map((row: any) => ({ name: row.name, domain: row.domain })), actorUserId: "system" })
      summary.refreshed += 1
    } catch (error: any) {
      const categoryQuery = `Daily catalog category: ${category.id}`
      await HunterDiscoverCatalog.updateOne({ category: category.id }, { $set: { lastError: String(error?.message || "hunter_discover_failed").slice(0, 200) } }).catch(() => undefined)
      await writeHunterAudit({ action: "discover", trigger: "automatic", query: categoryQuery, outcome: "failed", failureCount: 1, actorUserId: "system", details: [{ error: String(error?.message || "hunter_discover_failed").slice(0, 200) }] })
      summary.failed += 1
    }
  }
  return summary
}

export async function getHunterDiscoverCatalog(req: Request, res: Response) {
  const requested = String(req.query.category || "all")
  if (requested !== "all" && !HUNTER_CATALOG_CATEGORIES.some((row) => row.id === requested)) return res.status(400).json({ error: "invalid_catalog_category" })
  const filter = requested === "all" ? {} : { category: requested }
  const cached: any[] = await HunterDiscoverCatalog.find(filter).lean()
  const byCategory = new Map(cached.map((row) => [row.category, row]))
  const selectedCategories = requested === "all" ? HUNTER_CATALOG_CATEGORIES : HUNTER_CATALOG_CATEGORIES.filter((row) => row.id === requested)
  const seen = new Set<string>()
  const data: any[] = []
  // Interleave categories so the first suggestions are varied, not six brands
  // from a single category. Rotate the starting category once per UTC day.
  const start = Math.floor(Date.now() / DAY) % Math.max(1, selectedCategories.length)
  for (let index = 0; index < 100; index++) {
    for (let offset = 0; offset < selectedCategories.length; offset++) {
      const category = selectedCategories[(start + offset) % selectedCategories.length]
      const row: any = byCategory.get(category.id)
      const company = row?.companies?.[index]
      const domain = cleanDomain(company?.domain)
      if (company && domain && !seen.has(domain)) { seen.add(domain); data.push({ ...company, category: category.id, categoryLabel: category.label }) }
    }
  }
  return res.json({ categories: HUNTER_CATALOG_CATEGORIES.map(({ id, label }) => ({ id, label })), data, updatedAt: cached.length ? new Date(Math.min(...cached.map((row) => new Date(row.refreshedAt).getTime()))).toISOString() : null, available: cached.length > 0, refreshing: cached.length < selectedCategories.length, failedCategories: cached.filter((row) => row.lastError).map((row) => ({ category: row.category, error: row.lastError })) })
}

type ParsedHunterContact = { email: string; firstname: string; position: string; department: string; verificationStatus: string; confidence: number | null }

function relevantContact(email: string, department: string, position: string, type: string) {
  const text = `${email} ${department} ${position}`.toLowerCase()
  if (/\b(it|support|help.?desk|customer.?service|billing|security|engineering|developer|tech(nical)?)\b/.test(text)) return false
  if (type === "generic") return /(^|[._+-])(pr|press|media|marketing|partnerships?|influencer|creator|collabs?)([._+-]|@)/i.test(email)
  return /marketing|communication|communications|public relations|\bpr\b|influencer|creator|partnership|brand|social media|media relations/i.test(`${department} ${position}`) || /\b(pr|press|media|marketing|partnerships?|influencer|creator|collabs?)\b/i.test(email.split("@")[0])
}

function parseContacts(data: any): ParsedHunterContact[] {
  const seen = new Set<string>()
  return (Array.isArray(data?.emails) ? data.emails : []).flatMap((row: any) => {
    const email = String(row.value || row.email || "").trim().toLowerCase()
    const department = String(row.department || "").trim()
    const position = String(row.position || "").trim()
    const type = String(row.type || "personal").toLowerCase()
    const verificationStatus = String(row.verification?.status || row.verification_status || "").toLowerCase()
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !["valid", "accept_all"].includes(verificationStatus) || !relevantContact(email, department, position, type) || seen.has(email)) return []
    seen.add(email)
    return [{ email, firstname: String(row.first_name || row.firstname || "").trim(), position, department, verificationStatus, confidence: Number.isFinite(Number(row.confidence)) ? Number(row.confidence) : null }]
  })
}

export async function huntDomain(req: Request, res: Response) {
  const domain = cleanDomain(req.body?.domain)
  const brandName = String(req.body?.brandName || domain).trim().slice(0, 160)
  const brandId = req.body?.brandId ? String(req.body.brandId) : ""
  let existing: any = null
  if (!domain || !domain.includes(".")) return res.status(400).json({ error: "valid_domain_required" })
  try {
    // Explicit UI confirmation is required before this endpoint; do not start
    // a paid Hunter request when the client has not acknowledged the charge.
    if (req.body?.confirmCredits !== true) return res.status(400).json({ error: "credit_confirmation_required" })
    existing = brandId
      ? await Brand.findById(brandId).lean()
      : await Brand.findOne({ $or: [{ hunterDomain: domain }, { nameLower: brandName.toLowerCase() }, { "emailList.email": { $regex: `@${domain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } }] }).lean()
    if (brandId && !existing) return res.status(404).json({ error: "brand_not_found" })
    const now = new Date()
    const expiresAt = new Date(now.getTime() + retentionDays * DAY)
    const cached: any = await HunterDomainCache.findOne({ domain, filterVersion: hunterEmailFilterVersion, expiresAt: { $gt: now } }).lean()
    let contacts: ReturnType<typeof parseContacts>
    let resultLimit = 0
    let actualUsed = 0
    let unit: string | null = null
    if (cached) {
      contacts = Array.isArray(cached.contacts) ? cached.contacts : []
      resultLimit = contacts.length
    } else {
      const account = await hunterRequest("account")
      const planName = String(account.body?.data?.plan_name || "").toLowerCase()
      resultLimit = planName === "free" ? 10 : 100
      const { body, credits, unit: responseUnit } = await hunterRequest("domain-search", {}, { domain, department: "marketing,communication", verification_status: "valid,accept_all", limit: resultLimit, location: hunterUsLocationFilter })
      actualUsed = Number.isFinite(credits) ? credits : 0
      unit = responseUnit
      contacts = parseContacts(body?.data)
      await HunterDomainCache.findOneAndUpdate(
        { domain },
        { $set: { contacts, fetchedAt: now, expiresAt, filterVersion: hunterEmailFilterVersion } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      )
      await accountRequest(0, actualUsed, true)
    }
    if (existing) {
      const foundByEmail = new Map(contacts.map((row) => [row.email, row]))
      // Legacy Hunter contacts had no country filter. Reconcile them against
      // this US-only search so a manual refresh removes addresses outside US.
      existing.emailList = (existing.emailList || []).flatMap((row: any) => {
        if (row.source !== "hunter") return [row]
        const found: any = foundByEmail.get(String(row.email || "").toLowerCase())
        if (!found) return []
        return [{ ...row, firstname: found.firstname || row.firstname || "", hunterFetchedAt: now, hunterExpiresAt: expiresAt, hunterPosition: found.position, hunterDepartment: found.department, hunterVerificationStatus: found.verificationStatus, hunterConfidence: found.confidence }]
      })
    }
    const current = new Set((existing?.emailList || []).map((row: any) => String(row.email || "").toLowerCase()))
    const hashes = contacts.map((row: any) => emailHash(row.email))
    const suppressed = new Set((await HunterSuppression.find({ emailHash: { $in: hashes }, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] }).select("emailHash").lean()).map((row: any) => row.emailHash))
    const fresh = contacts.filter((row: any) => !current.has(row.email) && !suppressed.has(emailHash(row.email)))
    if (existing) {
      await HunterReview.deleteMany({ domain, state: "pending", email: { $nin: contacts.map((row) => row.email) } })
      for (const row of fresh) await HunterReview.updateOne({ domain, email: row.email, state: "pending" }, { $setOnInsert: { brandId: existing._id, brandName: existing.name, domain, ...row, source: "hunter", state: "pending", fetchedAt: now, expiresAt } }, { upsert: true })
      await Brand.updateOne({ _id: existing._id }, { $set: { emailList: existing.emailList, hunterDomain: domain, hunterLastSearchedAt: now, hunterRefreshError: null, hunterRefreshFailedAt: null, hunterRefreshAutoFailedAt: null } })
    }
    await writeHunterAudit({ action: "domain_search", trigger: "manual", domain, brandId: existing?._id || null, brandName: existing?.name || brandName, resultCount: contacts.length, newContacts: fresh.length, successCount: contacts.length - suppressed.size, outcome: "success", creditsUsed: actualUsed, creditUnit: unit || "", cached: Boolean(cached), actorUserId: String((req as any).user?._id || "") })
    return res.json({ brandId: existing?._id || null, brandName: existing?.name || brandName, domain, contacts: fresh, totalFound: contacts.length, resultLimit, excludedExisting: contacts.length - fresh.length, pendingCreated: existing ? fresh.length : 0, creditsUsed: actualUsed, creditUnit: unit, cached: Boolean(cached), expiresAt: cached?.expiresAt || expiresAt, approvalRequired: Boolean(existing) })
  } catch (error: any) {
    if (existing?._id) {
      await Brand.updateOne({ _id: existing._id }, { $set: { hunterRefreshError: hunterFailureReason(error), hunterRefreshFailedAt: new Date() } }).catch(() => undefined)
    }
    await writeHunterAudit({ action: "domain_search", trigger: "manual", domain, brandId: brandId || null, brandName, outcome: "failed", failureCount: 1, actorUserId: String((req as any).user?._id || ""), details: [{ error: String(error?.message || "hunter_search_failed").slice(0, 200) }] })
    return res.status(error.status || 502).json({ error: error.message || "hunter_search_failed" })
  }
}

export async function listHunterReviews(req: Request, res: Response) {
  await HunterReview.deleteMany({ state: "pending", expiresAt: { $lte: new Date() } })
  const requestedState = String(req.query.state || "pending")
  if (!["pending", "rejected", "all"].includes(requestedState)) return res.status(400).json({ error: "invalid_hunter_review_state" })
  const filter: Record<string, unknown> = { expiresAt: { $gt: new Date() } }
  if (requestedState !== "all") filter.state = requestedState
  else filter.state = { $in: ["pending", "rejected"] }
  if (req.query.brandId) {
    const brandId = String(req.query.brandId)
    if (!/^[a-f\d]{24}$/i.test(brandId)) return res.status(400).json({ error: "invalid_brand_id" })
    filter.brandId = brandId
  }
  const rows = await HunterReview.find(filter).sort({ fetchedAt: -1 }).limit(500).lean()
  return res.json({ data: rows })
}

export async function listHunterAudit(req: Request, res: Response) {
  const page = Math.max(1, Math.min(100_000, Number.parseInt(String(req.query.page || "1"), 10) || 1))
  const limit = Math.max(5, Math.min(100, Number.parseInt(String(req.query.limit || "5"), 10) || 5))
  const action = String(req.query.action || "all")
  const trigger = String(req.query.trigger || "all")
  const window = String(req.query.window || "30d")
  const allowed = new Set(["discover", "domain_search", "domain_refresh", "contact_approved", "contact_rejected", "brand_created"])
  if (action !== "all" && !allowed.has(action)) return res.status(400).json({ error: "invalid_hunter_audit_action" })
  if (!["all", "manual", "automatic", "system"].includes(trigger)) return res.status(400).json({ error: "invalid_hunter_audit_trigger" })
  if (!["lifetime", "24h", "7d", "30d", "90d"].includes(window)) return res.status(400).json({ error: "invalid_hunter_audit_window" })
  const filter: Record<string, unknown> = {}
  if (action !== "all") filter.action = action
  if (trigger !== "all") filter.trigger = trigger
  if (window !== "lifetime") {
    const windowMs: Record<string, number> = { "24h": DAY, "7d": 7 * DAY, "30d": 30 * DAY, "90d": 90 * DAY }
    filter.createdAt = { $gte: new Date(Date.now() - windowMs[window]) }
  }
  const [total, events, totals] = await Promise.all([
    HunterAudit.countDocuments(filter),
    HunterAudit.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    HunterAudit.aggregate([{ $match: filter }, { $group: { _id: null, newContacts: { $sum: "$newContacts" }, updatedContacts: { $sum: "$updatedContacts" }, removedContacts: { $sum: "$removedContacts" }, successCount: { $sum: "$successCount" }, lossCount: { $sum: "$lossCount" }, failureCount: { $sum: "$failureCount" }, creditsUsed: { $sum: "$creditsUsed" } } }]),
  ])
  return res.json({ page, limit, total, events, summary: { newContacts: totals[0]?.newContacts || 0, updatedContacts: totals[0]?.updatedContacts || 0, removedContacts: totals[0]?.removedContacts || 0, successCount: totals[0]?.successCount || 0, lossCount: totals[0]?.lossCount || 0, failureCount: totals[0]?.failureCount || 0, creditsUsed: totals[0]?.creditsUsed || 0 } })
}

export async function decideHunterReview(req: Request, res: Response) {
  const { action } = req.body || {}
  if (action !== "approve" && action !== "reject" && action !== "restore") return res.status(400).json({ error: "invalid_action" })
  const allowedStates = action === "restore" ? ["rejected"] : ["pending"]
  const review: any = await HunterReview.findOne({ _id: req.params.id, state: { $in: allowedStates }, expiresAt: { $gt: new Date() } })
  if (!review) return res.status(404).json({ error: "review_not_found_or_expired" })
  if (action === "approve" || action === "restore") {
    const suppression = await HunterSuppression.exists({ emailHash: emailHash(review.email), reason: "bounced" })
    if (suppression) { review.state = "rejected"; await review.save(); return res.status(409).json({ error: "email_suppressed_after_bounce" }) }
    const brand: any = await Brand.findById(review.brandId)
    if (!brand) return res.status(404).json({ error: "brand_not_found" })
    const duplicate = (brand.emailList || []).some((row: any) => String(row.email).toLowerCase() === review.email)
    if (!duplicate) brand.emailList.push({ email: review.email, firstname: review.firstname, source: "hunter", hunterFetchedAt: review.fetchedAt, hunterExpiresAt: review.expiresAt, hunterPosition: review.position, hunterDepartment: review.department, hunterVerificationStatus: review.verificationStatus, hunterConfidence: review.confidence })
    brand.hunterDomain = review.domain
    brand.hunterLastSearchedAt = review.fetchedAt
    await brand.save()
    review.state = duplicate ? "duplicate" : "approved"
    await HunterSuppression.deleteOne({ emailHash: emailHash(review.email), reason: "admin_rejected" })
  } else {
    review.state = "rejected"
    const hash = emailHash(review.email)
    const existingSuppression: any = await HunterSuppression.findOne({ emailHash: hash })
    if (!existingSuppression) await HunterSuppression.create({ emailHash: hash, reason: "admin_rejected", expiresAt: review.expiresAt })
    else if (existingSuppression.reason !== "bounced") {
      existingSuppression.reason = "admin_rejected"
      existingSuppression.expiresAt = review.expiresAt
      await existingSuppression.save()
    }
  }
  await review.save()
  const auditAction = action === "reject" ? "contact_rejected" : "contact_approved"
  await writeHunterAudit({ action: auditAction, trigger: "manual", domain: review.domain, brandId: review.brandId, brandName: review.brandName, resultCount: 1, actorUserId: String((req as any).user?._id || "") })
  return res.json({ ok: true, state: review.state })
}

/** Refresh expired Hunter-sourced contacts once per domain. New addresses stay
 * in the review queue; existing addresses are refreshed in place, and stale
 * Hunter addresses are removed. Manual addresses are never changed here. */
export async function refreshDueHunterBrands(limit = 500) {
  const now = new Date()
  const cutoff = new Date(now.getTime() - retentionDays * DAY)
  const dueBrands: any[] = await Brand.find({ $and: [
    { $or: [
      { hunterDomain: { $type: "string", $ne: "" }, $or: [{ hunterLastSearchedAt: { $lte: cutoff } }, { hunterLastSearchedAt: null }] },
      { emailList: { $elemMatch: { source: "hunter", hunterExpiresAt: { $lte: now } } } },
    ] },
    // Keep a failed automatic search paused after recording its error. The
    // admin can retry immediately; an unattended retry occurs only at the
    // next 90-day boundary instead of consuming credits every minute.
    { $or: [{ hunterRefreshAutoFailedAt: null }, { hunterRefreshAutoFailedAt: { $exists: false } }, { hunterRefreshAutoFailedAt: { $lte: cutoff } }] },
  ] }).sort({ hunterLastSearchedAt: 1, _id: 1 }).limit(Math.max(1, limit))

  const summary = { due: dueBrands.length, refreshed: 0, failed: 0, creditsUsed: 0, pendingCreated: 0, removedContacts: 0 }
  if (!dueBrands.length) return summary
  if (!hunterKey()) {
    console.warn(`[hunter] ${dueBrands.length} due brand(s) skipped: HUNTER_API_KEY is not configured`)
    await writeHunterAudit({ action: "domain_refresh", trigger: "automatic", brandName: "Scheduled refresh batch", failureCount: dueBrands.length, outcome: "failed", actorUserId: "system", details: [{ error: "hunter_not_configured" }] })
    await Brand.updateMany({ _id: { $in: dueBrands.map(brand => brand._id) } }, { $set: { hunterRefreshError: "Hunter search failed: API key is not configured", hunterRefreshFailedAt: now, hunterRefreshAutoFailedAt: now } })
    return { ...summary, failed: dueBrands.length }
  }

  let account: any = null
  try { account = await hunterRequest("account") }
  catch (error: any) {
    console.error("[hunter] automatic refresh could not read account plan:", error?.message || error)
    await writeHunterAudit({ action: "domain_refresh", trigger: "automatic", brandName: "Scheduled refresh batch", failureCount: dueBrands.length, outcome: "failed", actorUserId: "system", details: [{ error: String(error?.message || "hunter_usage_unavailable").slice(0, 200) }] })
    await Brand.updateMany({ _id: { $in: dueBrands.map(brand => brand._id) } }, { $set: { hunterRefreshError: hunterFailureReason(error), hunterRefreshFailedAt: now, hunterRefreshAutoFailedAt: now } })
    return { ...summary, failed: dueBrands.length }
  }
  const planName = String(account.body?.data?.plan_name || "").toLowerCase()
  const resultLimit = planName === "free" ? 10 : 100
  for (const brand of dueBrands) {
    const domain = cleanDomain(brand.hunterDomain || (brand.emailList || []).find((row: any) => row.source === "hunter")?.email?.split("@").pop())
    if (!domain || !domain.includes(".")) {
      summary.failed += 1
      await Brand.updateOne({ _id: brand._id }, { $set: { hunterRefreshError: "Hunter search failed: a valid brand domain is missing", hunterRefreshFailedAt: now, hunterRefreshAutoFailedAt: now } })
      continue
    }
    try {
      let cached: any = await HunterDomainCache.findOne({ domain, filterVersion: hunterEmailFilterVersion, expiresAt: { $gt: now } }).lean()
      let didSearch = false
      let domainCredits = 0
      let domainCreditUnit = ""
      if (!cached) {
        const result = await hunterRequest("domain-search", {}, { domain, department: "marketing,communication", verification_status: "valid,accept_all", limit: resultLimit, location: hunterUsLocationFilter })
        const contacts = parseContacts(result.body?.data)
        const expiresAt = new Date(now.getTime() + retentionDays * DAY)
        cached = { domain, contacts, fetchedAt: now, expiresAt }
        await HunterDomainCache.findOneAndUpdate({ domain }, { $set: { contacts, fetchedAt: now, expiresAt, filterVersion: hunterEmailFilterVersion } }, { upsert: true, new: true, setDefaultsOnInsert: true })
        const credits = Number.isFinite(result.credits) ? result.credits : 0
        didSearch = true
        domainCredits = credits
        domainCreditUnit = result.unit || "credits"
        summary.creditsUsed += credits
        await accountRequest(0, credits, true)
      }

      const contacts = (Array.isArray(cached.contacts) ? cached.contacts : []) as ReturnType<typeof parseContacts>
      const contactHashes = contacts.map((row: ReturnType<typeof parseContacts>[number]) => emailHash(row.email))
      const suppressed = new Set((await HunterSuppression.find({ emailHash: { $in: contactHashes }, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] }).select("emailHash").lean()).map((row: any) => String(row.emailHash)))
      const acceptedContacts = contacts.filter((row: ReturnType<typeof parseContacts>[number]) => !suppressed.has(emailHash(row.email)))
      await HunterReview.deleteMany({ domain, state: "pending", email: { $nin: acceptedContacts.map((row) => row.email) } })
      const originalEmails: any[] = Array.isArray(brand.emailList) ? brand.emailList : []
      const originalByEmail = new Map(originalEmails.map((row: any) => [String(row.email || "").trim().toLowerCase(), row]))
      const refreshedAt = new Date(cached.fetchedAt || now)
      const expiresAt = new Date(cached.expiresAt || (refreshedAt.getTime() + retentionDays * DAY))
      const nextHunterEmails: any[] = []

      const newCandidateContacts: ReturnType<typeof parseContacts> = []
      for (const contact of acceptedContacts) {
        const previous: any = originalByEmail.get(contact.email)
        if (previous && previous.source !== "hunter") continue
        if (previous) {
          previous.firstname = contact.firstname || previous.firstname || ""
          previous.hunterFetchedAt = refreshedAt
          previous.hunterExpiresAt = expiresAt
          previous.hunterPosition = contact.position
          previous.hunterDepartment = contact.department
          previous.hunterVerificationStatus = contact.verificationStatus
          previous.hunterConfidence = contact.confidence
          nextHunterEmails.push(previous)
          continue
        }
        newCandidateContacts.push(contact)
      }
      if (newCandidateContacts.length) {
        const pendingEmails = new Set((await HunterReview.distinct("email", { domain, email: { $in: newCandidateContacts.map((row: ReturnType<typeof parseContacts>[number]) => row.email) }, state: "pending" })).map((email: unknown) => String(email).toLowerCase()))
        const pendingOps = newCandidateContacts.map((contact: ReturnType<typeof parseContacts>[number]) => ({
          updateOne: {
            filter: { domain, email: contact.email, state: "pending" },
            update: { $setOnInsert: { brandId: brand._id, brandName: brand.name, domain, ...contact, source: "hunter", state: "pending", fetchedAt: refreshedAt, expiresAt } },
            upsert: true,
          },
        }))
        const pendingResult = await HunterReview.bulkWrite(pendingOps, { ordered: false })
        summary.pendingCreated += pendingResult.upsertedCount || newCandidateContacts.filter((contact: ReturnType<typeof parseContacts>[number]) => !pendingEmails.has(contact.email)).length
      }

      const oldHunter = originalEmails.filter((row: any) => row.source === "hunter")
      const keepHunter = new Set(nextHunterEmails.map(row => String(row.email || "").toLowerCase()))
      summary.removedContacts += oldHunter.filter(row => !keepHunter.has(String(row.email || "").toLowerCase())).length
      brand.emailList = [...originalEmails.filter((row: any) => row.source !== "hunter"), ...nextHunterEmails]
      const keptAddresses = new Set(brand.emailList.map((row: any) => String(row.email || "").toLowerCase()))
      brand.emailVerificationHistory = (brand.emailVerificationHistory || []).filter((entry: any) => {
        const email = String(entry.email || "").toLowerCase()
        return keptAddresses.has(email) || !oldHunter.some(row => String(row.email || "").toLowerCase() === email)
      })
      brand.hunterDomain = domain
      brand.hunterLastSearchedAt = refreshedAt
      brand.hunterRefreshError = null
      brand.hunterRefreshFailedAt = null
      brand.hunterRefreshAutoFailedAt = null
      await brand.save()
      summary.refreshed += 1

      await writeHunterAudit({ action: "domain_refresh", trigger: "automatic", domain, brandId: brand._id, brandName: brand.name, resultCount: contacts.length, newContacts: newCandidateContacts.length, updatedContacts: nextHunterEmails.length, removedContacts: oldHunter.length - nextHunterEmails.length, successCount: acceptedContacts.length, lossCount: oldHunter.length - nextHunterEmails.length, creditsUsed: domainCredits, creditUnit: domainCreditUnit, cached: !didSearch, outcome: "success", actorUserId: "system" })
    } catch (error: any) {
      summary.failed += 1
      console.error(`[hunter] automatic refresh failed for ${domain}:`, error?.message || error)
      await Brand.updateOne({ _id: brand._id }, { $set: { hunterRefreshError: hunterFailureReason(error), hunterRefreshFailedAt: new Date(), hunterRefreshAutoFailedAt: new Date() } }).catch(() => undefined)
      await writeHunterAudit({ action: "domain_refresh", trigger: "automatic", domain, brandId: brand._id, brandName: brand.name, cached: false, failureCount: 1, outcome: "failed", actorUserId: "system", details: [{ error: String(error?.message || "refresh_failed").slice(0, 200) }] })
    }
  }
  return summary
}

export async function purgeExpiredHunterContacts() {
  const expiredAt = new Date()
  const brands: any[] = await Brand.find({ "emailList.source": "hunter", "emailList.hunterExpiresAt": { $lte: expiredAt } })
  for (const brand of brands) {
    const expiredEmails = new Set((brand.emailList || []).filter((email: any) => email.source === "hunter" && email.hunterExpiresAt && new Date(email.hunterExpiresAt).getTime() <= expiredAt.getTime()).map((email: any) => String(email.email).toLowerCase()))
    if (!expiredEmails.size) continue
    brand.emailList = (brand.emailList || []).filter((email: any) => !expiredEmails.has(String(email.email).toLowerCase()))
    brand.emailVerificationHistory = (brand.emailVerificationHistory || []).filter((entry: any) => !expiredEmails.has(String(entry.email).toLowerCase()))
    await brand.save()
  }
  await HunterReview.deleteMany({ expiresAt: { $lte: expiredAt } })
  await HunterDomainCache.deleteMany({ expiresAt: { $lte: expiredAt } })
  await HunterSuppression.deleteMany({ reason: "admin_rejected", expiresAt: { $lte: expiredAt } })
}

export async function suppressBouncedHunterEmails(emails: string[]) {
  const rows = emails.map(email => ({ updateOne: { filter: { emailHash: emailHash(email) }, update: { $setOnInsert: { emailHash: emailHash(email), reason: "bounced" } }, upsert: true } }))
  if (rows.length) await HunterSuppression.bulkWrite(rows, { ordered: false })
  if (emails.length) await HunterReview.updateMany({ email: { $in: emails.map(email => email.toLowerCase()) }, state: "pending" }, { $set: { state: "rejected" } })
}
