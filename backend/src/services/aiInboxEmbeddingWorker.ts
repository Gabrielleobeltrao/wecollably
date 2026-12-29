export const INBOX_EMBEDDING_LEASE_MS = 2 * 60_000
export const INBOX_EMBEDDING_BASE_RETRY_MS = 5 * 60_000
export const INBOX_EMBEDDING_MAX_RETRY_MS = 6 * 60 * 60_000

export type PendingInboxEmbedding = {
  _id: unknown
  userId?: unknown
  messageId?: unknown
  contentHash?: string
  intent?: string
  summary?: string
  requestedAction?: string
  entities?: { brands?: string[]; products?: string[]; dates?: string[] }
  embeddingAttempts?: number
  [key: string]: any
}

export function inboxEmbeddingText(row: PendingInboxEmbedding) {
  return [
    `Intent: ${row.intent || "other"}`,
    `Summary: ${row.summary || ""}`,
    `Requested action: ${row.requestedAction || ""}`,
    `Brand entities: ${(row.entities?.brands || []).join(", ")}`,
    `Product entities: ${(row.entities?.products || []).join(", ")}`,
    `Dates: ${(row.entities?.dates || []).join(", ")}`,
  ].join("\n").slice(0, 3000)
}

export function inboxAnalysisNeedsOpenAi(row: any, options: { requireReplyTriage?: boolean; requiredReplyTriageVersion?: number; requireCurrentThreadContext?: boolean; currentThreadContextHash?: string } = {}) {
  if (!row) return true
  if (row.provider === "pending") return true
  if (options.requireReplyTriage && Number(row.replyTriage?.triageVersion || 0) < Number(options.requiredReplyTriageVersion || 0)) return true
  if (options.requireCurrentThreadContext && String(row.threadContextHash || "") !== String(options.currentThreadContextHash || "")) return true
  return false
}

export function inboxEmbeddingRetryDelayMs(attempt: number) {
  const exponent = Math.max(0, Math.min(10, Math.floor(Number(attempt) || 1) - 1))
  return Math.min(INBOX_EMBEDDING_MAX_RETRY_MS, INBOX_EMBEDDING_BASE_RETRY_MS * (2 ** exponent))
}

/** Query all due account-owned records before applying the worker batch limit. */
export function buildPendingInboxEmbeddingPipeline(input: {
  userId: unknown
  eligibleSince: Date
  analysisVersion: string
  model: string
  dimensions: number
  now?: Date
  limit: number
  messageCollection: string
}) {
  const now = input.now || new Date()
  return [
    { $match: {
      userId: input.userId,
      analysisVersion: input.analysisVersion,
      provider: { $ne: "pending" },
      $and: [
        { $or: [
          { embedding: { $exists: false } },
          { embeddingModel: { $ne: input.model } },
          { embeddingDimensions: { $ne: input.dimensions } },
          { $expr: { $ne: [{ $cond: [{ $isArray: "$embedding" }, { $size: "$embedding" }, 0] }, input.dimensions] } },
        ] },
        { $or: [
          { embeddingLeaseUntil: { $exists: false } },
          { embeddingLeaseUntil: null },
          { embeddingLeaseUntil: { $lte: now } },
        ] },
        { $or: [
          { embeddingStatus: { $exists: false } },
          { embeddingStatus: { $in: ["pending", "processing", "succeeded", "not_requested"] } },
          { $and: [
            { embeddingStatus: "failed" },
            { $or: [
              { embeddingNextAttemptAt: { $exists: false } },
              { embeddingNextAttemptAt: null },
              { embeddingNextAttemptAt: { $lte: now } },
            ] },
          ] },
        ] },
      ],
    } },
    { $lookup: { from: input.messageCollection, localField: "messageId", foreignField: "_id", as: "sourceMessage" } },
    { $unwind: "$sourceMessage" },
    { $match: {
      "sourceMessage.userId": input.userId,
      "sourceMessage.direction": "inbound",
      "sourceMessage.createdAt": { $gte: input.eligibleSince },
    } },
    { $sort: { _id: 1 } },
    { $limit: Math.max(1, Math.min(100, Math.floor(input.limit) || 1)) },
    { $project: {
      _id: 1, userId: 1, messageId: 1, contentHash: 1, intent: 1, summary: 1,
      requestedAction: 1, entities: 1, embeddingAttempts: 1,
    } },
  ]
}

export async function processInboxEmbeddingCandidates<T extends PendingInboxEmbedding, V extends { vector: number[]; model: string; dimensions: number }>(input: {
  candidates: T[]
  expectedModel: string
  expectedDimensions: number
  createEmbeddings: (texts: string[], onFailure: (reason: string) => void) => Promise<Array<V | null>>
  claim: (candidate: T) => Promise<(T & { leaseId: string }) | null>
  complete: (claimed: T & { leaseId: string }, vector: V) => Promise<boolean>
  fail: (claimed: T & { leaseId: string }, reason: string) => Promise<void>
}) {
  const claimed: Array<T & { leaseId: string }> = []
  for (const candidate of input.candidates) {
    const row = await input.claim(candidate)
    if (row) claimed.push(row)
  }
  if (!claimed.length) return { attempted: 0, completed: 0, failed: 0, skipped: input.candidates.length }
  let providerFailure = "voyage_embedding_unavailable"
  let vectors: Array<V | null> = []
  try {
    vectors = await input.createEmbeddings(claimed.map(inboxEmbeddingText), (reason) => {
      providerFailure = String(reason || "voyage_embedding_unavailable").slice(0, 100)
    })
  } catch (error: any) {
    providerFailure = String(error?.code || error?.name || "voyage_embedding_unavailable").replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 100)
  }
  let completed = 0
  let failed = 0
  for (let index = 0; index < claimed.length; index += 1) {
    const row = claimed[index]
    const vector = vectors[index]
    const valid = vector && vector.model === input.expectedModel && vector.dimensions === input.expectedDimensions && vector.vector.length === input.expectedDimensions
    if (valid) {
      if (await input.complete(row, vector)) completed += 1
      else failed += 1
    } else {
      const reason = !vector
        ? providerFailure
        : vector.model !== input.expectedModel
          ? "voyage_embedding_model_mismatch"
          : "voyage_embedding_dimensions_mismatch"
      await input.fail(row, reason)
      failed += 1
    }
  }
  return { attempted: claimed.length, completed, failed, skipped: input.candidates.length - claimed.length }
}

export function buildInboxEmbeddingMetricsPipeline(input: { userId: unknown; eligibleSince: Date; analysisVersion: string; model: string; dimensions: number; messageCollection: string }) {
  return [
    { $match: { userId: input.userId, analysisVersion: input.analysisVersion, provider: { $ne: "pending" } } },
    { $lookup: { from: input.messageCollection, localField: "messageId", foreignField: "_id", as: "sourceMessage" } },
    { $unwind: "$sourceMessage" },
    { $match: { "sourceMessage.userId": input.userId, "sourceMessage.direction": "inbound", "sourceMessage.createdAt": { $gte: input.eligibleSince } } },
    { $project: {
      messageId: 1,
      analyzedAt: 1,
      isComplete: { $and: [
        { $isArray: "$embedding" },
        { $eq: [{ $cond: [{ $isArray: "$embedding" }, { $size: "$embedding" }, 0] }, input.dimensions] },
        { $eq: ["$embeddingModel", input.model] },
        { $eq: ["$embeddingDimensions", input.dimensions] },
      ] },
      embeddingStatus: { $ifNull: ["$embeddingStatus", "pending"] },
    } },
    { $sort: { messageId: 1, analyzedAt: -1, _id: -1 } },
    { $group: { _id: "$messageId", isComplete: { $first: "$isComplete" }, embeddingStatus: { $first: "$embeddingStatus" } } },
    { $group: {
      _id: null,
      completed: { $sum: { $cond: ["$isComplete", 1, 0] } },
      failed: { $sum: { $cond: [{ $and: [{ $not: ["$isComplete"] }, { $eq: ["$embeddingStatus", "failed"] }] }, 1, 0] } },
      pending: { $sum: { $cond: [{ $and: [{ $not: ["$isComplete"] }, { $ne: ["$embeddingStatus", "failed"] }] }, 1, 0] } },
    } },
  ]
}
