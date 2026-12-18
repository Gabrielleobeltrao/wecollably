import { Request, Response } from "express"
import mongoose from "mongoose"
import { AdminEmailMailbox, AdminEmailMessage } from "../models/adminEmail.js"
import { MarketingCampaign, MarketingSend, EmailTrigger } from "../models/marketing.js"
import { User } from "../models/user.js"
import { getMailer } from "../services/mailer/index.js"
import { getAdminEmailThreadId, getAdminEmailThreadReplyAddress, getMailDomain, getNoReplyAddress, serializeAdminMailbox } from "../services/adminEmail.js"
import { getAttachmentInfo, openDownloadStream, uploadAttachment } from "../services/attachmentStorage.js"
import { injectOpenPixel, newTrackingId } from "../services/outreach.js"
import { getPublicApiBaseUrl } from "../services/publicApiUrl.js"
import { deliverInternalEmail, isPlatformEmailAddress } from "../services/internalEmail.js"
import { EmailForm } from "../models/emailForm.js"
import { issueEmailFormLink, setEmailFormLinkDelivery } from "../services/emailForms.js"

const MAX_ADMIN_ATTACHMENTS = 5
const MAX_ADMIN_ATTACHMENT_BYTES = 5 * 1024 * 1024
const MAX_ADMIN_TOTAL_ATTACHMENT_BYTES = 10 * 1024 * 1024

function escapeHtml(value: string) {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" }
  return value.replace(/[&<>]/g, (character) => entities[character] || character)
}

function apiBase() {
  return getPublicApiBaseUrl()
}

function adminEmailTrackingUrl(rawUrl: string, trackingId: string): string | null {
  const url = rawUrl.replace(/&amp;/gi, "&").trim()
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
  } catch { return null }
  const encoded = Buffer.from(url, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  return `${apiBase()}/t/click?tid=${encodeURIComponent(trackingId)}&u=${encoded}`
}

function trackAdminEmailLinks(html: string, trackingId: string) {
  const trackBase = `${apiBase()}/t/click`
  return (html || "").replace(/href\s*=\s*(\"([^\"]+)\"|'([^']+)')/gi, (match, _full, doubleQuoted, singleQuoted) => {
    const url = String(doubleQuoted || singleQuoted || "").trim()
    const lower = url.toLowerCase()
    if (!url || lower.startsWith("mailto:") || lower.startsWith("tel:") || lower.startsWith("#") || lower.startsWith(trackBase.toLowerCase())) return match
    const tracked = adminEmailTrackingUrl(url, trackingId)
    return tracked ? `href="${tracked.replace(/&/g, "&amp;")}"` : match
  })
}

function textToHtml(text: string, trackingId: string) {
  const linked = escapeHtml(text).replace(/https?:\/\/[^\s<>"']+/gi, (escapedUrl) => {
    const tracked = adminEmailTrackingUrl(escapedUrl, trackingId)
    return tracked ? `<a href="${tracked.replace(/&/g, "&amp;")}">${escapedUrl}</a>` : escapedUrl
  })
  return `<pre>${linked.replace(/\r?\n/g, "<br>")}</pre>`
}

function trackAdminEmailText(text: string, trackingId: string) {
  return text.replace(/https?:\/\/[^\s<>"']+/gi, (urlWithPunctuation) => {
    const suffix = urlWithPunctuation.match(/[.,!?;:)]+$/)?.[0] || ""
    const url = suffix ? urlWithPunctuation.slice(0, -suffix.length) : urlWithPunctuation
    const tracked = adminEmailTrackingUrl(url, trackingId)
    return tracked ? `${tracked}${suffix}` : urlWithPunctuation
  })
}

function serializeMessage(m: any) {
  const contactEmail = String(m.contactEmail || (m.direction === "inbound" ? m.fromAddress : m.toAddress) || "").toLowerCase()
  return {
    id: String(m._id || m.id),
    direction: m.direction,
    fromAddress: m.fromAddress,
    fromName: m.fromName || "",
    toAddress: m.toAddress,
    subject: m.subject || "",
    html: m.html || "",
    text: m.text || "",
    date: m.sentAt || m.receivedAt || m.createdAt || m.sentAt,
    status: m.status || "sent",
    source: m.source || "inbox",
    threadId: m.threadId || null,
    contactEmail,
    threadMessageCount: Math.max(1, Number(m.threadMessageCount || 1)),
    unreadCount: Number(m.unreadCount || 0),
    error: m.error || null,
    trackingEnabled: !!m.trackingId,
    firstOpenAt: m.firstOpenAt || null,
    firstClickAt: m.firstClickAt || null,
    clickCount: Number(m.clickCount || 0),
    clicks: Array.isArray(m.clicks) ? m.clicks.map((click: any) => ({ at: click.at, url: click.url })) : [],
    attachments: Array.isArray(m.attachments) ? m.attachments.map((a: any, index: number) => ({
      filename: a.filename,
      size: a.size || 0,
      contentType: a.contentType || "application/octet-stream",
      downloadable: !!a.gridfsId,
      downloadIndex: index,
    })) : [],
  }
}

async function backfillAdminEmailThreadIds(mailboxId: unknown) {
  const legacy: any[] = await AdminEmailMessage.find({
    mailboxId,
    $or: [{ threadId: null }, { threadId: { $exists: false } }],
  }).select({ _id: 1, direction: 1, fromAddress: 1, toAddress: 1 }).lean()
  if (!legacy.length) return
  await AdminEmailMessage.bulkWrite(legacy.map((message) => ({
    updateOne: {
      filter: { _id: message._id, $or: [{ threadId: null }, { threadId: { $exists: false } }] },
      update: { $set: { threadId: getAdminEmailThreadId(mailboxId, message.direction === "inbound" ? message.fromAddress : message.toAddress) } },
    },
  })), { ordered: false })
}

function adminId(req: Request): string | null {
  const user = (req as any).user
  return user?._id ? String(user._id) : null
}

export async function listAdminMailboxes(req: Request, res: Response) {
  try {
    const domain = getMailDomain()
    if (!domain) return res.status(503).json({ error: "MAIL_FROM_DOMAIN_not_configured" })
    const userId = adminId(req)
    if (!userId || !mongoose.isValidObjectId(userId)) return res.status(401).json({ error: "unauthorized" })
    const readerId = new mongoose.Types.ObjectId(userId)
    const rows = await AdminEmailMailbox.find().sort({ isActive: -1, localPart: 1 }).lean()
    const unreadByMailbox = rows.length ? await AdminEmailMessage.aggregate([
      {
        $match: {
          mailboxId: { $in: rows.map((row: any) => row._id) },
          direction: "inbound",
          "readBy.userId": { $ne: readerId },
        },
      },
      { $group: { _id: "$mailboxId", unreadCount: { $sum: 1 } } },
    ]) : []
    const unreadCountByMailbox = new Map(unreadByMailbox.map((item: any) => [String(item._id), Number(item.unreadCount || 0)]))
    return res.json({
      domain,
      data: [
        { id: "system-noreply", localPart: "noreply", address: getNoReplyAddress(), displayName: "WeCollably", isActive: true, protected: true, inboxEnabled: false, unreadCount: 0 },
        ...rows.map((row: any) => ({ ...serializeAdminMailbox(row), protected: false, inboxEnabled: true, unreadCount: unreadCountByMailbox.get(String(row._id)) || 0 })),
      ],
    })
  } catch (e) {
    console.error("[adminEmail] list mailboxes failed:", e)
    return res.status(500).json({ error: "failed_to_list_mailboxes" })
  }
}

/** Minimal authenticated feed for the Email Center's in-app inbox toasts. */
export async function listAdminInAppInboxNotifications(req: Request, res: Response) {
  const userId = adminId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const now = Date.now()
  const requestedAfter = typeof req.query.after === "string" ? new Date(req.query.after) : null
  const after = requestedAfter && Number.isFinite(requestedAfter.getTime())
    ? new Date(Math.max(now - 24 * 60 * 60 * 1000, Math.min(now, requestedAfter.getTime())))
    : new Date(now)

  try {
    const mailboxes: any[] = await AdminEmailMailbox.find({}).select({ _id: 1, localPart: 1, displayName: 1 }).lean()
    if (!mailboxes.length) return res.json({ notifications: [] })
    const mailboxById = new Map(mailboxes.map((mailbox) => [String(mailbox._id), mailbox]))
    const messages: any[] = await AdminEmailMessage.find({
      mailboxId: { $in: mailboxes.map((mailbox) => mailbox._id) },
      direction: "inbound",
      createdAt: { $gt: after },
    })
      .sort({ createdAt: 1, _id: 1 })
      .limit(30)
      .select({ _id: 1, mailboxId: 1, fromName: 1, createdAt: 1 })
      .lean()

    const notifications = messages.map((message) => {
      const mailbox: any = mailboxById.get(String(message.mailboxId))
      const senderName = String(message.fromName || "").trim().split(/\s+/)[0] || ""
      const mailboxName = String(mailbox?.displayName || "").trim()
      const safeTitle = senderName && !senderName.includes("@")
        ? senderName
        : mailboxName && !mailboxName.includes("@") ? mailboxName : "New message"
      return {
        id: String(message._id),
        title: safeTitle.slice(0, 70),
        body: "A new message is waiting in your Admin Inbox.",
        url: mailbox?.localPart
          ? `/adm/inbox?mailbox=${encodeURIComponent(String(mailbox.localPart))}`
          : "/adm/inbox",
        createdAt: message.createdAt,
      }
    })
    return res.json({ notifications })
  } catch (error) {
    console.error("[adminEmail] in-app notification lookup failed:", error)
    return res.status(500).json({ error: "could_not_load_admin_inbox_notifications" })
  }
}

export async function createAdminMailbox(req: Request, res: Response) {
  try {
    const userId = adminId(req)
    if (!userId) return res.status(401).json({ error: "unauthorized" })
    const domain = getMailDomain()
    if (!domain) return res.status(503).json({ error: "MAIL_FROM_DOMAIN_not_configured" })
    const localPart = String(req.body?.localPart || "").trim().toLowerCase()
    const displayName = String(req.body?.displayName || "WeCollably").trim().slice(0, 80) || "WeCollably"
    if (!/^[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?$/.test(localPart) || localPart.includes("..")) {
      return res.status(400).json({ error: "invalid_email_alias" })
    }
    if (localPart === "noreply") return res.status(400).json({ error: "noreply_is_protected" })
    if (await User.exists({ $or: [{ username: localPart }, { reservedPlatformEmailHandles: localPart }] })) {
      return res.status(409).json({ error: "email_alias_conflicts_with_creator" })
    }
    const existing = await AdminEmailMailbox.findOne({ localPart }).select("_id").lean()
    if (existing) return res.status(409).json({ error: "email_alias_already_exists" })
    const mailbox = await AdminEmailMailbox.create({ localPart, displayName, createdBy: new mongoose.Types.ObjectId(userId) })
    return res.status(201).json({ data: { ...serializeAdminMailbox(mailbox.toObject()), protected: false, inboxEnabled: true } })
  } catch (e: any) {
    if (e?.code === 11000) return res.status(409).json({ error: "email_alias_already_exists" })
    console.error("[adminEmail] create mailbox failed:", e)
    return res.status(500).json({ error: "failed_to_create_mailbox" })
  }
}

export async function archiveAdminMailbox(req: Request, res: Response) {
  try {
    const mailbox: any = await AdminEmailMailbox.findById(req.params.id)
    if (!mailbox) return res.status(404).json({ error: "mailbox_not_found" })
    if (mailbox.localPart === "noreply") return res.status(400).json({ error: "noreply_is_protected" })
    const address = `${mailbox.localPart}@${getMailDomain()}`
    const [campaign, trigger] = await Promise.all([
      MarketingCampaign.exists({ senderAddress: address, status: { $in: ["draft", "scheduled", "sending"] } }),
      EmailTrigger.exists({ senderAddress: address }),
    ])
    if (campaign || trigger) return res.status(409).json({ error: "sender_in_use_by_active_marketing" })
    mailbox.isActive = false
    await mailbox.save()
    return res.json({ data: { ...serializeAdminMailbox(mailbox.toObject()), protected: false, inboxEnabled: true } })
  } catch (e) {
    console.error("[adminEmail] archive mailbox failed:", e)
    return res.status(500).json({ error: "failed_to_archive_mailbox" })
  }
}

export async function restoreAdminMailbox(req: Request, res: Response) {
  try {
    const mailbox: any = await AdminEmailMailbox.findById(req.params.id)
    if (!mailbox) return res.status(404).json({ error: "mailbox_not_found" })
    mailbox.isActive = true
    await mailbox.save()
    return res.json({ data: { ...serializeAdminMailbox(mailbox.toObject()), protected: false, inboxEnabled: true } })
  } catch (e) {
    console.error("[adminEmail] restore mailbox failed:", e)
    return res.status(500).json({ error: "failed_to_restore_mailbox" })
  }
}

export async function deleteAdminMailbox(req: Request, res: Response) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "invalid_mailbox_id" })
    const mailbox: any = await AdminEmailMailbox.findById(req.params.id)
    if (!mailbox) return res.status(404).json({ error: "mailbox_not_found" })
    if (mailbox.localPart === "noreply") return res.status(400).json({ error: "noreply_is_protected" })
    if (mailbox.isActive) return res.status(409).json({ error: "sender_must_be_archived_first" })

    const domain = getMailDomain()
    if (!domain) return res.status(503).json({ error: "MAIL_FROM_DOMAIN_not_configured" })
    const address = `${mailbox.localPart}@${domain}`
    const [hasMessages, campaign, trigger, send] = await Promise.all([
      AdminEmailMessage.exists({ mailboxId: mailbox._id }),
      MarketingCampaign.exists({ senderAddress: address }),
      EmailTrigger.exists({ senderAddress: address }),
      MarketingSend.exists({ senderAddress: address }),
    ])
    if (hasMessages) return res.status(409).json({ error: "sender_has_email_history_archive_to_keep_it" })
    if (campaign || trigger || send) return res.status(409).json({ error: "sender_still_used_by_marketing" })

    await AdminEmailMailbox.deleteOne({ _id: mailbox._id, isActive: false })
    return res.json({ ok: true })
  } catch (e) {
    console.error("[adminEmail] delete mailbox failed:", e)
    return res.status(500).json({ error: "failed_to_delete_mailbox" })
  }
}

export async function listAdminMailboxMessages(req: Request, res: Response) {
  try {
    const domain = getMailDomain()
    if (!domain) return res.status(503).json({ error: "MAIL_FROM_DOMAIN_not_configured" })
    const localPart = String(req.params.localPart || "").trim().toLowerCase()
    const folder = String(req.query.folder || "inbox")
    if (!(["inbox", "sent", "all"] as string[]).includes(folder)) return res.status(400).json({ error: "invalid_folder" })
    const address = `${localPart}@${domain}`
    const isNoReply = localPart === "noreply"
    if (isNoReply && folder !== "sent") return res.status(400).json({ error: "noreply_has_no_inbox" })
    const mailbox: any = isNoReply
      ? null
      : await AdminEmailMailbox.findOne({ localPart }).lean()
    if (!isNoReply && !mailbox) return res.status(404).json({ error: "mailbox_not_found" })
    if (mailbox) await backfillAdminEmailThreadIds(mailbox._id)
    const readerUserId = adminId(req)
    if (!readerUserId || !mongoose.isValidObjectId(readerUserId)) return res.status(401).json({ error: "unauthorized" })
    const readerId = new mongoose.Types.ObjectId(readerUserId)

    const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100)
    const skip = Math.max(Number(req.query.skip) || 0, 0)
    const search = String(req.query.search || "").trim().slice(0, 120)
    const engagement = String(req.query.engagement || "")
    const sortOrder = req.query.sort === "oldest" ? 1 : -1
    const unreadOnly = req.query.unreadOnly === "true"
    const dateFrom = req.query.dateFrom ? new Date(String(req.query.dateFrom)) : null
    const dateTo = req.query.dateTo ? new Date(String(req.query.dateTo)) : null
    if (dateFrom && !Number.isFinite(+dateFrom)) return res.status(400).json({ error: "invalid_date_from" })
    if (dateTo && !Number.isFinite(+dateTo)) return res.status(400).json({ error: "invalid_date_to" })
    if (dateFrom && dateTo && dateFrom > dateTo) return res.status(400).json({ error: "invalid_date_range" })
    if (!["", "opened", "clicked", "not-opened", "not-clicked"].includes(engagement)) {
      return res.status(400).json({ error: "invalid_engagement_filter" })
    }
    const searchRegex = search ? new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null
    const dateRange: any = {}
    if (dateFrom) dateRange.$gte = dateFrom
    if (dateTo) dateRange.$lte = dateTo
    const engagementQuery = engagement === "opened" ? { trackingId: { $exists: true, $ne: null }, firstOpenAt: { $ne: null } }
      : engagement === "clicked" ? { trackingId: { $exists: true, $ne: null }, clickCount: { $gt: 0 } }
      : engagement === "not-opened" ? { trackingId: { $exists: true, $ne: null }, firstOpenAt: null }
      : engagement === "not-clicked" ? { trackingId: { $exists: true, $ne: null }, clickCount: { $in: [0, null] } }
      : null

    // Unread belongs to the admin reader and is tracked on inbound messages.
    // Apply it before pagination so unread-only pages never skip matches.
    const unreadThreadIds: any[] = unreadOnly && !isNoReply
      ? await AdminEmailMessage.distinct("threadId", {
          mailboxId: mailbox._id,
          direction: "inbound",
          "readBy.userId": { $ne: readerId },
        })
      : []

    const messageQuery: any = {}
    if (!isNoReply) messageQuery.mailboxId = mailbox._id
    if (folder === "inbox") messageQuery.direction = "inbound"
    if (folder === "sent") messageQuery.direction = "outbound"
    if (unreadOnly) messageQuery.threadId = { $in: unreadThreadIds }
    if (dateFrom || dateTo) messageQuery.createdAt = dateRange
    const directAnd: any[] = []
    if (searchRegex) directAnd.push({ $or: [
      { fromAddress: searchRegex }, { fromName: searchRegex }, { toAddress: searchRegex },
      { subject: searchRegex }, { text: searchRegex },
    ] })
    if (engagementQuery) directAnd.push({ direction: "outbound", status: "sent" }, engagementQuery)
    if (directAnd.length) messageQuery.$and = directAnd

    const marketingQuery: any = {
      $or: isNoReply ? [{ senderAddress: address }, { senderAddress: null }] : [{ senderAddress: address }],
    }
    if (dateFrom || dateTo) marketingQuery.sentAt = dateRange
    if (engagementQuery) {
      Object.assign(marketingQuery, engagementQuery)
      marketingQuery.error = { $in: [null, ""] }
    }
    if (searchRegex) {
      const [campaignIds, triggerIds] = await Promise.all([
        MarketingCampaign.find({ $or: [{ name: searchRegex }, { subject: searchRegex }] }).distinct("_id"),
        EmailTrigger.find({ $or: [{ name: searchRegex }, { subject: searchRegex }] }).distinct("_id"),
      ])
      marketingQuery.$and = [{ $or: [
        { email: searchRegex },
        ...(campaignIds.length ? [{ campaignId: { $in: campaignIds } }] : []),
        ...(triggerIds.length ? [{ triggerId: { $in: triggerIds } }] : []),
      ] }]
    }

    // Use folder and filters to identify matching threads, then calculate each
    // thread's latest activity across both directions for proper recency.
    const directThreadIds: any[] = isNoReply
      ? []
      : await AdminEmailMessage.distinct("threadId", messageQuery)
    const inboxContacts: string[] = folder === "inbox" && directThreadIds.length
      ? await AdminEmailMessage.distinct("fromAddress", {
          mailboxId: mailbox?._id,
          threadId: { $in: directThreadIds },
          direction: "inbound",
        })
      : []
    const directThreadQuery = directThreadIds.length
      ? { mailboxId: mailbox?._id, threadId: { $in: directThreadIds } }
      : { _id: { $exists: false } }
    if (folder === "inbox") {
      marketingQuery.$and = [...(marketingQuery.$and || []), { email: { $in: inboxContacts } }]
    }

    const [directGroups, marketingRows, marketingContacts, unreadThreadGroups] = await Promise.all([
      isNoReply ? Promise.resolve([]) : AdminEmailMessage.aggregate([
        { $match: directThreadQuery },
        { $sort: { createdAt: -1, _id: -1 } },
        { $group: { _id: "$threadId", latest: { $first: "$$ROOT" }, messageCount: { $sum: 1 } } },
        { $sort: { "latest.createdAt": sortOrder, _id: sortOrder } },
        { $limit: skip + limit },
      ]),
      unreadOnly ? Promise.resolve([]) : MarketingSend.find(marketingQuery)
        .sort({ sentAt: sortOrder }).limit(skip + limit)
        .populate({ path: "campaignId", select: "name subject html" })
        .populate({ path: "triggerId", select: "name subject html" })
        .lean(),
      unreadOnly ? Promise.resolve([]) : MarketingSend.distinct("email", marketingQuery),
      !isNoReply && directThreadIds.length ? AdminEmailMessage.aggregate([
        {
          $match: {
            mailboxId: mailbox._id,
            threadId: { $in: directThreadIds },
            direction: "inbound",
            "readBy.userId": { $ne: readerId },
          },
        },
        { $group: { _id: "$threadId", unreadCount: { $sum: 1 } } },
      ]) : Promise.resolve([]),
    ])

    const unreadByThread = new Map((unreadThreadGroups as any[]).map(group => [String(group._id), Number(group.unreadCount || 0)]))
    const direct = (directGroups as any[]).map((group) => serializeMessage({
      ...group.latest,
      threadId: group._id,
      threadMessageCount: group.messageCount,
      unreadCount: unreadByThread.get(String(group._id)) || 0,
      contactEmail: group.latest.direction === "inbound" ? group.latest.fromAddress : group.latest.toAddress,
    }))
    const marketing = (marketingRows as any[]).map((s) => {
      const owner = s.campaignId || s.triggerId
      const contactEmail = String(s.email || "").toLowerCase()
      return serializeMessage({
        id: `marketing-${String(s._id)}`,
        threadId: getAdminEmailThreadId(mailbox?._id || "system-noreply", contactEmail),
        threadMessageCount: 1,
        contactEmail,
        direction: "outbound",
        fromAddress: s.senderAddress || getNoReplyAddress(),
        toAddress: s.email,
        subject: owner?.subject || (s.campaignId ? "Campaign email" : "Trigger email"),
        html: owner?.html || "",
        text: "",
        sentAt: s.sentAt,
        status: s.error ? "failed" : "sent",
        source: owner?.name || "Marketing",
        trackingId: s.trackingId || null,
        firstOpenAt: s.firstOpenAt || null,
        firstClickAt: s.firstClickAt || null,
        clickCount: s.clickCount || 0,
        clicks: Array.isArray(s.clicks) ? s.clicks.map((click: any) => ({ at: click.at, url: click.url })) : [],
      })
    })
    const byThread = new Map<string, any>()
    for (const row of [...direct, ...marketing]) {
      const key = String(row.threadId || row.id)
      const existing = byThread.get(key)
      if (!existing) {
        byThread.set(key, row)
        continue
      }
      const count = Number(existing.threadMessageCount || 1) + Number(row.threadMessageCount || 1)
      const rowIsNewer = new Date(row.date || 0).getTime() > new Date(existing.date || 0).getTime()
      byThread.set(key, { ...(rowIsNewer ? row : existing), threadMessageCount: count })
    }
    const merged = [...byThread.values()].sort((a, b) => (new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime()) * sortOrder)
    const total = new Set([
      ...(directThreadIds as any[]).map(String),
      ...(marketingContacts as any[]).map((contact) => getAdminEmailThreadId(mailbox?._id || "system-noreply", contact)),
    ]).size
    return res.json({ data: merged.slice(skip, skip + limit), total, skip, limit })
  } catch (e) {
    console.error("[adminEmail] list messages failed:", e)
    return res.status(500).json({ error: "failed_to_list_messages" })
  }
}

export async function getAdminMailboxThread(req: Request, res: Response) {
  try {
    const domain = getMailDomain()
    if (!domain) return res.status(503).json({ error: "MAIL_FROM_DOMAIN_not_configured" })
    const localPart = String(req.params.localPart || "").trim().toLowerCase()
    const address = `${localPart}@${domain}`
    const isNoReply = localPart === "noreply"
    if (isNoReply && String(req.query.folder || "sent") !== "sent") return res.status(400).json({ error: "noreply_has_no_inbox" })
    const mailbox: any = isNoReply ? null : await AdminEmailMailbox.findOne({ localPart }).lean()
    if (!isNoReply && !mailbox) return res.status(404).json({ error: "mailbox_not_found" })
    const threadId = String(req.params.threadId || "").toLowerCase()
    const contactEmail = String(req.query.contactEmail || "").trim().toLowerCase()
    if (!/^[a-f0-9]{32}$/.test(threadId) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      return res.status(400).json({ error: "invalid_thread" })
    }
    const expectedThreadId = getAdminEmailThreadId(mailbox?._id || "system-noreply", contactEmail)
    if (threadId !== expectedThreadId) return res.status(404).json({ error: "thread_not_found" })

    if (mailbox) await backfillAdminEmailThreadIds(mailbox._id)

    // Opening a conversation marks all inbound messages in it as read for this
    // admin account. Receipts are per admin so other administrators retain
    // their own unread state.
    const userId = adminId(req)
    if (mailbox && userId && mongoose.isValidObjectId(userId)) {
      const readerId = new mongoose.Types.ObjectId(userId)
      await AdminEmailMessage.updateMany(
        { mailboxId: mailbox._id, threadId, direction: "inbound", "readBy.userId": { $ne: readerId } },
        { $push: { readBy: { userId: readerId, readAt: new Date() } } },
      )
    }

    const [directRows, marketingRows] = await Promise.all([
      mailbox ? AdminEmailMessage.find({ mailboxId: mailbox._id, threadId }).sort({ createdAt: 1 }).lean() : Promise.resolve([]),
      MarketingSend.find({ email: contactEmail, $or: isNoReply ? [{ senderAddress: address }, { senderAddress: null }] : [{ senderAddress: address }] })
        .populate({ path: "campaignId", select: "name subject html" })
        .populate({ path: "triggerId", select: "name subject html" })
        .lean(),
    ])
    const direct = (directRows as any[]).map(serializeMessage)
    const marketing = (marketingRows as any[]).map((send: any) => {
      const owner = send.campaignId || send.triggerId
      return serializeMessage({
        id: `marketing-${String(send._id)}`,
        threadId,
        contactEmail,
        direction: "outbound",
        fromAddress: send.senderAddress || getNoReplyAddress(),
        toAddress: send.email,
        subject: owner?.subject || (send.campaignId ? "Campaign email" : "Trigger email"),
        html: owner?.html || "",
        text: "",
        sentAt: send.sentAt,
        status: send.error ? "failed" : "sent",
        source: owner?.name || "Marketing",
        trackingId: send.trackingId || null,
        firstOpenAt: send.firstOpenAt || null,
        firstClickAt: send.firstClickAt || null,
        clickCount: send.clickCount || 0,
        clicks: Array.isArray(send.clicks) ? send.clicks.map((click: any) => ({ at: click.at, url: click.url })) : [],
      })
    })
    const data = [...direct, ...marketing].sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime())
    return res.json({ data, total: data.length })
  } catch (error) {
    console.error("[adminEmail] load thread failed:", error)
    return res.status(500).json({ error: "failed_to_load_thread" })
  }
}

export async function sendAdminMailboxMessage(req: Request, res: Response) {
  try {
    const localPart = String(req.params.localPart || "").trim().toLowerCase()
    if (localPart === "noreply") return res.status(400).json({ error: "noreply_is_send_only_for_marketing" })
    const mailbox: any = await AdminEmailMailbox.findOne({ localPart, isActive: true })
    if (!mailbox) return res.status(404).json({ error: "mailbox_not_found" })
    const domain = getMailDomain()
    if (!domain) return res.status(503).json({ error: "MAIL_FROM_DOMAIN_not_configured" })
    const to = String(req.body?.to || "").trim().toLowerCase()
    const subject = String(req.body?.subject || "").trim().slice(0, 300)
    let html = String(req.body?.html || "")
    let text = String(req.body?.text || "")
    const replyToId = String(req.body?.replyToId || "")
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !subject || (!html.trim() && !text.trim())) {
      return res.status(400).json({ error: "invalid_email_fields" })
    }
    let parent: any = null
    let contactEmail = to
    if (replyToId) {
      if (replyToId.startsWith("marketing-")) {
        const marketingId = replyToId.slice("marketing-".length)
        parent = await MarketingSend.findById(marketingId)
          .populate({ path: "campaignId", select: "name subject html" })
          .populate({ path: "triggerId", select: "name subject html" }).lean() as any
        const owner = parent?.campaignId || parent?.triggerId
        if (parent) parent = { ...parent, subject: owner?.subject || "Marketing email", messageId: null }
      } else {
        parent = await AdminEmailMessage.findOne({ _id: replyToId, mailboxId: mailbox._id }).lean()
      }
      if (!parent) return res.status(404).json({ error: "reply_message_not_found" })
      contactEmail = String(parent.direction === "inbound" ? parent.fromAddress : parent.toAddress || parent.email || "").trim().toLowerCase()
      if (!contactEmail || contactEmail !== to) return res.status(400).json({ error: "reply_recipient_mismatch" })
    }
    const threadId = parent?.threadId || getAdminEmailThreadId(mailbox._id, contactEmail)
    const formId = String(req.body?.formId || "").trim()
    let formResponseId = ""
    if (formId) {
      if (!mongoose.isValidObjectId(formId)) return res.status(400).json({ error: "email_form_id_invalid" })
      const form: any = await EmailForm.findOne({ _id: formId, scope: "admin", workspaceId: null, isActive: true }).lean()
      if (!form) return res.status(404).json({ error: "email_form_not_found" })
      const link = await issueEmailFormLink({ formId: form._id, scope: "admin", recipientEmail: to, subject, adminThreadId: threadId, formName: form.name, fields: form.fields })
      formResponseId = String(link.response._id)
      if (!html.includes("{{form_link}}") && !text.includes("{{form_link}}")) {
        html = `${html}<p>{{form_link}}</p>`
        text = `${text}\n\nComplete this form: {{form_link}}`
      }
      html = html.split("{{form_link}}").join(`<a href="${link.url}" style="color:#5e51a8;font-weight:700">Complete the form</a>`)
      text = text.split("{{form_link}}").join(link.url)
    } else if (html.includes("{{form_link}}") || text.includes("{{form_link}}")) {
      return res.status(400).json({ error: "email_form_required_for_form_link" })
    }
    const rawAttachments = Array.isArray(req.body?.attachments) ? req.body.attachments : []
    if (rawAttachments.length > MAX_ADMIN_ATTACHMENTS) return res.status(400).json({ error: "too_many_attachments", max: MAX_ADMIN_ATTACHMENTS })
    let attachments: Array<{ filename: string; content: string; buffer: Buffer; contentType: string }>
    try {
      attachments = rawAttachments.map((raw: any) => {
        const filename = String(raw?.filename || "attachment").trim().slice(0, 200)
        const content = String(raw?.content || "").replace(/^data:[^;]+;base64,/, "")
        if (!filename || !content || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) throw new Error("invalid_attachment")
        const buffer = Buffer.from(content, "base64")
        if (!buffer.length || buffer.length > MAX_ADMIN_ATTACHMENT_BYTES) throw new Error("attachment_too_large")
        return { filename, content, buffer, contentType: String(raw?.contentType || "application/octet-stream").slice(0, 120) }
      })
    } catch (e: any) {
      return res.status(400).json({ error: e?.message === "attachment_too_large" ? e.message : "invalid_attachment" })
    }
    const attachmentBytes = attachments.reduce((sum: number, a: any) => sum + a.buffer.length, 0)
    if (attachmentBytes > MAX_ADMIN_TOTAL_ATTACHMENT_BYTES) return res.status(413).json({ error: "attachments_too_large", maxBytes: MAX_ADMIN_TOTAL_ATTACHMENT_BYTES })
    const finalSubject = parent && !/^re:/i.test(subject) ? `Re: ${parent.subject || subject}` : subject
    const fromAddress = `${localPart}@${domain}`
    const sentAt = new Date()
    const internal = isPlatformEmailAddress(to)
    const trackingId = internal ? null : newTrackingId()
    const message = await AdminEmailMessage.create({
      mailboxId: mailbox._id,
      threadId,
      direction: "outbound",
      fromAddress,
      fromName: mailbox.displayName || "WeCollably",
      toAddress: to,
      subject: finalSubject,
      html,
      text,
      trackingId,
      inReplyTo: parent?.messageId || null,
      references: [parent?.references, parent?.messageId].filter(Boolean).join(" ") || null,
      status: "failed",
      sentAt,
    })
    const storedAttachments: any[] = []
    for (const attachment of attachments) {
      const gridfsId = await uploadAttachment({
        buffer: attachment.buffer,
        filename: attachment.filename,
        contentType: attachment.contentType,
        userId: String(mailbox._id),
        messageId: String(message._id),
      })
      storedAttachments.push({ filename: attachment.filename, size: attachment.buffer.length, contentType: attachment.contentType, gridfsId })
    }
    if (storedAttachments.length) {
      message.set("attachments", storedAttachments)
      await message.save()
    }
    if (internal) {
      const delivered = await deliverInternalEmail({
        deliveryId: `admin:${String(message._id)}`,
        fromAddress,
        fromName: mailbox.displayName || "WeCollably",
        toAddress: to,
        subject: finalSubject,
        html,
        text,
        inReplyTo: parent?.messageId || null,
        references: [parent?.references, parent?.messageId].filter(Boolean).join(" ") || null,
        attachments: storedAttachments,
      })
      if (!delivered.handled || !delivered.delivered) {
        message.status = "failed"
        message.error = delivered.error || "internal_delivery_failed"
        message.provider = "internal"
        await message.save()
        if (formResponseId) await setEmailFormLinkDelivery(formResponseId, "failed")
        return res.status(delivered.error === "internal_recipient_not_found" ? 404 : 400).json({ error: message.error })
      }
      message.status = "sent"
      message.provider = "internal"
      message.providerMsgId = null
      await message.save()
      if (formResponseId) await setEmailFormLinkDelivery(formResponseId, "sent")
      return res.status(201).json({ data: serializeMessage(message.toObject()) })
    }
    try {
      const sent = await getMailer().send({
        from: { address: fromAddress, name: mailbox.displayName || "WeCollably" },
        to,
        replyTo: getAdminEmailThreadReplyAddress(threadId),
        subject: finalSubject,
        html: injectOpenPixel(trackAdminEmailLinks(html || textToHtml(text, trackingId!), trackingId!), apiBase(), trackingId!),
        text: text ? trackAdminEmailText(text, trackingId!) : undefined,
        inReplyTo: parent?.messageId || undefined,
        references: [parent?.references, parent?.messageId].filter(Boolean).join(" ") || undefined,
        attachments: attachments.map((a: any) => ({ filename: a.filename, content: a.content, contentType: a.contentType })),
      })
      message.status = "sent"
      message.provider = "resend"
      message.providerMsgId = sent.providerMsgId
      await message.save()
      if (formResponseId) await setEmailFormLinkDelivery(formResponseId, "sent")
      return res.status(201).json({ data: serializeMessage(message.toObject()) })
    } catch (e: any) {
      message.status = "failed"
      message.error = e?.message || String(e)
      await message.save()
      if (formResponseId) await setEmailFormLinkDelivery(formResponseId, "failed")
      return res.status(502).json({ error: "email_send_failed", message: message.error })
    }
  } catch (e) {
    console.error("[adminEmail] send failed:", e)
    return res.status(500).json({ error: "failed_to_send_email" })
  }
}

export async function downloadAdminMailboxAttachment(req: Request, res: Response) {
  try {
    const idx = Number(req.params.idx)
    if (!Number.isInteger(idx) || idx < 0) return res.status(400).json({ error: "invalid_attachment_index" })
    const message: any = await AdminEmailMessage.findById(req.params.id).select("attachments").lean()
    const attachment = message?.attachments?.[idx]
    if (!attachment?.gridfsId) return res.status(404).json({ error: "attachment_not_found" })
    const info = await getAttachmentInfo(attachment.gridfsId)
    if (!info) return res.status(404).json({ error: "attachment_not_found" })
    res.setHeader("Content-Type", attachment.contentType || info.contentType)
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(attachment.filename || info.filename)}"`)
    const stream = openDownloadStream(attachment.gridfsId)
    stream.on("error", () => { if (!res.headersSent) res.status(404).end() })
    stream.pipe(res)
  } catch (e) {
    console.error("[adminEmail] attachment download failed:", e)
    return res.status(500).json({ error: "attachment_download_failed" })
  }
}
