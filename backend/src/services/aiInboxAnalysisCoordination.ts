import { createHash } from "node:crypto"

export function inboxCategoryDecisionContextHash(categoryNames: string[], canCreateCategories: boolean) {
  const categories = [...new Set((categoryNames || [])
    .map((name) => String(name || "").trim().replace(/\s+/g, " "))
    .filter(Boolean))]
    .sort((left, right) => left.toLocaleLowerCase().localeCompare(right.toLocaleLowerCase()))
  return createHash("sha256").update(JSON.stringify({ categories, canCreateCategories: canCreateCategories === true })).digest("hex")
}

export function inboxCategoryDecisionNeedsRefresh(row: any, contextHash: string) {
  return !row || String(row.categoryDecisionContextHash || "") !== contextHash
}

export const INBOX_ANALYSIS_LEASE_MS = 2 * 60_000

export async function acquireInboxAnalysisLease<T>(input: {
  claim: () => Promise<T | null>
  read: () => Promise<T | null>
  isReady: (row: T | null) => boolean
  release: (row: T) => Promise<void>
  pollIntervalMs?: number
  waitTimeoutMs?: number
}) {
  const interval = Math.max(1, Math.floor(input.pollIntervalMs ?? 150))
  const deadline = Date.now() + Math.max(0, Math.floor(input.waitTimeoutMs ?? INBOX_ANALYSIS_LEASE_MS))
  while (true) {
    const current = await input.read()
    if (input.isReady(current)) return { claim: null as T | null, row: current }
    const claimed = await input.claim()
    if (claimed) {
      if (input.isReady(claimed)) {
        await input.release(claimed)
        return { claim: null as T | null, row: claimed }
      }
      return { claim: claimed, row: null as T | null }
    }
    if (Date.now() >= deadline) throw Object.assign(new Error("Inbox analysis is still in progress."), { code: "inbox_analysis_in_progress" })
    await new Promise((resolve) => setTimeout(resolve, Math.min(interval, Math.max(1, deadline - Date.now()))))
  }
}

export function shouldWriteInboxCategories(input: { requestedBy: "chat" | "automation"; categoryWriteEnabled: boolean; autoCategorizeEnabled: boolean }) {
  return input.categoryWriteEnabled === true && (input.requestedBy === "chat" || input.autoCategorizeEnabled === true)
}

export function buildAutoCategoryWriteFilter(input: { conversationId: unknown; userId: unknown; currentCategoryId?: unknown; managerAutoCategorizedCategoryId?: unknown }) {
  const aiOwned = Boolean(input.managerAutoCategorizedCategoryId && input.currentCategoryId
    && String(input.managerAutoCategorizedCategoryId) === String(input.currentCategoryId))
  return {
    _id: input.conversationId,
    userId: input.userId,
    deletedAt: null,
    $or: [
      { categoryId: null },
      ...(aiOwned ? [{ categoryId: input.currentCategoryId, managerAutoCategorizedCategoryId: input.currentCategoryId, managerAutoCategoryNeedsReview: true }] : []),
    ],
  }
}
