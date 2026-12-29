import { Request, Response } from "express"
import { Brand } from "../models/brand.js"
import { HunterAudit } from "../models/hunterAudit.js"
import { HunterReview } from "../models/hunterReview.js"
import { BusinessCampaign } from "../models/businessCampaign.js"
import { getBrandAiContext, getCurrentBrandRecentItems, fetchBrandSummary, brandDescriptionNeedsReview, recordBrandResearchExecution, buildBrandKnowledgeText, ensureBrandAiContextEmbedding } from "../services/brandAiContext.js"
import { imageUploadMiddleware, processImageUpload } from "../services/imageUpload.js"
import { syncBusinessBrandListings } from "../services/businessBrandSync.js"
import { BRAND_DESCRIPTION_MAX_LENGTH } from "../lib/brandDescription.js"
import { creatorHiddenBrandFilter, creatorVisibleBrandFilter } from "../lib/brandVisibility.js"
import { openBusinessCampaignFilter } from "../lib/businessCampaigns.js"
import { filterActiveHunterContacts } from "../lib/hunterContacts.js"

// Shared memory-based image upload handling for both brand and business profile images.
export const uploadBrandImageMiddleware = imageUploadMiddleware

// ============================
// HELPERS
// ============================
function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function isPlatformEmailAddress(email: unknown) {
  const address = String(email || "").trim().toLowerCase()
  const domain = String(process.env.MAIL_FROM_DOMAIN || "wecollably.com").trim().toLowerCase().replace(/^@/, "")
  return address.endsWith(`@${domain}`) || address.endsWith("@wecollably.com")
}

type IncomingEmail = string | { email: string; firstname?: string; pro?: boolean; source?: "manual" | "hunter"; hunterFetchedAt?: string | Date | null; hunterExpiresAt?: string | Date | null; hunterPosition?: string; hunterDepartment?: string; hunterVerificationStatus?: string; hunterConfidence?: number | null }

function normalizeEmailList(input?: IncomingEmail[]) {
  const arr = Array.isArray(input) ? input : []
  const norm = arr
    .map(item => {
      const obj = typeof item === "string" ? { email: item } : item
      const email = String(obj.email || "").toLowerCase().trim()
      const firstname = obj.firstname?.trim()
      const pro = Boolean(obj.pro)
      const source = obj.source === "hunter" ? "hunter" : "manual"
      return email ? {
        email, firstname, pro, source,
        ...(source === "hunter" ? {
          hunterFetchedAt: obj.hunterFetchedAt ? new Date(obj.hunterFetchedAt) : new Date(),
          hunterExpiresAt: obj.hunterExpiresAt ? new Date(obj.hunterExpiresAt) : new Date(Date.now() + 90 * 86_400_000),
          hunterPosition: String(obj.hunterPosition || "").slice(0, 180),
          hunterDepartment: String(obj.hunterDepartment || "").slice(0, 100),
          hunterVerificationStatus: String(obj.hunterVerificationStatus || "").slice(0, 40),
          hunterConfidence: typeof obj.hunterConfidence === "number" ? obj.hunterConfidence : null,
        } : {}),
      } : null
    })
    .filter(Boolean) as { email: string; firstname?: string; pro?: boolean }[]

  const isValid = norm.every(e => /\S+@\S+\.\S+/.test(e.email))
  if (!isValid) throw new Error("One or more emails are invalid")
  return norm
}

function brandDescriptionHiddenFromCreators(brand: any) {
  const context = brand?.aiContext || {}
  // Backward compatibility: newly generated descriptions from the old
  // create flow were marked for review before the dedicated visibility flag
  // existed. Legacy researched descriptions keep their existing directory copy.
  return context.descriptionHiddenFromCreators === true
    || (context.descriptionNeedsReview === true && !context.source)
}

// helper pra montar o objeto de resposta de uma Brand
// incluindo imageUrl calculado.
// IMPORTANTE: o binário (imageData / imageMime) NUNCA vai na resposta JSON —
// o frontend acessa via /brands/:id/image/file. Spreadar o Buffer inteiro aqui
// causava trafego de ~500KB-2MB por brand desnecessariamente.
function serializeBrand(doc: any, opts?: { includeBounced?: boolean; includeHunterMetadata?: boolean }) {
  if (!doc) return doc
  // Presence flag: prefere imageData (quando o doc veio sem .select), cai pra imageMime
  // (quando a listagem exclui imageData mas inclui imageMime como indicador leve).
  const hasImage = !!doc.imageData || !!doc.imageMime
  const {
    imageData: _imageData,
    imageMime: _imageMime,
    emailVerificationHistory: _emailVerificationHistory,
    aiContext: _aiContext,
    creatorDirectoryVisibilityOverride: _creatorDirectoryVisibilityOverride,
    creationSource: _creationSource,
    hunterDomain: _hunterDomain,
    hunterLastSearchedAt: _hunterLastSearchedAt,
    hunterRefreshError: _hunterRefreshError,
    hunterRefreshFailedAt: _hunterRefreshFailedAt,
    ...rest
  } = doc
  // Filtra emails marcados como inválidos (bounced) — escondidos automaticamente
  // pra UI normal. Admin passa includeBounced=true pra ver o estado completo
  // (e mostrar ícone de "✗ inválido" pros que vieram com bouncedAt).
  const now = Date.now()
  const sourceEmailList = Array.isArray(rest.emailList)
    ? opts?.includeHunterMetadata ? rest.emailList : filterActiveHunterContacts(rest.emailList, now)
    : rest.emailList
  const emailList = Array.isArray(sourceEmailList)
    ? sourceEmailList
      .filter((email: any) => isPlatformEmailAddress(email?.email) || opts?.includeBounced || !email?.bouncedAt)
      .map((email: any) => {
        const visible = isPlatformEmailAddress(email?.email)
          ? { ...email, lastDeliveredAt: null, bouncedAt: null, bounceCount: 0, bounceReason: null }
          : email
        if (opts?.includeHunterMetadata) return visible
        const { source: _source, hunterFetchedAt: _fetched, hunterExpiresAt: _expires, hunterPosition: _position, hunterDepartment: _department, hunterVerificationStatus: _status, hunterConfidence: _confidence, ...safe } = visible
        return safe
      })
    : rest.emailList
  const imageUpdatedAt = doc.imageUpdatedAt || doc.updatedAt || doc.createdAt
  const imageVersion = imageUpdatedAt
    ? new Date(imageUpdatedAt).getTime()
    : 0
  return {
    ...rest,
    ...(opts?.includeHunterMetadata ? { creationSource: doc.creationSource || "manual", hunterDomain: doc.hunterDomain || null, hunterLastSearchedAt: doc.hunterLastSearchedAt || null, hunterRefreshError: doc.hunterRefreshError || null, hunterRefreshFailedAt: doc.hunterRefreshFailedAt || null } : {}),
    // Keep older descriptions visible for continuity, while the AI trust check
    // still excludes them from recommendations until an admin reviews them.
    // New AI-generated drafts are explicitly hidden until reviewed.
    description: brandDescriptionHiddenFromCreators(doc) ? "" : rest.description,
    emailList,
    visibleToCreators: typeof doc.creatorDirectoryVisibilityOverride === "boolean"
      ? doc.creatorDirectoryVisibilityOverride
      : doc.sourceWorkspaceVisible !== false,
    isWeCollabBusinessBrand: Boolean(doc.sourceWorkspaceId),
    // The image endpoint is mutable for a given brand. Include a version so
    // browsers/CDNs don't keep showing the previous upload after replacement.
    imageUrl: hasImage ? `/brands/${doc._id.toString()}/image/file?v=${imageVersion}` : undefined,
    bannerUrl: doc.sourceWorkspaceId && (doc.sourceWorkspaceHasCardBanner || doc.sourceWorkspaceHasBanner)
      ? `/business/public/workspaces/${doc.sourceWorkspaceId.toString()}/${doc.sourceWorkspaceHasCardBanner ? "card-banner" : "banner"}?v=${encodeURIComponent(String(doc.sourceWorkspaceUpdatedAt?.getTime?.() || Date.now()))}`
      : undefined,
    profileBannerUrl: doc.sourceWorkspaceHasBanner && doc.sourceWorkspaceId
      ? `/business/public/workspaces/${doc.sourceWorkspaceId.toString()}/banner?v=${encodeURIComponent(String(doc.sourceWorkspaceUpdatedAt?.getTime?.() || Date.now()))}`
      : undefined,
  }
}

// ============================
// GET /brands
// ============================
export async function listBrands(req: Request, res: Response) {
  try {
    await syncBusinessBrandListings()
    const {
      q,
      tags: tagsParam,
      email: emailFilter,
      page = "1",
      limit = "10",
      sortBy: sortByParam,
      tagsMode,
      visibility: visibilityParam,
      openCampaignsOnly: openCampaignsParam,
      emailStatus: emailStatusParam,
    } = req.query as Record<string, string>

    const pageNum  = Math.max(parseInt(page || "1", 10), 1)
    const limitNum = Math.min(Math.max(parseInt(limit || "10", 10), 1), 100)

    const filter: any = {}
    const visibilityClauses: any[] = []
    const isAdminView = req.user?.role === "Adm"
    const visibility = isAdminView && ["all", "visible", "hidden"].includes(visibilityParam)
      ? visibilityParam
      : isAdminView ? "all" : "visible"

    if (visibility === "visible") {
      visibilityClauses.push(creatorVisibleBrandFilter())
    } else if (visibility === "hidden") {
      visibilityClauses.push(creatorHiddenBrandFilter())
    }

    // busca textual
    if (q && q.trim()) {
      const term = q.trim().toLowerCase()
      const rxPrefix   = new RegExp("^" + escapeRegExp(term))
      const rxContains = new RegExp(escapeRegExp(term), "i")
      visibilityClauses.push({ $or: [
        { nameLower: rxPrefix },
        { description: { $regex: rxContains } },
      ] })
    }

    // filtro de tags
    const tags = tagsParam
      ?.split(",")
      .map(s => s.trim())
      .filter(Boolean)
    const mode = tagsMode === "all" ? "all" : "any"
    if (tags?.length) {
      // Tag options in the admin editor collapse legacy capitalization variants
      // (for example, "Beauty" and "beauty"). Match case-insensitively so a
      // canonical option still finds brands carrying an older spelling.
      const tagPatterns = tags.map(tag => new RegExp(`^${escapeRegExp(tag)}$`, "i"))
      filter.tags = mode === "all"
        ? { $all: tagPatterns }
        : { $in: tagPatterns }
    }

    // Admin filters by contact state. Pending Hunter reviews live outside the
    // public emailList, so match their owning brands separately.
    const emailStatus = isAdminView ? String(emailStatusParam || "all") : "all"
    const validEmailStatuses = new Set(["all", "hunter_pending", "hunter_approved", "verified", "bounced", "unverified", "hunter_error"])
    if (!validEmailStatuses.has(emailStatus)) return res.status(400).json({ error: "Invalid email status filter" })
    if (emailStatus === "hunter_pending") {
      const pendingReviewFilter: Record<string, unknown> = { state: "pending", expiresAt: { $gt: new Date() } }
      if (emailFilter?.trim()) pendingReviewFilter.email = { $regex: escapeRegExp(emailFilter.trim()), $options: "i" }
      const pendingBrandIds = await HunterReview.distinct("brandId", pendingReviewFilter)
      visibilityClauses.push({ _id: { $in: pendingBrandIds } })
    } else if (emailStatus === "hunter_error") {
      visibilityClauses.push({ hunterRefreshError: { $nin: [null, ""] } })
    } else {
      const emailConditions: any[] = []
      if (emailFilter?.trim()) emailConditions.push({ email: { $regex: escapeRegExp(emailFilter.trim()), $options: "i" } })
      if (emailStatus === "hunter_approved") emailConditions.push({ source: "hunter" })
      if (emailStatus === "verified") emailConditions.push({ lastDeliveredAt: { $ne: null }, bouncedAt: null })
      if (emailStatus === "bounced") emailConditions.push({ bouncedAt: { $ne: null } })
      if (emailStatus === "unverified") emailConditions.push({ lastDeliveredAt: null, bouncedAt: null })
      if (emailConditions.length) filter.emailList = { $elemMatch: emailConditions.length === 1 ? emailConditions[0] : { $and: emailConditions } }
    }

    const onlyOpenCampaigns = String(openCampaignsParam || "") === "true"
    const openCampaignBrandIds: any[] = onlyOpenCampaigns
      ? await BusinessCampaign.distinct("brandId", openBusinessCampaignFilter())
      : []
    if (onlyOpenCampaigns) filter._id = { $in: openCampaignBrandIds }
    if (visibilityClauses.length) filter.$and = visibilityClauses

    const allowedSorts = ["popular", "replyRate", "contacts", "newest", "name"]
    const sortBy = allowedSorts.includes(sortByParam) ? sortByParam : "popular"
    const skip = (pageNum - 1) * limitNum

    // Reply rate e quantidade de contatos precisam ser ordenados no banco
    // para manter a classificação correta entre todas as páginas.
    const rawDataQuery = sortBy === "replyRate" || sortBy === "contacts"
      ? Brand.aggregate([
          { $match: filter },
          {
            $addFields: {
              _replyRateSort: {
                $cond: [
                  { $gte: [{ $ifNull: ["$stats.conversationCount", 0] }, 3] },
                  {
                    $min: [
                      1,
                      {
                        $divide: [
                          { $ifNull: ["$stats.replyCount", 0] },
                          { $ifNull: ["$stats.conversationCount", 1] },
                        ],
                      },
                    ],
                  },
                  -1,
                ],
              },
              _contactCountSort: { $size: { $ifNull: ["$emailList", []] } },
            },
          },
          {
            $sort: sortBy === "replyRate"
              ? { _replyRateSort: -1, "stats.conversationCount": -1, createdAt: -1 }
              : { _contactCountSort: -1, createdAt: -1 },
          },
          { $skip: skip },
          { $limit: limitNum },
          { $project: { imageData: 0, _replyRateSort: 0, _contactCountSort: 0 } },
        ])
      : Brand.find(filter)
          // imageData é um Buffer pesado (centenas de KB a MB) — exclui da listagem;
          // o frontend baixa via /brands/:id/image/file. imageMime fica como flag de presença.
          .select("-imageData +hunterRefreshError +hunterRefreshFailedAt")
          .sort(
            sortBy === "newest" ? { createdAt: -1 }
              : sortBy === "name" ? { nameLower: 1, name: 1 }
                : { "stats.score": -1, createdAt: -1 },
          )
          .skip(skip)
          .limit(limitNum)
          .lean()

    const [rawData, total] = await Promise.all([
      rawDataQuery,
      Brand.countDocuments(filter),
    ])

    // injeta imageUrl calculada (admin pode passar includeBounced=true pra
    // ver emails marcados como inválidos)
    const includeBounced = String(req.query.includeBounced || "") === "true"
    const countsByBrand = rawData.length
      ? await BusinessCampaign.aggregate([
          { $match: { brandId: { $in: rawData.map((brand: any) => brand._id) }, ...openBusinessCampaignFilter() } },
          { $group: { _id: "$brandId", count: { $sum: 1 } } },
        ])
      : []
    const openCampaignCountByBrand = new Map(countsByBrand.map((row: any) => [String(row._id), Number(row.count || 0)]))
    const data = rawData.map((d: any) => ({ ...serializeBrand(d, { includeBounced, includeHunterMetadata: (req.user as any)?.role === "Adm" }), openCampaignCount: openCampaignCountByBrand.get(String(d._id)) || 0 }))

    // popularThreshold: score do brand no 90º percentil entre os ativos
    // (stats.score > 0). Brand com score >= esse threshold ganha badge "Popular".
    // Dinâmico — adapta conforme o ecossistema cresce. Custo: 2 queries
    // indexadas que rodam em paralelo com o list principal (skips por _id).
    const activeCount = await Brand.countDocuments({ "stats.score": { $gt: 0 } })
    let popularThreshold = Infinity
    if (activeCount > 0) {
      // Top 10% — skipa 10% e pega o próximo (= 90th percentile descending)
      const skipPos = Math.floor(activeCount * 0.1)
      const top = await Brand.find({ "stats.score": { $gt: 0 } })
        .sort({ "stats.score": -1 })
        .skip(skipPos)
        .limit(1)
        .select({ "stats.score": 1 })
        .lean()
      popularThreshold = (top[0] as any)?.stats?.score ?? Infinity
    }

    return res.json({
      data,
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.ceil(total / limitNum) || 1,
      popularThreshold,
    })
  } catch {
    return res.status(500).json({ error: "Failed to list brands" })
  }
}

// ============================
// GET /brands/:id
// ============================
export async function getBrand(req: Request, res: Response) {
  try {
    const admin = (req.user as any)?.role === "Adm"
    const query = Brand.findById(req.params.id)
    if (admin) query.select("+hunterRefreshError +hunterRefreshFailedAt")
    const brand = await query.lean()
    // An admin-hidden brand must stay unavailable even when someone opens a
    // stale direct URL. Workspace owners can still preview their own listing
    // while it is hidden from the directory, as they could before this flag.
    if (!brand || brand.creatorDirectoryVisibilityOverride === false) {
      return res.status(404).json({ error: "Brand not found" })
    }
    const includeBounced = String(req.query.includeBounced || "") === "true"
    return res.json(serializeBrand(brand, { includeBounced, includeHunterMetadata: admin }))
  } catch {
    return res.status(400).json({ error: "Invalid id" })
  }
}

export async function getAdminBrand(req: Request, res: Response) {
  try {
    const brand = await Brand.findById(req.params.id).select("+hunterRefreshError +hunterRefreshFailedAt").lean()
    if (!brand) return res.status(404).json({ error: "Brand not found" })
    return res.json(serializeBrand(brand, { includeBounced: true, includeHunterMetadata: true }))
  } catch {
    return res.status(400).json({ error: "Invalid id" })
  }
}

// ============================
// POST /brands (Admin)
// ============================
export async function createBrand(req: Request, res: Response) {
  try {
    const { name, description, tags, emailList, descriptionGeneratedByAi, visibleToCreators, hunterDomain } = req.body as {
      name?: string
      description?: string
      tags?: string[]
      emailList?: IncomingEmail[]
      hunterDomain?: string
      descriptionGeneratedByAi?: boolean
      visibleToCreators?: boolean
    }

    const normalizedTags = Array.isArray(tags)
      ? tags.filter((tag): tag is string => typeof tag === "string").map(tag => tag.trim()).filter(Boolean)
      : []
    if (!name || !description || !Array.isArray(tags) || tags.length > 2 || normalizedTags.length < 1 || normalizedTags.length > 2 || new Set(normalizedTags.map(tag => tag.toLowerCase())).size !== normalizedTags.length) {
      return res.status(400).json({
        error: "Invalid payload: name, description and at least 1 (up to 2) distinct tags are required",
      })
    }
    if (description.trim().length > BRAND_DESCRIPTION_MAX_LENGTH) {
      return res.status(400).json({
        error: "brand_description_too_long",
        maxLength: BRAND_DESCRIPTION_MAX_LENGTH,
      })
    }

    // normaliza lista de emails
    let emails: { email: string; firstname?: string; pro?: boolean }[] = []
    try {
      emails = normalizeEmailList(emailList)
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || "Invalid email list" })
    }

    const createdDoc = await Brand.create({
      name: name.trim(),
      description: description.trim(),
      tags: normalizedTags,
      emailList: emails,
      creationSource: emails.some((email: any) => email.source === "hunter") ? "hunter" : "manual",
      ...(emails.some((email: any) => email.source === "hunter") && hunterDomain ? { hunterDomain: String(hunterDomain).toLowerCase().trim() } : {}),
      creatorDirectoryVisibilityOverride: typeof visibleToCreators === "boolean" ? visibleToCreators : null,
      ...(descriptionGeneratedByAi === true ? { aiContext: { descriptionNeedsReview: true, descriptionHiddenFromCreators: true } } : {}),
    })
    try {
      await ensureBrandAiContextEmbedding(String(createdDoc._id), { force: true, userId: String((req as any).user?._id || "") })
    } catch (error: any) {
      console.warn("[brand.controller] initial brand embedding failed", error?.name || "embedding_error")
    }

    if (emails.some((email: any) => email.source === "hunter")) {
      try {
        await HunterAudit.create({
          action: "brand_created",
          domain: String(hunterDomain || "").trim().toLowerCase(),
          brandId: createdDoc._id,
          brandName: name.trim(),
          resultCount: emails.filter((email: any) => email.source === "hunter").length,
          newContacts: emails.filter((email: any) => email.source === "hunter").length,
          successCount: emails.filter((email: any) => email.source === "hunter").length,
          outcome: "success",
          trigger: "manual",
          actorUserId: String((req as any).user?._id || ""),
        })
      } catch (error: any) { console.warn("[hunter] brand import audit write failed:", error?.message || error) }
    }

    const created = createdDoc.toObject()

    return res.status(201).json(serializeBrand(created, { includeBounced: true, includeHunterMetadata: true }))
  } catch {
    return res.status(500).json({ error: "Failed to create brand" })
  }
}

// ============================
// PUT /brands/:id (Admin)
// ============================
export async function updateBrand(req: Request, res: Response) {
  try {
    const existingBrand: any = await Brand.findById(req.params.id).select({
      name: 1,
      tags: 1,
      sourceWorkspaceId: 1,
      description: 1,
      "aiContext.source": 1,
      "aiContext.researchVersion": 1,
      "aiContext.summary": 1,
      "aiContext.recentItems": 1,
      "aiContext.descriptionNeedsReview": 1,
    }).lean()
    const requestedKeys = Object.keys(req.body || {})
    const visibilityOnlyUpdate = requestedKeys.length === 1
      && requestedKeys[0] === "visibleToCreators"
      && typeof req.body?.visibleToCreators === "boolean"
    if (existingBrand?.sourceWorkspaceId && !visibilityOnlyUpdate) {
      return res.status(409).json({ error: "business_brand_managed_in_workspace" })
    }
    const { name, description, tags, emailList, descriptionReviewed, visibleToCreators } = req.body as {
      name?: string
      description?: string
      tags?: string[]
      emailList?: IncomingEmail[]
      descriptionReviewed?: boolean
      visibleToCreators?: boolean
    }

    const update: any = {}

    if (visibleToCreators !== undefined) {
      if (typeof visibleToCreators !== "boolean") {
        return res.status(400).json({ error: "visibleToCreators must be a boolean" })
      }
      update.creatorDirectoryVisibilityOverride = visibleToCreators
    }

    if (name) update.name = name.trim()
    if (description !== undefined) {
      if (description.trim().length > BRAND_DESCRIPTION_MAX_LENGTH) {
        return res.status(400).json({
          error: "brand_description_too_long",
          maxLength: BRAND_DESCRIPTION_MAX_LENGTH,
        })
      }
      update.description = description.trim()
      if (description.trim() !== String(existingBrand?.description || "") && brandDescriptionNeedsReview(existingBrand)) {
        // A deliberate admin edit promotes the copy to human-reviewed text.
        update["aiContext.descriptionNeedsReview"] = false
        update["aiContext.descriptionHiddenFromCreators"] = false
      }
    }
    if (descriptionReviewed === true) {
      // The admin form's Save action explicitly approves the displayed copy,
      // including the case where the reviewed draft matches the stored text.
      update["aiContext.descriptionNeedsReview"] = false
      update["aiContext.descriptionHiddenFromCreators"] = false
    }

    if (tags !== undefined) {
      const normalizedTags = Array.isArray(tags)
        ? tags.filter((tag): tag is string => typeof tag === "string").map(tag => tag.trim()).filter(Boolean)
        : []
      if (!Array.isArray(tags) || tags.length > 2 || normalizedTags.length < 1 || normalizedTags.length > 2 || new Set(normalizedTags.map(tag => tag.toLowerCase())).size !== normalizedTags.length) {
        return res
          .status(400)
          .json({ error: "tags must contain at least 1 and at most 2 distinct items" })
      }
      update.tags = normalizedTags
    }

    if (emailList) {
      try {
        const normalized = normalizeEmailList(emailList)
        const previous: any = await Brand.findById(req.params.id).select("emailList").lean()
        const byEmail = new Map((previous?.emailList || []).map((row: any) => [String(row.email).toLowerCase(), row]))
        update.emailList = normalized.map((row: any) => {
          const old: any = byEmail.get(row.email)
          // A routine edit to the manual form must not erase Hunter provenance
          // or reset its retention clock; new Hunter metadata is accepted only
          // when explicitly present in the admin request.
          return old?.source === "hunter" && row.source !== "hunter" ? { ...row, ...old } : row
        })
      } catch (e: any) {
        return res
          .status(400)
          .json({ error: e?.message || "Invalid email list" })
      }
    }

    const updated = await Brand.findByIdAndUpdate(
      req.params.id,
      { $set: update },
      { new: true, runValidators: true }
    ).lean()

    if (!updated) {
      return res.status(404).json({ error: "Brand not found" })
    }

    if (buildBrandKnowledgeText(existingBrand) !== buildBrandKnowledgeText(updated)) {
      try {
        await ensureBrandAiContextEmbedding(String(updated._id), { force: true, userId: String((req as any).user?._id || "") })
      } catch (error: any) {
        console.warn("[brand.controller] refreshed brand embedding failed", error?.name || "embedding_error")
      }
    }

    return res.json(serializeBrand(updated, { includeBounced: true, includeHunterMetadata: true }))
  } catch {
    return res.status(400).json({ error: "Invalid id" })
  }
}

// ============================
// DELETE /brands/:id (Admin)
// ============================
export async function deleteBrand(req: Request, res: Response) {
  try {
    const existingBrand = await Brand.findById(req.params.id).select("sourceWorkspaceId").lean()
    if (existingBrand?.sourceWorkspaceId) {
      return res.status(409).json({ error: "business_brand_managed_in_workspace" })
    }
    const removed = await Brand.findByIdAndDelete(req.params.id).lean()
    if (!removed) {
      return res.status(404).json({ error: "Brand not found" })
    }
    return res.json({ ok: true })
  } catch {
    return res.status(400).json({ error: "Invalid id" })
  }
}

// ============================
// GET /brands/tags
// ============================
export async function listBrandTagsCounts(req: Request, res: Response) {
  try {
    const { q, email: emailFilter, top } = req.query as Record<string, string>
    const limitTop = Math.min(
      Math.max(parseInt(top || "0", 10) || 0, 0),
      500
    )

    const match: any = {}

    if (q && q.trim()) {
      const term = q.trim().toLowerCase()
      const rxPrefix   = new RegExp("^" + escapeRegExp(term))
      const rxContains = new RegExp(escapeRegExp(term), "i")
      match.$or = [
        { nameLower: rxPrefix },
        { description: { $regex: rxContains } },
      ]
    }

    if (emailFilter && emailFilter.trim()) {
      match["emailList.email"] = {
        $regex: emailFilter.trim(),
        $options: "i",
      }
    }

    const pipeline: any[] = [
      { $match: match },
      { $unwind: "$tags" },
      { $group: { _id: "$tags", amount: { $sum: 1 } } },
      { $project: { _id: 0, id: "$_id", amount: 1 } },
      { $sort: { amount: -1, id: 1 } },
    ]
    if (limitTop > 0) {
      pipeline.push({ $limit: limitTop })
    }

    const data = await Brand.aggregate(pipeline)
    return res.json({
      data,
      totalDistinct: data.length,
    })
  } catch {
    return res.status(500).json({ error: "Failed to get brand tags" })
  }
}

// ============================
// POST /brands/:id/image (Admin)
// ============================
// salva a imagem no Mongo (imageData / imageMime)
export async function uploadBrandImage(req: Request, res: Response) {
  try {
    const { id } = req.params
    const file = req.file

    const existingBrand = await Brand.findById(id).select("sourceWorkspaceId").lean()
    if (existingBrand?.sourceWorkspaceId) {
      return res.status(409).json({ error: "business_brand_managed_in_workspace" })
    }

    if (!file) {
      return res.status(400).json({ error: "No image uploaded" })
    }

    // Processa antes de salvar: WebP + resize (GIF anim passa raw)
    const processed = await processImageUpload(file.buffer, file.mimetype)
    const finalMime = processed.mime

    const updatedBrand = await Brand.findByIdAndUpdate(
      id,
      {
        imageData: processed.buffer,
        imageMime: finalMime,
        updatedAt: new Date(),
      },
      { new: true, runValidators: true }
    ).lean()

    if (!updatedBrand) {
      return res.status(404).json({ error: "Brand not found" })
    }

    // muito importante: garantir que serializeBrand gere uma imageUrl estável
    // tipo `/brands/:id/image`
    return res.json(serializeBrand(updatedBrand))
  } catch (err: any) {
    return res.status(400).json({
      error: err?.message || "Failed to upload image",
    })
  }
}

// ============================
// GET /brands/:id/image/file
// ============================
// rota pública para servir o binário direto do Mongo
export async function getBrandImageFile(req: Request, res: Response) {
  try {
    const id = req.params.id
    const brand = await Brand.findById(id).lean()

    if (!brand || !brand.imageData) {
      return res.status(404).send("No image")
    }

    // brand.imageData pode ser:
    // - Buffer (ideal)
    // - { type: 'Buffer', data: number[] } (obj plain)
    // - BSON Binary (possui .buffer ou .data)
    //
    // vamos normalizar para Buffer com o máximo de segurança, sem deixar TS bravo.

    let imgBuffer: Buffer

    if (Buffer.isBuffer(brand.imageData)) {
      // caso mais comum
      imgBuffer = brand.imageData as Buffer
    } else {
      // vamos tentar várias formas de extrair os bytes
      const anyData = brand.imageData as any

      if (anyData?.buffer && Buffer.isBuffer(anyData.buffer)) {
        // pode ser algo tipo { buffer: <Buffer ...>, ... }
        imgBuffer = anyData.buffer as Buffer
      } else if (Array.isArray(anyData?.data)) {
        // pode ser algo tipo { type: 'Buffer', data: [12, 34, ...] }
        imgBuffer = Buffer.from(anyData.data)
      } else {
        // fallback hard: tenta construir direto
        imgBuffer = Buffer.from(anyData)
      }
    }

    res.setHeader("Content-Type", brand.imageMime || "application/octet-stream")
    res.setHeader("X-Content-Type-Options", "nosniff")
    // Brand images can be replaced by an admin while retaining the same route.
    // Require revalidation so any API response that still uses the stable URL
    // also picks up the latest image immediately.
    res.setHeader("Cache-Control", "public, no-cache, max-age=0, must-revalidate")

    return res.status(200).end(imgBuffer)
  } catch (e) {
    console.error("getBrandImageFile error", e)
    return res.status(400).send("Invalid id")
  }
}

// ============================
// GET /brands/:id/ai-context (admin)
// ============================
export async function getBrandAiResearch(req: Request, res: Response) {
  try {
    const brand: any = await Brand.findById(req.params.id).select({
      "aiContext.summary": 1,
      "aiContext.fetchedAt": 1,
      "aiContext.source": 1,
      "aiContext.model": 1,
      "aiContext.researchVersion": 1,
      "aiContext.descriptionNeedsReview": 1,
      "aiContext.descriptionHiddenFromCreators": 1,
      "aiContext.recencyWindowMonths": 1,
      "aiContext.recentItems": 1,
      "aiContext.sources": 1,
    }).lean()
    if (!brand) return res.status(404).json({ error: "brand_not_found" })
    return res.json({
      aiContext: brand.aiContext ? {
        ...brand.aiContext,
        descriptionNeedsReview: brandDescriptionNeedsReview(brand),
        descriptionHiddenFromCreators: brand.aiContext.descriptionHiddenFromCreators === true,
        recentItems: getCurrentBrandRecentItems(brand.aiContext.recentItems),
      } : null,
    })
  } catch {
    return res.status(400).json({ error: "Invalid id" })
  }
}

// ============================
// POST /brands/:id/ai-context/refresh  (admin)
// ============================
// Refreshes sourced research separately from the directory description.
export async function refreshBrandAiContext(req: Request, res: Response) {
  try {
    const id = req.params.id
    const brand = await Brand.findById(id).select({ name: 1 }).lean()
    if (!brand) return res.status(404).json({ error: "brand_not_found" })

    const { summary, reason, updated, suggestedTags = [] } = await getBrandAiContext(id, { force: true, suggestTags: true, actorUserId: String((req as any).user?._id || "") })
    if (!summary || !updated) {
      const fresh: any = await Brand.findById(id).select({
        description: 1,
        "aiContext.summary": 1,
        "aiContext.fetchedAt": 1,
        "aiContext.source": 1,
        "aiContext.model": 1,
        "aiContext.researchVersion": 1,
        "aiContext.descriptionNeedsReview": 1,
        "aiContext.descriptionHiddenFromCreators": 1,
        "aiContext.recencyWindowMonths": 1,
        "aiContext.recentItems": 1,
        "aiContext.sources": 1,
      }).lean()
      return res.status(502).json({
        error: "ai_context_unavailable",
        message: `Couldn't refresh brand research (${reason || "unknown"}). The stored description and previous research were preserved.`,
        reason,
        suggestedTags,
        description: fresh ? (brandDescriptionHiddenFromCreators(fresh) ? "" : fresh.description ?? null) : null,
        aiContext: fresh?.aiContext ? {
          ...fresh.aiContext,
          descriptionNeedsReview: brandDescriptionNeedsReview(fresh),
          descriptionHiddenFromCreators: fresh.aiContext.descriptionHiddenFromCreators === true,
          recentItems: getCurrentBrandRecentItems(fresh.aiContext.recentItems),
        } : null,
      })
    }

    const fresh: any = await Brand.findById(id).select({
      description: 1,
      "aiContext.summary": 1,
      "aiContext.fetchedAt": 1,
      "aiContext.source": 1,
      "aiContext.model": 1,
      "aiContext.researchVersion": 1,
      "aiContext.descriptionNeedsReview": 1,
      "aiContext.descriptionHiddenFromCreators": 1,
      "aiContext.recencyWindowMonths": 1,
      "aiContext.recentItems": 1,
      "aiContext.sources": 1,
    }).lean()
    return res.json({
      description: fresh ? (brandDescriptionHiddenFromCreators(fresh) ? "" : fresh.description ?? summary) : summary,
      suggestedTags,
      aiContext: fresh?.aiContext ? {
        ...fresh.aiContext,
        descriptionNeedsReview: brandDescriptionNeedsReview(fresh),
        descriptionHiddenFromCreators: fresh.aiContext.descriptionHiddenFromCreators === true,
        recentItems: getCurrentBrandRecentItems(fresh.aiContext.recentItems),
      } : null,
    })
  } catch (e: any) {
    console.error("refreshBrandAiContext error", e)
    return res.status(500).json({ error: "internal_error", message: e?.message })
  }
}

// ============================
// POST /brands/preview-ai-context  (admin)
// ============================
// Preview pra brand AINDA não salva. The stable summary can be reviewed in the
// description field, while dated items and source links stay visible as research.
export async function previewBrandAiContext(req: Request, res: Response) {
  try {
    const body = req.body || {}
    const name = String(body.name || "").trim()
    const tags = Array.isArray(body.tags) ? body.tags.filter((t: any) => typeof t === "string" && t.trim()) : []
    if (!name || name.length < 2) {
      return res.status(400).json({ error: "brand_name_required" })
    }
    const startedAt = Date.now()
    const result = await fetchBrandSummary({ name, tags, suggestTags: true })
    const { summary, reason } = result
    await recordBrandResearchExecution({
      actorUserId: String((req as any).user?._id || ""), brandName: name,
      result, durationMs: Date.now() - startedAt, persisted: false,
    })
    if (!summary) {
      return res.status(502).json({
        error: "ai_context_unavailable",
        message: `Couldn't fetch context (${reason || "unknown"}).`,
        reason,
      })
    }
    return res.json({
      summary: result.summary,
      recentItems: result.recentItems,
      sources: result.sources,
      suggestedTags: result.suggestedTags || [],
      model: result.model || null,
      recencyWindowMonths: result.recencyWindowMonths || 6,
      fetchedAt: new Date().toISOString(),
    })
  } catch (e: any) {
    console.error("previewBrandAiContext error", e)
    return res.status(500).json({ error: "internal_error", message: e?.message })
  }
}
