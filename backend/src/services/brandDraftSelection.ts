import mongoose from "mongoose"
import { Brand } from "../models/brand.js"
import { creatorVisibleBrandFilter } from "../lib/brandVisibility.js"
import { filterActiveHunterContacts } from "../lib/hunterContacts.js"
import { preserveAiTeamResultReferenceOrder } from "./aiTeamConversationResultResolver.js"

export function normalizeDirectoryEntityName(value: unknown) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join(" ")
}

export function matchesDirectoryEntityName(prompt: string, name: string) {
  const normalizedName = normalizeDirectoryEntityName(name)
  return Boolean(normalizedName) && ` ${normalizeDirectoryEntityName(prompt)} `.includes(` ${normalizedName} `)
}

export type BrandDraftSelection = {
  brands: any[]
  unresolvedNames: string[]
  unresolvedIds: string[]
  ambiguousNames: string[]
}

/** Resolve every explicit selector against the creator-visible directory.
 * This reports misses instead of returning a silently truncated batch. */
export async function resolveBrandDraftSelection(input: {
  prompt?: string
  requestedNames?: unknown[]
  selectedIds?: unknown[]
  referenceItems?: unknown[]
}): Promise<BrandDraftSelection> {
  const directory: any[] = await Brand.find(creatorVisibleBrandFilter()).select({ _id: 1, name: 1 }).lean()
  const requestedNames = Array.isArray(input.requestedNames)
    ? input.requestedNames.map((value) => String(value || "").trim()).filter(Boolean)
    : []
  for (const item of Array.isArray(input.referenceItems) ? input.referenceItems : []) {
    if (!item || typeof item !== "object") continue
    const row: any = item
    if (!row.brandId && !row.id && !row._id) {
      const name = String(row.brandName || row.name || row.brand?.name || "").trim()
      if (name) requestedNames.push(name)
    }
  }
  const prompt = String(input.prompt || "")
  // When result IDs are bound, their exact selection is authoritative. Prompt
  // name scanning is a fallback for direct requests with no structured IDs.
  if (!input.selectedIds?.length && !input.referenceItems?.length) {
    for (const row of directory) if (matchesDirectoryEntityName(prompt, String(row.name || ""))) requestedNames.push(String(row.name || ""))
  }
  const normalizedNameKeys = [...new Set(requestedNames.map(normalizeDirectoryEntityName).filter(Boolean))]
  const unresolvedNames: string[] = []
  const ambiguousNames: string[] = []
  const idsByRequestedName = new Map<string, string[]>()
  for (const key of normalizedNameKeys) {
    const matches = directory.filter((row) => normalizeDirectoryEntityName(row.name) === key)
    if (matches.length === 0) unresolvedNames.push(requestedNames.find((name) => normalizeDirectoryEntityName(name) === key) || key)
    else if (matches.length > 1) ambiguousNames.push(requestedNames.find((name) => normalizeDirectoryEntityName(name) === key) || key)
    else idsByRequestedName.set(key, [String(matches[0]._id)])
  }

  const ids: string[] = []
  const unresolvedIds: string[] = []
  const addId = (value: unknown) => {
    const id = String(value || "").trim()
    if (!id) return
    if (!mongoose.isValidObjectId(id)) { unresolvedIds.push(id); return }
    if (!ids.includes(id)) ids.push(id)
  }
  for (const value of Array.isArray(input.selectedIds) ? input.selectedIds : []) {
    if (value && typeof value === "object") {
      const row: any = value
      addId(row.brandId || row.id || row._id)
    } else addId(value)
  }
  for (const item of Array.isArray(input.referenceItems) ? input.referenceItems : []) {
    if (!item || typeof item !== "object") continue
    const row: any = item
    addId(row.brandId || row.id || row._id || row.brand?._id || row.brand?.id)
    if (!row.brandId && !row.id && !row._id && row.brand?.name) {
      const key = normalizeDirectoryEntityName(row.brand.name)
      const nameIds = idsByRequestedName.get(key)
      if (nameIds?.[0]) addId(nameIds[0])
    }
  }
  for (const key of normalizedNameKeys) for (const id of idsByRequestedName.get(key) || []) addId(id)

  const records: any[] = ids.length
    ? await Brand.find({ $and: [creatorVisibleBrandFilter(), { _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } }] })
      .select({ _id: 1, name: 1, nameLower: 1, description: 1, tags: 1, emailList: 1, stats: 1, "aiContext.summary": 1, "aiContext.recentItems": 1, "aiContext.sources": 1, "aiContext.source": 1, "aiContext.researchVersion": 1, "aiContext.descriptionNeedsReview": 1 })
      .lean()
    : []
  for (const id of ids) if (!records.some((row) => String(row._id) === id)) unresolvedIds.push(id)
  const ordered = preserveAiTeamResultReferenceOrder(ids, records, (row: any) => String(row._id))
  return {
    brands: ordered.map((row: any) => ({ ...row, emailList: filterActiveHunterContacts(row.emailList || []) })),
    unresolvedNames: [...new Set(unresolvedNames)],
    unresolvedIds: [...new Set(unresolvedIds)],
    ambiguousNames: [...new Set(ambiguousNames)],
  }
}
