import { Request, Response } from "express"
import mongoose from "mongoose"
import { Conversation } from "../models/conversation.js"
import { InboxCategory } from "../models/inboxCategory.js"
import { Message } from "../models/message.js"
import { AiTeamConversation } from "../models/aiTeamConversation.js"
import { TalentPeerConversation } from "../models/talentPeerConversation.js"
import { Brand } from "../models/brand.js"
import { BusinessMailbox } from "../models/businessMailbox.js"
import { BusinessWorkspace } from "../models/businessWorkspace.js"
import { getMailer } from "../services/mailer/index.js"
import { User, hasFollowups } from "../models/user.js"
import { getCachedInboxSummary, invalidateInboxSummary, type InboxSummaryScope } from "../services/inboxSummary.js"
import { fillCreatorSignatureVariables, injectOpenPixel, newTrackingId, startCustomEmail } from "../services/outreach.js"
import { getQuotaPeriodKey } from "../lib/quotaPeriod.js"
import { assertEmailQuotaAvailable } from "../services/emailQuotaUsage.js"
import { uploadAttachment, openDownloadStream, getAttachmentInfo } from "../services/attachmentStorage.js"
import { notifyUsageThresholdAlerts } from "../services/webPush.js"
import { getPublicApiBaseUrl } from "../services/publicApiUrl.js"
import { isBusinessFeatureEnabled } from "../middleware/requireBusinessFeature.js"
import { deliverInternalEmail, isPlatformEmailAddress } from "../services/internalEmail.js"
import { outboundMessageActorFields } from "../services/emailContext.js"
import { getAiTeamCollabIdentity } from "../services/aiTeamCatalog.js"
function getUserId(req: Request): string {
  return String((req as any).user?._id || "")
}

function brandImageUrl(brandId: string, hasImage: boolean): string | null {
  return hasImage ? `/brands/${brandId}/image/file` : null
}

async function getBusinessSenderProfiles(emails: Array<unknown>) {
  const normalized = [...new Set(emails.map((email) => String(email || "").trim().toLowerCase()).filter(Boolean))]
  if (!isBusinessFeatureEnabled() || !normalized.length) return new Map<string, { name: string; logoUrl: string | null }>()
  const mailboxes = await BusinessMailbox.find({ address: { $in: normalized } }).select({ address: 1, workspaceId: 1 }).lean()
  if (!mailboxes.length) return new Map<string, { name: string; logoUrl: string | null }>()
  const workspaceIds = [...new Set(mailboxes.map((mailbox: any) => String(mailbox.workspaceId)))]
  const workspaces = await BusinessWorkspace.find({ _id: { $in: workspaceIds }, status: "active" })
    .select({ name: 1, hasLogo: 1, logoUrl: 1, updatedAt: 1 }).lean()
  const workspaceMap = new Map(workspaces.map((workspace: any) => [String(workspace._id), workspace]))
  const result = new Map<string, { name: string; logoUrl: string | null }>()
  for (const mailbox of mailboxes as any[]) {
    const workspace = workspaceMap.get(String(mailbox.workspaceId)) as any
    if (!workspace) continue
    const logoUrl = workspace.hasLogo
      ? `/business/public/workspaces/${workspace._id}/logo?v=${encodeURIComponent(String(workspace.updatedAt?.getTime?.() || Date.now()))}`
      : /^https:\/\//i.test(String(workspace.logoUrl || "")) ? String(workspace.logoUrl) : null
    result.set(String(mailbox.address).toLowerCase(), { name: String(workspace.name || "Business"), logoUrl })
  }
  return result
}

/**
 * Tira o pixel de open-tracking do HTML antes de servir pro próprio creator.
 * Sem isso, toda vez que o user abre seu próprio email no inbox o browser
 * dele dispara o pixel e infla o openCount — fingindo que a brand abriu.
 * Mesma lógica do admin.controller.ts.
 */
function stripTrackingPixel(html: string): string {
  if (!html) return html
  return html.replace(/<img\b[^>]*\/t\/open\.gif[^>]*>/gi, "")
}

/**
 * GET /inbox/conversations
 * Query: ?status=archived&excludeArchived=true&limit=50&page=1&before=<ISO-date>&beforeId=<id>
 */
export async function listConversationsHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const status = typeof req.query.status === "string" ? req.query.status : null
  const trash  = String(req.query.trash || "") === "true"
  const limit  = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200)
  const page = Math.max(1, Math.floor(Number(req.query.page) || 1))
  const skip = (page - 1) * limit
  const before = typeof req.query.before === "string" ? new Date(req.query.before) : null
  const beforeId = typeof req.query.beforeId === "string" && mongoose.isValidObjectId(req.query.beforeId)
    ? new mongoose.Types.ObjectId(req.query.beforeId)
    : null
  const includeTotalUnread = String(req.query.includeTotalUnread || "true") !== "false"
  const dateFrom = typeof req.query.dateFrom === "string" ? new Date(req.query.dateFrom) : null
  const dateTo = typeof req.query.dateTo === "string" ? new Date(req.query.dateTo) : null
  const sender = typeof req.query.sender === "string" ? req.query.sender.trim() : ""
  const direction = req.query.direction === "inbound" || req.query.direction === "outbound"
    ? req.query.direction
    : null
  const excludeArchived = String(req.query.excludeArchived || "") === "true"
  const sortBy = ["oldest", "unread", "most_replies"].includes(String(req.query.sortBy))
    ? String(req.query.sortBy)
    : "newest"
  let searchText = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 160) : ""
  let searchSender = ""
  const searchFromMatch = searchText.toLowerCase().match(/(?:^|\s)from:(\S+)/)
  if (searchFromMatch) {
    searchSender = searchFromMatch[1]
    searchText = searchText.replace(/(?:^|\s)from:\S+/gi, " ").replace(/\s+/g, " ").trim()
  }
  const unreadOnly = String(req.query.unreadOnly || "") === "true"
  const attachmentsOnly = String(req.query.attachmentsOnly || "") === "true"
  const followupOnly = String(req.query.followupOnly || "") === "true"
  const coldOnly = String(req.query.coldOnly || "") === "true"
  const categoryId = typeof req.query.categoryId === "string" && mongoose.isValidObjectId(req.query.categoryId)
    ? req.query.categoryId
    : null

  const q: any = { userId, talentManagerPrivate: { $ne: true } }
  // Trash: só convs com deletedAt setado. Caso contrário, exclui as trash.
  if (trash) {
    q.deletedAt = { $ne: null }
  } else {
    q.deletedAt = null
    if (status) q.status = status
    else if (excludeArchived) q.status = { $ne: "archived" }
  }
  if (categoryId) q.categoryId = new mongoose.Types.ObjectId(categoryId)
  const dateBounds: Record<string, Date> = {}
  if (dateFrom && !isNaN(dateFrom.getTime())) dateBounds.$gte = dateFrom
  if (dateTo && !isNaN(dateTo.getTime())) dateBounds.$lte = dateTo
  // Narrow cold-filter pages to older conversations on the server.
  if (coldOnly) {
    const coldBefore = new Date(Date.now() - 14 * 86_400_000)
    if (!dateBounds.$lte || coldBefore < dateBounds.$lte) dateBounds.$lte = coldBefore
  }
  if (Object.keys(dateBounds).length) q.lastMessageAt = dateBounds
  const senderTerms = [sender, searchSender].map(value => value.trim()).filter(Boolean)
  if (senderTerms.length === 1) {
    const escapedSender = senderTerms[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    q.brandEmail = { $regex: escapedSender, $options: "i" }
  } else if (senderTerms.length > 1) {
    q.$and = [...(q.$and || []), ...senderTerms.map(value => ({
      brandEmail: { $regex: value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" },
    }))]
  }
  if (unreadOnly) q.unreadCount = { $gt: 0 }
  if (attachmentsOnly) q.hasAttachments = true
  if (followupOnly) q.$and = [...(q.$and || []), { $or: [{ followupIndex: { $gt: 0 } }, { nextFollowupAt: { $ne: null } }] }]
  if (before && !isNaN(before.getTime())) {
    q.$or = beforeId
      ? [
          { lastMessageAt: { $lt: before } },
          { lastMessageAt: before, _id: { $lt: beforeId } },
        ]
      : [{ lastMessageAt: { $lt: before } }]
  }

  const sort: Record<string, 1 | -1> = sortBy === "oldest"
    ? { lastMessageAt: 1, _id: 1 }
    : sortBy === "unread"
      ? { unreadCount: -1, lastMessageAt: -1, _id: -1 }
      : sortBy === "most_replies"
        ? { followupIndex: -1, lastMessageAt: -1, _id: -1 }
        : { lastMessageAt: -1, _id: -1 }

  let convs: any[]
  let total: number
  if (searchText || direction || coldOnly) {
    const pipeline: any[] = [
      // Mongoose does not cast filters passed to aggregate pipelines.
      { $match: { ...q, userId: new mongoose.Types.ObjectId(userId) } },
      {
        $lookup: {
          from: Message.collection.name,
          let: { conversationId: "$_id" },
          pipeline: [
            { $match: { $expr: { $eq: ["$conversationId", "$$conversationId"] } } },
            { $sort: { createdAt: -1, _id: -1 } },
            { $limit: 1 },
            { $project: { direction: 1, text: 1 } },
          ],
          as: "latestMessage",
        },
      },
      {
        $addFields: {
          lastDirection: { $arrayElemAt: ["$latestMessage.direction", 0] },
          lastPreview: { $arrayElemAt: ["$latestMessage.text", 0] },
        },
      },
    ]
    if (searchText) {
      const escapedSearch = searchText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      const searchRegex = { $regex: escapedSearch, $options: "i" }
      pipeline.push(
        {
          $lookup: {
            from: Brand.collection.name,
            let: { brandId: "$brandId" },
            pipeline: [
              { $match: { $expr: { $eq: ["$_id", "$$brandId"] } } },
              { $project: { name: 1 } },
            ],
            as: "brandSearch",
          },
        },
        { $addFields: { brandName: { $arrayElemAt: ["$brandSearch.name", 0] } } },
        {
          $lookup: {
            from: BusinessMailbox.collection.name,
            let: { mailboxAddress: "$brandEmail" },
            pipeline: [
              { $match: { $expr: { $eq: ["$address", "$$mailboxAddress"] } } },
              { $project: { workspaceId: 1 } },
              { $limit: 1 },
            ],
            as: "businessMailboxSearch",
          },
        },
        {
          $lookup: {
            from: BusinessWorkspace.collection.name,
            let: { workspaceId: { $arrayElemAt: ["$businessMailboxSearch.workspaceId", 0] } },
            pipeline: [
              { $match: { $expr: { $and: [
                { $eq: ["$_id", "$$workspaceId"] },
                { $eq: ["$status", "active"] },
              ] } } },
              { $project: { name: 1 } },
              { $limit: 1 },
            ],
            as: "businessWorkspaceSearch",
          },
        },
        { $addFields: { businessName: { $arrayElemAt: ["$businessWorkspaceSearch.name", 0] } } },
        { $match: { $or: [
          { brandName: searchRegex },
          { businessName: searchRegex },
          { brandEmail: searchRegex },
          { subject: searchRegex },
          { lastPreview: searchRegex },
        ] } },
      )
    }
    if (direction) pipeline.push({ $match: { lastDirection: direction } })
    if (coldOnly) pipeline.push({ $match: { lastDirection: { $ne: "inbound" } } })
    pipeline.push(
      { $sort: sort },
      {
        $facet: {
          rows: [{ $skip: skip }, { $limit: limit }],
          totals: [{ $count: "value" }],
        },
      },
    )
    const [result] = await Conversation.aggregate(pipeline)
    convs = result?.rows || []
    total = result?.totals?.[0]?.value || 0
  } else {
    const [pageRows, count] = await Promise.all([
      Conversation.find(q).sort(sort).skip(skip).limit(limit).lean(),
      Conversation.countDocuments(q),
    ])
    convs = pageRows
    total = count
  }
  const hasMore = skip + convs.length < total

  // Fetch brands em batch — pula convs sem brandId (inbound de sender desconhecido)
  const brandIds = Array.from(new Set(convs.map(c => c.brandId ? String(c.brandId) : null).filter(Boolean)))
  const brands = brandIds.length > 0
    ? await Brand.find({ _id: { $in: brandIds } }).select({ name: 1, imageData: 1 }).lean()
    : []
  const brandMap = new Map(brands.map(b => [String(b._id), b]))
  const businessSenderMap = await getBusinessSenderProfiles(convs.map((conversation) => conversation.brandEmail))

  // Enrich the page with indexed lookups capped at one message per thread. The
  // former Promise.all(convs.map(findOne)) pattern issued up to 3*N database
  // commands for every inbox page (300 commands for 100 rows), which overloaded
  // shared Atlas tiers on high-volume accounts. Starting from the already
  // paged conversation IDs keeps this work bounded by the visible page.
  const conversationIds = convs.map((conversation) => conversation._id)
  const inboxEnrichment = conversationIds.length
    ? await Conversation.aggregate([
        { $match: { _id: { $in: conversationIds } } },
        {
          $lookup: {
            from: Message.collection.name,
            let: { conversationId: "$_id" },
            pipeline: [
              { $match: { $expr: { $eq: ["$conversationId", "$$conversationId"] } } },
              { $sort: { createdAt: -1, _id: -1 } },
              { $limit: 1 },
              { $project: { direction: 1, subject: 1, text: 1, createdAt: 1 } },
            ],
            as: "latestMessage",
          },
        },
        {
          $lookup: {
            from: Message.collection.name,
            let: { conversationId: "$_id" },
            pipeline: [
              { $match: { $expr: { $eq: ["$conversationId", "$$conversationId"] }, direction: "outbound", firstActionableOpenAt: { $ne: null } } },
              { $sort: { firstActionableOpenAt: -1, _id: -1 } },
              { $limit: 1 },
              { $project: { firstActionableOpenAt: 1 } },
            ],
            as: "lastActionableOutbound",
          },
        },
        {
          $lookup: {
            from: Message.collection.name,
            let: { conversationId: "$_id" },
            pipeline: [
              { $match: { $expr: { $eq: ["$conversationId", "$$conversationId"] }, direction: "outbound", $or: [{ firstOpenAt: { $ne: null } }, { "openEvents.0": { $exists: true } }] } },
              { $sort: { firstOpenAt: -1, createdAt: -1 } },
              { $limit: 1 },
              { $project: { firstOpenAt: 1, openSignalCount: 1, openEvents: 1 } },
            ],
            as: "lastOpenSignal",
          },
        },
        {
          $project: {
            latestMessage: { $arrayElemAt: ["$latestMessage", 0] },
            lastActionableOutbound: { $arrayElemAt: ["$lastActionableOutbound", 0] },
            lastOpenSignal: { $arrayElemAt: ["$lastOpenSignal", 0] },
          },
        },
      ])
    : []
  const enrichmentMap = new Map(inboxEnrichment.map((row: any) => [String(row._id), row]))

  const items = convs.map((c) => {
    const brand = brandMap.get(String(c.brandId)) as any
    const businessSender = businessSenderMap.get(String(c.brandEmail || "").toLowerCase())
    const enrichment = enrichmentMap.get(String(c._id)) as any
    const last = enrichment?.latestMessage
    const lastActionable = enrichment?.lastActionableOutbound
    const lastSignal = enrichment?.lastOpenSignal
    const latestOpenEvent = Array.isArray(lastSignal?.openEvents) ? lastSignal.openEvents[lastSignal.openEvents.length - 1] : null
    return {
      id:             String(c._id),
      brandId:        c.brandId ? String(c.brandId) : null,
      brandName:      brand?.name || businessSender?.name || c.brandEmail || "Unknown sender",
      brandImageUrl:  businessSender?.logoUrl || (c.brandId ? brandImageUrl(String(c.brandId), !!brand?.imageData) : null),
      brandEmail:     c.brandEmail || null,
      subject:        c.subject,
      status:         c.status,
      unreadCount:    c.unreadCount,
      lastMessageAt:  c.lastMessageAt,
      lastDirection:  last?.direction || null,
      lastPreview:    (last?.text || "").slice(0, 140),
      followupIndex:  c.followupIndex || 0,
      followupMax:    c.followupMax   || 0,
      nextFollowupAt: c.nextFollowupAt || null,
      deletedAt:      c.deletedAt || null,
      // Pixels are signals, not proof of reading. Keep unfiltered fetches
      // separate from signals that passed the automation heuristics.
      lastOutboundOpenedAt: lastActionable?.firstActionableOpenAt || null,
      lastOutboundOpenSignalAt: lastSignal?.firstOpenAt || latestOpenEvent?.at || null,
      lastOutboundOpenClassification: latestOpenEvent?.classification || (lastSignal?.firstOpenAt ? "unverified" : "none"),
      lastOutboundOpenCount: Number(lastSignal?.openSignalCount ?? lastSignal?.openEvents?.length ?? 0),
      hasAttachments:        !!c.hasAttachments,
      categoryId:            c.categoryId ? String(c.categoryId) : null,
    }
  })

  const unreadTotal = includeTotalUnread
    ? await Conversation.aggregate([
        // Keep Home's badge in the same scope as the active Inbox summary:
        // exclude deleted threads and manager-private conversations as well.
        { $match: { userId: new mongoose.Types.ObjectId(userId), talentManagerPrivate: { $ne: true }, deletedAt: null, status: { $ne: "archived" } } },
        { $group: { _id: null, sum: { $sum: "$unreadCount" } } },
      ])
    : []

  return res.json({
    items,
    total,
    hasMore,
    nextCursor: hasMore && convs.length > 0
      ? { before: convs[convs.length - 1].lastMessageAt, beforeId: String(convs[convs.length - 1]._id) }
      : null,
    totalUnread: unreadTotal[0]?.sum || 0,
  })
}

export async function getInboxSummaryHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const scope = req.query.scope === "archived" || req.query.scope === "trash" ? req.query.scope : "active"
  const result = await getCachedInboxSummary(userId, scope as InboxSummaryScope, String(req.query.refresh || "") === "true")
  return res.json(result)
}

/**
 * GET /inbox/notifications?after=<ISO timestamp>
 * Minimal, authenticated feed used by the in-app desktop toast layer. It only
 * returns newly received messages and never includes addresses or message text.
 */
export async function listInAppInboxNotificationsHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!mongoose.isValidObjectId(userId)) return res.status(401).json({ error: "unauthorized" })

  const now = Date.now()
  const requestedAfter = typeof req.query.after === "string" ? new Date(req.query.after) : null
  const after = requestedAfter && Number.isFinite(requestedAfter.getTime())
    ? new Date(Math.max(now - 24 * 60 * 60 * 1000, Math.min(now, requestedAfter.getTime())))
    : new Date(now)
  const userObjectId = new mongoose.Types.ObjectId(userId)

  try {
    const messages: any[] = await Message.find({
      userId: userObjectId,
      talentManagerPrivate: { $ne: true },
      direction: "inbound",
      createdAt: { $gt: after },
    })
      .sort({ createdAt: 1, _id: 1 })
      .limit(30)
      .select({ _id: 1, conversationId: 1, fromName: 1, createdAt: 1 })
      .lean()

    const conversations: any[] = messages.length ? await Conversation.find({
      _id: { $in: messages.map((message) => message.conversationId) },
      userId: userObjectId,
      deletedAt: null,
      talentManagerPrivate: { $ne: true },
    })
      .select({ _id: 1, brandId: 1 })
      .lean() : []
    const conversationById = new Map(conversations.map((conversation) => [String(conversation._id), conversation]))
    const brandIds = [...new Set(conversations.map((conversation) => String(conversation.brandId || "")).filter(mongoose.isValidObjectId))]
    const brands: any[] = brandIds.length
      ? await Brand.find({ _id: { $in: brandIds } }).select({ name: 1 }).lean()
      : []
    const brandById = new Map(brands.map((brand) => [String(brand._id), String(brand.name || "").trim()]))

    const inboxNotifications = messages.flatMap((message) => {
      const conversationId = String(message.conversationId)
      const conversation = conversationById.get(conversationId)
      if (!conversation) return []

      const brandName = String(brandById.get(String(conversation.brandId || "")) || "").trim()
      const senderName = String(message.fromName || "").trim().split(/\s+/)[0] || ""
      const safeTitle = brandName && !brandName.includes("@")
        ? brandName
        : senderName && !senderName.includes("@") ? senderName : "New message"

      return [{
        id: String(message._id),
        title: safeTitle.slice(0, 70),
        body: "A new message is waiting in your inbox.",
        url: `/inbox?conv=${encodeURIComponent(conversationId)}`,
        createdAt: message.createdAt,
      }]
    })

    const agentMessages: any[] = await AiTeamConversation.aggregate([
      { $match: { userId: userObjectId, "messages.role": "assistant", "messages.createdAt": { $gt: after } } },
      { $unwind: "$messages" },
      { $match: { "messages.role": "assistant", "messages.createdAt": { $gt: after } } },
      { $sort: { "messages.createdAt": 1, "messages._id": 1 } },
      { $limit: 30 },
      { $project: { _id: 1, title: 1, collabId: 1, messageId: "$messages._id", content: "$messages.content", createdAt: "$messages.createdAt" } },
    ])
    const collabNotifications = agentMessages.map((message) => {
      const identity = getAiTeamCollabIdentity(String(message.collabId || ""))
      const title = identity?.name || "Hub"
      return {
        id: `collab:${String(message._id)}:${String(message.messageId)}`,
        title: `${title} sent an update`.slice(0, 70),
        body: String(message.content || "A new update is waiting in your Collabs chat.").replace(/\s+/g, " ").trim().slice(0, 180),
        url: `/collabs?chatConversationId=${encodeURIComponent(String(message._id))}`,
        createdAt: message.createdAt,
      }
    })

    const talentMessages: any[] = await TalentPeerConversation.aggregate([
      { $match: { $or: [{ managerUserId: userObjectId }, { creatorUserId: userObjectId }], "messages.senderUserId": { $ne: userObjectId }, "messages.createdAt": { $gt: after } } },
      { $unwind: "$messages" },
      { $match: { "messages.senderUserId": { $ne: userObjectId }, "messages.createdAt": { $gt: after } } },
      { $sort: { "messages.createdAt": 1, "messages._id": 1 } },
      { $limit: 20 },
      { $project: { _id: 1, messageId: "$messages._id", senderUserId: "$messages.senderUserId", content: "$messages.content", createdAt: "$messages.createdAt" } },
    ])
    const talentSenderIds = [...new Set(talentMessages.map((message) => String(message.senderUserId)))]
    const talentSenders: any[] = talentSenderIds.length ? await User.find({ _id: { $in: talentSenderIds } }).select({ firstName: 1, lastName: 1, name: 1 }).lean() : []
    const talentSenderNames = new Map(talentSenders.map((sender) => [String(sender._id), [sender.firstName, sender.lastName].filter(Boolean).join(" ").trim() || sender.name || "Talent partner"]))
    const talentChatNotifications = talentMessages.map((message) => ({
      id: `talent-chat:${String(message._id)}:${String(message.messageId)}`,
      title: `${talentSenderNames.get(String(message.senderUserId)) || "Talent partner"} sent you a message`.slice(0, 70),
      body: String(message.content || "A new message is waiting in your Talent chat.").replace(/\s+/g, " ").trim().slice(0, 180),
      url: "/talent?openTalentChat=1",
      createdAt: message.createdAt,
    }))

    const notifications = [...inboxNotifications, ...collabNotifications, ...talentChatNotifications]
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      .slice(-30)
    return res.json({ notifications })
  } catch (error) {
    console.error("[inbox] in-app notification lookup failed:", error)
    return res.status(500).json({ error: "could_not_load_inbox_notifications" })
  }
}

/**
 * GET /inbox/conversations/:id
 */
export async function getConversationHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  let convId: mongoose.Types.ObjectId
  try { convId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  const privateManagerId = String((req as any).talentActorUserId || "")
  const privateAccess = privateManagerId && mongoose.isValidObjectId(privateManagerId)
    ? { $or: [
        { talentManagerPrivate: { $ne: true } },
        { talentManagerPrivate: true, talentManagerUserId: new mongoose.Types.ObjectId(privateManagerId) },
      ] }
    : { talentManagerPrivate: { $ne: true } }
  const conv = await Conversation.findOne({ _id: convId, userId, ...privateAccess }).lean()
  if (!conv) return res.status(404).json({ error: "not_found" })

  const brand = conv.brandId
    ? await Brand.findById(conv.brandId).select({ name: 1, imageData: 1, tags: 1 }).lean() as any
    : null
  const businessSender = (await getBusinessSenderProfiles([conv.brandEmail])).get(String(conv.brandEmail || "").toLowerCase())

  const messages = await Message.find({ conversationId: conv._id })
    .sort({ createdAt: 1 })
    .select({ providerEvents: 0 }) // payload pesado, omite na lista
    .lean()

  // Lê isFollowup direto do doc (setado pelo scheduler). Reply manual NÃO é follow-up.
  const enriched = messages.map((m: any) => {
    const isFollowup = m.direction === "outbound" && !!m.isFollowup
    const followupIndex: number | null = isFollowup ? (m.followupIndex || null) : null
    return {
      id:           String(m._id),
      direction:    m.direction,
      fromName:     m.fromName,
      // fromAddress: ocultamos no inbound (é o email real da marca);
      // exposto só pra outbound (que é o sender do creator).
      fromAddress:  m.direction === "outbound" ? m.fromAddress : null,
      subject:      m.subject,
      html:         m.direction === "outbound" ? stripTrackingPixel(m.html || "") : (m.html || ""),
      text:         m.text,
      status:       m.status,
      createdAt:    m.createdAt,
      // Activity-style metadata
      isFollowup,
      followupIndex,
      firstOpenAt:  m.firstOpenAt || null,
      firstActionableOpenAt: m.firstActionableOpenAt || null,
      openCount:    Number(m.openSignalCount ?? (Array.isArray(m.openEvents) ? m.openEvents.length : 0)),
      openSignalClassification: Array.isArray(m.openEvents) && m.openEvents.length
        ? m.openEvents[m.openEvents.length - 1].classification || "unverified"
        : m.firstOpenAt ? "unverified" : "none",
      error:        m.error || null,
      attachments:  Array.isArray(m.attachments) ? m.attachments.map((a: any, idx: number) => ({
        idx,
        filename:    a.filename,
        size:        a.size || 0,
        contentType: a.contentType || "",
        downloadable: !!a.gridfsId,
      })) : [],
    }
  })

  return res.json({
    conversation: {
      id:                String(conv._id),
      brandId:           conv.brandId ? String(conv.brandId) : null,
      categoryId:        conv.categoryId ? String(conv.categoryId) : null,
      brandName:         brand?.name || businessSender?.name || conv.brandEmail || "Unknown sender",
      brandImageUrl:     businessSender?.logoUrl || (conv.brandId ? brandImageUrl(String(conv.brandId), !!brand?.imageData) : null),
      brandTags:         brand?.tags || [],
      brandEmail:        conv.brandEmail || null,
      subject:           conv.subject,
      status:            conv.status,
      unreadCount:       conv.unreadCount,
      lastMessageAt:     conv.lastMessageAt,
      // Follow-up state
      followupIndex:     conv.followupIndex || 0,
      followupMax:       conv.followupMax   || 0,
      followupDelayDays: conv.followupDelayDays || null,
      stopReason:        conv.stopReason || null,
      nextFollowupAt:    conv.nextFollowupAt || null,
    },
    messages: enriched,
  })
}

/**
 * POST /inbox/conversations/:id/read
 */
export async function markReadHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  let convId: mongoose.Types.ObjectId
  try { convId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  const r = await Conversation.updateOne(
    { _id: convId, userId, talentManagerPrivate: { $ne: true } },
    { $set: { unreadCount: 0 } },
  )
  if (r.matchedCount === 0) return res.status(404).json({ error: "not_found" })
  await invalidateInboxSummary(userId)
  return res.json({ ok: true })
}

/**
 * POST /inbox/conversations/:id/archive
 * Body: { archived: boolean }
 */
export async function archiveConversationHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  let convId: mongoose.Types.ObjectId
  try { convId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  const archived = req.body?.archived === true
  const next = archived ? "archived" : "open"

  const r = await Conversation.updateOne(
    { _id: convId, userId, talentManagerPrivate: { $ne: true } },
    { $set: { status: next } },
  )
  if (r.matchedCount === 0) return res.status(404).json({ error: "not_found" })
  await invalidateInboxSummary(userId)
  return res.json({ ok: true, status: next })
}

export async function listInboxCategoriesHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const categories = await InboxCategory.find({ userId }).sort({ createdAt: 1, _id: 1 }).lean()
  return res.json({ categories: categories.map(category => ({ id: String(category._id), name: category.name, color: category.color || "#5e51a8", icon: category.icon || "tag" })) })
}

const INBOX_CATEGORY_COLORS = ["#5e51a8", "#bf2d99", "#168a63", "#d97706", "#2563eb", "#dc2626", "#0891b2", "#7c3aed"]
const INBOX_CATEGORY_ICONS = ["tag", "calendar", "gift", "briefcase"]

function readInboxCategoryStyle(body: any) {
  return {
    color: INBOX_CATEGORY_COLORS.includes(body?.color) ? body.color : INBOX_CATEGORY_COLORS[0],
    icon: INBOX_CATEGORY_ICONS.includes(body?.icon) ? body.icon : INBOX_CATEGORY_ICONS[0],
  }
}

export async function createInboxCategoryHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const name = typeof req.body?.name === "string" ? req.body.name.trim().replace(/\s+/g, " ") : ""
  const { color, icon } = readInboxCategoryStyle(req.body)
  if (!name || name.length > 40) return res.status(400).json({ error: "invalid_category_name" })
  const normalizedName = name.toLocaleLowerCase()
  const existing = await InboxCategory.findOne({ userId, normalizedName }).lean()
  if (existing) return res.status(409).json({ error: "category_already_exists" })
  try {
    const category = await InboxCategory.create({ userId, name, normalizedName, color, icon })
    return res.status(201).json({ category: { id: String(category._id), name: category.name, color: category.color, icon: category.icon } })
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "category_already_exists" })
    throw error
  }
}

export async function updateInboxCategoryHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "invalid_id" })
  const name = typeof req.body?.name === "string" ? req.body.name.trim().replace(/\s+/g, " ") : ""
  if (!name || name.length > 40) return res.status(400).json({ error: "invalid_category_name" })
  const normalizedName = name.toLocaleLowerCase()
  const existing = await InboxCategory.findOne({ userId, normalizedName, _id: { $ne: req.params.id } }).lean()
  if (existing) return res.status(409).json({ error: "category_already_exists" })
  const { color, icon } = readInboxCategoryStyle(req.body)
  try {
    const category = await InboxCategory.findOneAndUpdate(
      { _id: req.params.id, userId },
      { $set: { name, normalizedName, color, icon } },
      { new: true, runValidators: true },
    ).lean()
    if (!category) return res.status(404).json({ error: "not_found" })
    return res.json({ category: { id: String(category._id), name: category.name, color: category.color, icon: category.icon || "tag" } })
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "category_already_exists" })
    throw error
  }
}

export async function deleteInboxCategoryHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "invalid_id" })
  const category = await InboxCategory.findOneAndDelete({ _id: req.params.id, userId })
  if (!category) return res.status(404).json({ error: "not_found" })
  await Conversation.updateMany({ userId, categoryId: category._id }, {
    $set: { categoryId: null },
    $unset: { managerAutoCategorizedMessageId: 1, managerAutoCategorizedCategoryId: 1, managerAutoCategoryNeedsReview: 1 },
  })
  return res.json({ ok: true })
}

export async function setConversationCategoryHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "invalid_id" })
  const rawCategoryId = req.body?.categoryId
  if (rawCategoryId !== null && (typeof rawCategoryId !== "string" || !mongoose.isValidObjectId(rawCategoryId))) {
    return res.status(400).json({ error: "invalid_category_id" })
  }
  if (rawCategoryId) {
    const categoryExists = await InboxCategory.exists({ _id: rawCategoryId, userId })
    if (!categoryExists) return res.status(404).json({ error: "category_not_found" })
  }
  const result = await Conversation.updateOne(
    { _id: req.params.id, userId, deletedAt: null, talentManagerPrivate: { $ne: true } },
    {
      $set: { categoryId: rawCategoryId ? new mongoose.Types.ObjectId(rawCategoryId) : null },
      $unset: { managerAutoCategorizedMessageId: 1, managerAutoCategorizedCategoryId: 1, managerAutoCategoryNeedsReview: 1 },
    },
  )
  if (result.matchedCount === 0) return res.status(404).json({ error: "not_found" })
  return res.json({ ok: true, categoryId: rawCategoryId || null })
}

export async function bulkConversationsHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const ids = req.body?.ids
  const action = req.body?.action
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || !ids.every((id: unknown) => typeof id === "string" && mongoose.isValidObjectId(id))) {
    return res.status(400).json({ error: "invalid_ids" })
  }
  let update: any
  if (action === "archive") {
    update = { $set: { status: "archived" } }
  } else if (action === "trash") {
    update = { $set: { deletedAt: new Date(), nextFollowupAt: null } }
  } else if (action === "category") {
    const rawCategoryId = req.body?.categoryId
    if (rawCategoryId !== null && (typeof rawCategoryId !== "string" || !mongoose.isValidObjectId(rawCategoryId))) {
      return res.status(400).json({ error: "invalid_category_id" })
    }
    if (rawCategoryId) {
      const categoryExists = await InboxCategory.exists({ _id: rawCategoryId, userId })
      if (!categoryExists) return res.status(404).json({ error: "category_not_found" })
    }
    update = {
      $set: { categoryId: rawCategoryId ? new mongoose.Types.ObjectId(rawCategoryId) : null },
      $unset: { managerAutoCategorizedMessageId: 1, managerAutoCategorizedCategoryId: 1, managerAutoCategoryNeedsReview: 1 },
    }
  } else {
    return res.status(400).json({ error: "invalid_action" })
  }
  const result = await Conversation.updateMany(
    { userId, _id: { $in: ids }, deletedAt: null, talentManagerPrivate: { $ne: true } },
    update,
  )
  await invalidateInboxSummary(userId)
  return res.json({ ok: true, modifiedCount: result.modifiedCount })
}

export const TRASH_TTL_DAYS = 15

/**
 * POST /inbox/conversations/:id/trash
 * Soft-delete: marca a conversa pra ser purgada em 15 dias.
 */
export async function trashConversationHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  let convId: mongoose.Types.ObjectId
  try { convId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }
  const r = await Conversation.updateOne(
    { _id: convId, userId, deletedAt: null, talentManagerPrivate: { $ne: true } },
    { $set: { deletedAt: new Date(), nextFollowupAt: null } },
  )
  if (r.matchedCount === 0) return res.status(404).json({ error: "not_found_or_already_trashed" })
  await invalidateInboxSummary(userId)
  return res.json({ ok: true })
}

/**
 * POST /inbox/conversations/:id/restore
 * Restaura conversa do trash (zera deletedAt).
 */
export async function restoreConversationHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  let convId: mongoose.Types.ObjectId
  try { convId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }
  const r = await Conversation.updateOne(
    { _id: convId, userId, deletedAt: { $ne: null }, talentManagerPrivate: { $ne: true } },
    { $set: { deletedAt: null } },
  )
  if (r.matchedCount === 0) return res.status(404).json({ error: "not_in_trash" })
  await invalidateInboxSummary(userId)
  return res.json({ ok: true })
}

/**
 * DELETE /inbox/conversations/:id
 * Hard delete — só permitido se já estiver na trash. Apaga conv + messages.
 */
export async function deleteConversationHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  let convId: mongoose.Types.ObjectId
  try { convId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }
  const conv = await Conversation.findOne({ _id: convId, userId, talentManagerPrivate: { $ne: true } }).select({ deletedAt: 1 }).lean() as any
  if (!conv) return res.status(404).json({ error: "not_found" })
  if (!conv.deletedAt) return res.status(400).json({ error: "must_be_in_trash_first" })
  await Message.deleteMany({ conversationId: convId })
  await Conversation.deleteOne({ _id: convId, userId })
  await invalidateInboxSummary(userId)
  return res.json({ ok: true })
}

/**
 * GET /inbox/messages/:id/attachments/:idx/download
 * Stream do anexo armazenado no GridFS. Auth: o user precisa ser dono da
 * conversa pra baixar. `idx` é a posição do anexo no array da mensagem.
 */
export async function downloadAttachmentHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  let msgId: mongoose.Types.ObjectId
  try { msgId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  const idx = parseInt(String(req.params.idx), 10)
  if (!Number.isInteger(idx) || idx < 0) return res.status(400).json({ error: "invalid_idx" })

  const msg = await Message.findById(msgId).select({ userId: 1, conversationId: 1, attachments: 1 }).lean() as any
  if (!msg) return res.status(404).json({ error: "not_found" })
  if (String(msg.userId) !== userId) return res.status(403).json({ error: "forbidden" })
  if (!await Conversation.exists({ _id: msg.conversationId, userId, talentManagerPrivate: { $ne: true } })) return res.status(404).json({ error: "not_found" })

  const att = (msg.attachments || [])[idx]
  if (!att || !att.gridfsId) return res.status(404).json({ error: "attachment_not_found" })

  const info = await getAttachmentInfo(att.gridfsId)
  if (!info) return res.status(404).json({ error: "binary_missing" })

  res.setHeader("Content-Type", att.contentType || info.contentType)
  res.setHeader("Content-Length", String(info.length))
  // Email attachments are untrusted. Always download them instead of serving
  // HTML/text or active document formats inline from the authenticated API origin.
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${encodeURIComponent(att.filename || info.filename)}"`,
  )

  const stream = openDownloadStream(att.gridfsId)
  stream.on("error", (err) => {
    console.error("[inbox/attachment:download] stream error:", err)
    if (!res.headersSent) res.status(500).json({ error: "stream_failed" })
  })
  stream.pipe(res)
}

/**
 * POST /inbox/conversations/:id/followup-pause
 * Para a sequência de follow-up dessa conversa (não desabilita o feature global do user).
 */
export async function pauseFollowupHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  let convId: mongoose.Types.ObjectId
  try { convId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  const r = await Conversation.updateOne(
    { _id: convId, userId, talentManagerPrivate: { $ne: true } },
    { $set: { nextFollowupAt: null, stopReason: "paused_by_user" } },
  )
  if (r.matchedCount === 0) return res.status(404).json({ error: "not_found" })
  return res.json({ ok: true })
}

/**
 * POST /inbox/followup-pause-all
 * Pausa TODAS as sequências de follow-up agendadas (nextFollowupAt != null) do user.
 * Útil quando o usuário sai de férias ou quer "freezar" tudo de uma vez.
 * Retorna { paused: <count> }.
 */
export async function pauseAllFollowupsHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const r = await Conversation.updateMany(
    { userId, nextFollowupAt: { $ne: null }, talentManagerPrivate: { $ne: true } },
    { $set: { nextFollowupAt: null, stopReason: "paused_by_user" } },
  )
  return res.json({ ok: true, paused: r.modifiedCount })
}

/**
 * POST /inbox/conversations/:id/followup-resume
 * Reativa o follow-up dessa conversa (se ainda tem follow-ups disponíveis e enabled).
 */
export async function resumeFollowupHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  let convId: mongoose.Types.ObjectId
  try { convId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  const privateManagerId = String((req as any).talentActorUserId || "")
  const privateAccess = privateManagerId && mongoose.isValidObjectId(privateManagerId)
    ? { $or: [
        { talentManagerPrivate: { $ne: true } },
        { talentManagerPrivate: true, talentManagerUserId: new mongoose.Types.ObjectId(privateManagerId) },
      ] }
    : { talentManagerPrivate: { $ne: true } }
  const conv = await Conversation.findOne({ _id: convId, userId, ...privateAccess })
  if (!conv) return res.status(404).json({ error: "not_found" })
  const user = await User.findById(userId).lean() as any
  if (!user) return res.status(401).json({ error: "user_not_found" })

  // Follow-up access belongs to Plus and Max. Keep authorization aligned with
  // the canonical server plan catalog instead of the legacy "pro" string.
  if (!hasFollowups(user.plan) || !user?.followupSettings?.enabled) {
    return res.status(403).json({ error: "followups_disabled" })
  }
  if (conv.status !== "open") {
    return res.status(400).json({ error: "conversation_not_open" })
  }
  const maxCount = Number(user.followupSettings?.maxCount || conv.followupMax || 0)
  if ((conv.followupIndex || 0) >= maxCount) {
    return res.status(400).json({ error: "max_followups_reached" })
  }
  const delayDays = Number(user.followupSettings?.delayDays || conv.followupDelayDays || 7)
  // Reagenda pra delayDays no futuro com jitter pequeno (tira a "imediatice")
  const nextAt = new Date(Date.now() + delayDays * 24 * 3600 * 1000 + (Math.random() * 2 - 1) * 2 * 3600 * 1000)

  await Conversation.updateOne(
    { _id: convId, userId, talentManagerPrivate: { $ne: true } },
    { $set: { nextFollowupAt: nextAt, stopReason: null } },
  )
  return res.json({ ok: true, nextFollowupAt: nextAt })
}

/**
 * POST /inbox/conversations/:id/reply
 * Body: { html, text?, subject? }
 *
 * Continua a conversa: envia outbound dentro da MESMA thread, com headers
 * In-Reply-To/References apontando pra última mensagem.
 */
export async function replyToConversationHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  let convId: mongoose.Types.ObjectId
  try { convId = new mongoose.Types.ObjectId(req.params.id) }
  catch { return res.status(400).json({ error: "invalid_id" }) }

  const { html, text, subject, attachments } = req.body || {}
  if (!html) return res.status(400).json({ error: "missing_html" })

  // Sanitiza anexos: cap em 5 arquivos, total ~25MB (base64 ~33% maior que binário).
  // 25MB acomoda fotos em alta resolução e videos curtinhos comprimidos — sem
  // estourar o hard limit de 40MB do Resend (sobra ~15MB pro HTML/headers).
  const MAX_ATTACHMENTS  = 5
  const MAX_TOTAL_BYTES  = 25 * 1024 * 1024 // 25MB binary
  const cleanAttachments: Array<{ filename: string; content: string; contentType?: string }> = []
  if (Array.isArray(attachments)) {
    if (attachments.length > MAX_ATTACHMENTS) {
      return res.status(400).json({ error: "too_many_attachments", max: MAX_ATTACHMENTS })
    }
    let totalBytes = 0
    for (const raw of attachments) {
      if (!raw || typeof raw !== "object") continue
      const filename = String(raw.filename || "").trim().slice(0, 200)
      const content  = String(raw.content || "")
      const contentType = raw.contentType ? String(raw.contentType).slice(0, 120) : undefined
      if (!filename || !content) continue
      // tamanho binário aproximado a partir da string base64
      totalBytes += Math.floor(content.length * 0.75)
      if (totalBytes > MAX_TOTAL_BYTES) {
        return res.status(400).json({ error: "attachments_too_large", maxBytes: MAX_TOTAL_BYTES })
      }
      cleanAttachments.push({ filename, content, contentType })
    }
  }

  const privateManagerId = String((req as any).talentActorUserId || "")
  const privateAccess = privateManagerId && mongoose.isValidObjectId(privateManagerId)
    ? { $or: [
        { talentManagerPrivate: { $ne: true } },
        { talentManagerPrivate: true, talentManagerUserId: new mongoose.Types.ObjectId(privateManagerId) },
      ] }
    : { talentManagerPrivate: { $ne: true } }
  const conv = await Conversation.findOne({ _id: convId, userId, ...privateAccess })
  if (!conv) return res.status(404).json({ error: "not_found" })

  const internal = isPlatformEmailAddress(conv.brandEmail)

  // A reply is part of an existing conversation, so the 24-hour first-contact
  // cooldown must never block it. Keep only a burst guard: at most 10 replies
  // in 10 minutes in this thread without a newer inbound from the recipient.
  // A new inbound message starts a fresh window immediately.
  const replyBurstWindowMs = 10 * 60 * 1000
  const replyBurstLimit = 10
  if (!internal) {
    const now = Date.now()
    const burstWindowStart = new Date(now - replyBurstWindowMs)
    const latestInbound: any = await Message.findOne({ conversationId: conv._id, userId, direction: "inbound" })
      .sort({ createdAt: -1 }).select({ createdAt: 1 }).lean()
    const inboundAt = latestInbound?.createdAt ? new Date(latestInbound.createdAt).getTime() : 0
    const countFrom = new Date(Math.max(burstWindowStart.getTime(), inboundAt))
    const burstFilter = { conversationId: conv._id, userId, direction: "outbound", status: { $ne: "failed" }, createdAt: { $gte: countFrom } }
    const recentReplyCount = await Message.countDocuments(burstFilter)
    if (recentReplyCount >= replyBurstLimit) {
      const oldestReply: any = await Message.findOne(burstFilter).sort({ createdAt: 1 }).select({ createdAt: 1 }).lean()
      const retryAt = new Date((oldestReply?.createdAt ? new Date(oldestReply.createdAt).getTime() : now) + replyBurstWindowMs)
      return res.status(429).json({ error: "reply_rate_limited", retryAt, retryAfterSeconds: Math.max(1, Math.ceil((retryAt.getTime() - now) / 1000)) })
    }
  }

  const MAIL_FROM_DOMAIN = (process.env.MAIL_FROM_DOMAIN || "").trim()
  if (!MAIL_FROM_DOMAIN) return res.status(503).json({ error: "MAIL_FROM_DOMAIN_not_configured" })

  const user = await User.findById(userId).lean() as any
  if (!user) return res.status(401).json({ error: "user_not_found" })

  // Última mensagem da thread (pra montar In-Reply-To / References)
  const last = await Message.findOne({ conversationId: conv._id })
    .sort({ createdAt: -1 })
    .lean() as any

  const inReplyTo = last?.messageId || null
  const refs = [last?.references, last?.messageId].filter(Boolean).join(" ") || null

  // Username é a fonte de verdade — fallback no slug se ainda não foi setado.
  const localPart = (user.username || (`${user.firstName || ""}-${user.lastName || ""}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-"))) || "creator"
  const fromAddress = `${localPart}@${MAIL_FROM_DOMAIN}`
  const fromName = [user.firstName, user.lastName].filter(Boolean).join(" ").trim()

  const finalSubject = (subject && String(subject).trim()) ||
    (conv.subject.startsWith("Re:") ? conv.subject : `Re: ${conv.subject}`.trim())

  // Pixel de tracking pra abrir a métrica de "Opened" no reply também
  const trackingId = internal ? null : newTrackingId()
  const BASE = getPublicApiBaseUrl()
  const resolvedHtml = fillCreatorSignatureVariables(String(html), user)
  const resolvedText = fillCreatorSignatureVariables(String(text || ""), user, "text")
  const trackedHtml = internal ? resolvedHtml : injectOpenPixel(resolvedHtml, BASE, trackingId!)

  let msg: any
  try {
    msg = await Message.create({
    conversationId: conv._id,
    userId,
    ...outboundMessageActorFields(userId, (req as any).talentActorUserId),
    direction:  "outbound",
    fromAddress,
    fromName,
    toAddress:  conv.brandEmail,
    subject:    finalSubject,
    html:       trackedHtml,
    text:       resolvedText,
    provider:   internal ? "internal" : "resend",
    inReplyTo,
    references: refs,
    status:     "queued",
    trackingId,
    countsTowardEmailQuota: false,
    })
  } catch (error: any) {
    throw error
  }

  // Anexos: sobe pro GridFS DEPOIS de criar a Message (precisa do _id no metadata),
  // depois faz updateOne setando attachments com gridfsId. Se algum upload falhar,
  // ainda assim o email vai sair com o anexo no Resend (já enviou via cleanAttachments).
  const attachmentMeta: Array<{ filename: string; size: number; contentType: string; gridfsId: mongoose.Types.ObjectId }> = []
  if (cleanAttachments.length > 0) {
    for (const a of cleanAttachments) {
      try {
        const buf = Buffer.from(a.content, "base64")
        const gridfsId = await uploadAttachment({
          buffer:      buf,
          filename:    a.filename,
          contentType: a.contentType || "application/octet-stream",
          userId,
          messageId:   msg._id.toString(),
        })
        attachmentMeta.push({
          filename:    a.filename,
          size:        buf.length,
          contentType: a.contentType || "",
          gridfsId,
        })
      } catch (err) {
        console.error("[inbox/reply] gridfs upload failed:", err)
      }
    }
    if (attachmentMeta.length > 0) {
      await Message.updateOne({ _id: msg._id }, { $set: { attachments: attachmentMeta } })
    }
  }

  if (internal) {
    try {
      const delivered = await deliverInternalEmail({
        deliveryId: `creator:${String(msg._id)}`,
        fromAddress,
        fromName,
        toAddress: conv.brandEmail,
        subject: finalSubject,
        html: String(html),
        text: text || "",
        inReplyTo,
        references: refs,
        attachments: attachmentMeta,
      })
      if (!delivered.handled || !delivered.delivered) {
        const code = delivered.error || "internal_delivery_failed"
        await Message.updateOne({ _id: msg._id }, { $set: { status: "failed", error: code } })
        return res.status(delivered.error === "internal_recipient_not_found" ? 404 : 400).json({ error: code })
      }
      await Message.updateOne({ _id: msg._id }, { $set: { status: "sent", sentAt: new Date(), provider: "internal", trackingId: null } })
      await Conversation.updateOne({ _id: conv._id }, {
        $set: {
          lastMessageAt: new Date(),
          status: "open",
          ...(attachmentMeta.length > 0 ? { hasAttachments: true } : {}),
        },
      })
      await invalidateInboxSummary(userId)
      return res.json({ ok: true, messageId: msg._id.toString(), internal: true })
    } catch (error: any) {
      await Message.updateOne({ _id: msg._id }, { $set: { status: "failed", error: error?.message || String(error) } })
      return res.status(500).json({ error: "internal_delivery_failed" })
    }
  }

  try {
    const mailer = getMailer()
    const result = await mailer.send({
      from:       { address: fromAddress, name: fromName || undefined },
      to:         conv.brandEmail,
      replyTo:    conv.replyAddress,
      subject:    finalSubject,
      html:       trackedHtml,
      text:       text || undefined,
      inReplyTo:  inReplyTo || undefined,
      references: refs || undefined,
      tags: {
        conversationId: conv._id.toString(),
        messageId:      msg._id.toString(),
      },
      ...(cleanAttachments.length > 0 ? { attachments: cleanAttachments } : {}),
    })

    await Message.updateOne(
      { _id: msg._id },
      {
        $set: {
          status:        "sent",
          sentAt:        new Date(),
          providerMsgId: result.providerMsgId,
          messageId:     result.messageId,
        },
      },
    )

    await Conversation.updateOne(
      { _id: conv._id },
      {
        $set: {
          lastMessageAt: new Date(),
          status: "open",
          ...(attachmentMeta.length > 0 ? { hasAttachments: true } : {}),
        },
      },
    )

    await invalidateInboxSummary(userId)
    return res.json({ ok: true, messageId: msg._id.toString() })
  } catch (e: any) {
    await Message.updateOne(
      { _id: msg._id },
      { $set: { status: "failed", error: e?.message || String(e) } },
    )
    return res.status(500).json({ error: "send_failed", detail: e?.message || String(e) })
  }
}

/** Encaminha uma mensagem selecionada como um novo email/conversa. */
export async function forwardConversationMessageHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "invalid_id" })

  const { messageId, to: rawTo, note: rawNote } = req.body || {}
  if (!mongoose.isValidObjectId(messageId)) return res.status(400).json({ error: "invalid_message_id" })
  const to = String(rawTo || "").trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return res.status(400).json({ error: "invalid_recipient_email" })

  const [conversation, message, user] = await Promise.all([
    Conversation.findOne({ _id: req.params.id, userId, deletedAt: null, talentManagerPrivate: { $ne: true } }).lean() as any,
    Message.findOne({ _id: messageId, conversationId: req.params.id, userId }).lean() as any,
    User.findById(userId).lean() as any,
  ])
  if (!conversation) return res.status(404).json({ error: "not_found" })
  if (!message) return res.status(404).json({ error: "message_not_found" })
  if (!user) return res.status(401).json({ error: "user_not_found" })

  const internal = isPlatformEmailAddress(to)

  // startCustomEmail creates the queued record and performs the authoritative
  // plan-then-add-on reservation before calling the provider.
  try {
    if (!internal) await assertEmailQuotaAvailable(userId, user)
    const sourceAttachments = Array.isArray(message.attachments) ? message.attachments : []
    if (sourceAttachments.length > 5) {
      return res.status(400).json({ error: "too_many_attachments", max: 5 })
    }

    const attachments: Array<{ filename: string; content: string; contentType?: string }> = []
    let totalBytes = 0
    for (const attachment of sourceAttachments) {
      if (!attachment.gridfsId) continue
      const info = await getAttachmentInfo(attachment.gridfsId)
      if (!info) throw Object.assign(new Error("forward_attachment_unavailable"), { code: "forward_attachment_unavailable" })
      totalBytes += info.length
      if (totalBytes > 10 * 1024 * 1024) {
        return res.status(413).json({ error: "attachments_too_large", maxBytes: 10 * 1024 * 1024 })
      }

      const stream = openDownloadStream(attachment.gridfsId)
      const chunks: Buffer[] = []
      const content = await new Promise<Buffer>((resolve, reject) => {
        stream.on("data", (chunk: Buffer | Uint8Array) => chunks.push(Buffer.from(chunk)))
        stream.on("end", () => resolve(Buffer.concat(chunks)))
        stream.on("error", reject)
      })
      attachments.push({
        filename: attachment.filename || info.filename,
        content: content.toString("base64"),
        contentType: attachment.contentType || info.contentType,
      })
    }

    const from = message.fromAddress
      ? `${message.fromName ? `${message.fromName} ` : ""}<${message.fromAddress}>`
      : message.fromName || "Unknown sender"
    const date = new Date(message.createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
    const escapeHtml = (value: unknown) => String(value || "").replace(/[&<>\"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!)
    const note = String(rawNote || "").trim().slice(0, 5000)
    const sourceHtml = stripTrackingPixel(message.html || "") || `<pre>${escapeHtml(message.text)}</pre>`
    const html = [
      note ? `<div>${escapeHtml(note).replace(/\n/g, "<br>")}</div><br>` : "",
      `<div>---------- Forwarded message ----------</div>`,
      `<div><strong>From:</strong> ${escapeHtml(from)}</div>`,
      `<div><strong>Date:</strong> ${escapeHtml(date)} UTC</div>`,
      `<div><strong>Subject:</strong> ${escapeHtml(message.subject || "(no subject)")}</div>`,
      `<div><strong>To:</strong> ${escapeHtml(message.toAddress)}</div><br>`,
      `<blockquote style="margin:0;border-left:2px solid #d1d5db;padding-left:12px">${sourceHtml}</blockquote>`,
    ].join("")
    const text = [
      note,
      "---------- Forwarded message ----------",
      `From: ${from}`,
      `Date: ${date} UTC`,
      `Subject: ${message.subject || "(no subject)"}`,
      `To: ${message.toAddress}`,
      "",
      message.text || "",
    ].filter(Boolean).join("\n")
    const subject = /^fwd:/i.test(message.subject || "") ? message.subject : `Fwd: ${message.subject || "(no subject)"}`
    const trackingId = internal ? undefined : newTrackingId()
    const trackedHtml = internal ? html : injectOpenPixel(html, getPublicApiBaseUrl(), trackingId!)
    const result = await startCustomEmail({ userId, toEmail: to, subject, html: trackedHtml, text, trackingId, attachments })
    if (!internal) {
      const monthKey = getQuotaPeriodKey(user)
      await User.updateOne(
        { _id: userId },
        { $inc: { totalEmailsSent: 1, "emailUsage.sent": 1 }, $set: { "emailUsage.monthKey": monthKey } },
      )
      void notifyUsageThresholdAlerts(userId)
    }
    return res.json({ ok: true, ...result })
  } catch (error: any) {
    if (error?.code === "email_month_quota_exceeded") {
      return res.status(403).json({
        error: "email_month_quota_exceeded",
        limit: error.limit,
        used: error.used,
        remaining: error.remaining,
        requested: 1,
      })
    }
    if (error?.code === "forward_attachment_unavailable") return res.status(422).json({ error: "forward_attachment_unavailable" })
    return res.status(500).json({ error: "forward_failed", detail: error?.message || String(error) })
  }
}
