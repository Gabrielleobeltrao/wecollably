import { Brand, type BrandEmail } from "../models/brand.js"
import { BusinessMailbox } from "../models/businessMailbox.js"
import { BusinessMembership } from "../models/businessMembership.js"
import { BUSINESS_CATEGORIES, BusinessWorkspace } from "../models/businessWorkspace.js"
import { Message } from "../models/message.js"
import { User } from "../models/user.js"
import { BRAND_DESCRIPTION_MAX_LENGTH } from "../lib/brandDescription.js"
import { buildBrandKnowledgeText, ensureBrandAiContextEmbedding } from "./brandAiContext.js"

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase()
}

function internalEmailDomains() {
  return [...new Set([
    normalizeEmail(process.env.MAIL_FROM_DOMAIN || "wecollably.com").replace(/^@/, ""),
    "wecollably.com",
  ].filter(Boolean))]
}

function isInternalPlatformEmail(value: unknown, domains: string[]) {
  const email = normalizeEmail(value)
  const domain = email.slice(email.lastIndexOf("@") + 1)
  return email.includes("@") && domains.includes(domain)
}

function isInternalPlatformEmailExpression(emailExpression: string, domains: string[]) {
  return {
    $in: [
      { $arrayElemAt: [{ $split: [{ $toLower: emailExpression }, "@"] }, 1] },
      domains,
    ],
  }
}

function externalEmailRows(input: string, variable: string, domains: string[]) {
  return {
    $filter: {
      input: { $ifNull: [input, []] },
      as: variable,
      cond: { $not: [isInternalPlatformEmailExpression(`$$${variable}.email`, domains)] },
    },
  }
}

function businessBrandEmailList(
  workspace: any,
  teamContacts: Array<{ email: string; firstname?: string }> = [],
  sharedMailboxEmail = "",
): BrandEmail[] {
  const primaryEmail = normalizeEmail(workspace.contactEmail)
  const rows: Array<{ email: string; firstname?: string; pro: boolean; antiSpamExempt?: boolean }> = []
  const seen = new Set<string>()
  const sharedEmail = normalizeEmail(sharedMailboxEmail)
  if (EMAIL_PATTERN.test(sharedEmail) && !seen.has(sharedEmail)) {
    // The Business workspace address is the permanent, free brand contact.
    // It is first in the directory and never charged, while outreach cooldowns still apply.
    rows.push({ email: sharedEmail, firstname: String(workspace.name || "").trim().split(/\s+/)[0] || "", pro: false, antiSpamExempt: false })
    seen.add(sharedEmail)
  }
  if (workspace.contactEmailVisible !== false && EMAIL_PATTERN.test(primaryEmail) && !seen.has(primaryEmail)) {
    rows.push({ email: primaryEmail, pro: true })
    seen.add(primaryEmail)
  }
  for (const contact of workspace.contacts || []) {
    if (contact.visible === false) continue
    const email = normalizeEmail(contact.email)
    if (!EMAIL_PATTERN.test(email) || seen.has(email)) continue
    seen.add(email)
    const firstname = String(contact.name || "").trim().split(/\s+/)[0]
    rows.push({ email, ...(firstname ? { firstname } : {}), pro: true })
  }
  for (const contact of teamContacts) {
    const email = normalizeEmail(contact.email)
    if (!EMAIL_PATTERN.test(email) || seen.has(email)) continue
    seen.add(email)
    rows.push({ email, ...(contact.firstname ? { firstname: contact.firstname } : {}), pro: true })
  }
  return rows
}

/**
 * Accumulates verification fields from the currently visible list into a
 * durable, private history. The pipeline runs in Mongo so a simultaneous
 * Resend webhook cannot be overwritten by a stale read during workspace sync.
 */
function verificationHistoryFromCurrentList(internalDomains: string[]) {
  const visibleExternalRows = externalEmailRows("$emailList", "current", internalDomains)
  const currentListHistory = {
    $map: {
      input: visibleExternalRows,
      as: "current",
      in: {
        email: { $toLower: "$$current.email" },
        lastDeliveredAt: { $ifNull: ["$$current.lastDeliveredAt", null] },
        bouncedAt: { $ifNull: ["$$current.bouncedAt", null] },
        bounceCount: { $ifNull: ["$$current.bounceCount", 0] },
        bounceReason: { $ifNull: ["$$current.bounceReason", null] },
      },
    },
  }

  return {
    $reduce: {
      input: {
        $concatArrays: [
          externalEmailRows("$emailVerificationHistory", "saved", internalDomains),
          currentListHistory,
        ],
      },
      initialValue: [],
      in: {
        $let: {
          vars: { incoming: "$$this", key: { $toLower: "$$this.email" } },
          in: {
            $cond: [
              { $in: ["$$key", { $map: { input: "$$value", as: "saved", in: { $toLower: "$$saved.email" } } }] },
              {
                $map: {
                  input: "$$value",
                  as: "saved",
                  in: {
                    $cond: [
                      { $eq: [{ $toLower: "$$saved.email" }, "$$key"] },
                      {
                        $mergeObjects: [
                          "$$saved",
                          "$$incoming",
                          {
                            lastDeliveredAt: { $ifNull: ["$$incoming.lastDeliveredAt", "$$saved.lastDeliveredAt"] },
                            bouncedAt: { $ifNull: ["$$incoming.bouncedAt", "$$saved.bouncedAt"] },
                            bounceCount: { $max: [{ $ifNull: ["$$saved.bounceCount", 0] }, { $ifNull: ["$$incoming.bounceCount", 0] }] },
                            bounceReason: { $ifNull: ["$$incoming.bounceReason", "$$saved.bounceReason"] },
                          },
                        ],
                      },
                      "$$saved",
                    ],
                  },
                },
              },
              { $concatArrays: ["$$value", ["$$incoming"]] },
            ],
          },
        },
      },
    },
  }
}

function synchronizedEmailList(emailRows: BrandEmail[], internalDomains: string[]) {
  return {
    $map: {
      input: { $literal: emailRows },
      as: "desired",
      in: {
        $let: {
          vars: {
            current: {
              $arrayElemAt: [{
                $filter: {
                  input: { $ifNull: ["$emailList", []] },
                  as: "row",
                  cond: { $eq: [{ $toLower: "$$row.email" }, { $toLower: "$$desired.email" }] },
                },
              }, 0],
            },
            historical: {
              $arrayElemAt: [{
                $filter: {
                  input: { $ifNull: ["$emailVerificationHistory", []] },
                  as: "row",
                  cond: { $eq: [{ $toLower: "$$row.email" }, { $toLower: "$$desired.email" }] },
                },
              }, 0],
            },
          },
          in: {
            $mergeObjects: [
              { lastDeliveredAt: null, bouncedAt: null, bounceCount: 0, bounceReason: null },
              { $ifNull: ["$$current", {}] },
              { $ifNull: ["$$historical", {}] },
              "$$desired",
              {
                $cond: [
                  isInternalPlatformEmailExpression("$$desired.email", internalDomains),
                  { lastDeliveredAt: null, bouncedAt: null, bounceCount: 0, bounceReason: null },
                  {},
                ],
              },
            ],
          },
        },
      },
    },
  }
}

async function getVisibleTeamContacts(workspace: any) {
  const memberships = await BusinessMembership.find({
    workspaceId: workspace._id,
    status: "active",
    showEmailToCreators: true,
  }).select("userId ownMailboxId updatedAt createdAt").lean() as any[]
  if (!memberships.length) return { contacts: [], latestMembershipUpdate: 0 }

  const users = await User.find({ _id: { $in: memberships.map((member) => member.userId) }, role: "Business" })
    .select("email firstName username")
    .lean() as any[]
  const domain = normalizeEmail(process.env.MAIL_FROM_DOMAIN || "wecollably.com").replace(/^@/, "")
  const mailboxes = await BusinessMailbox.find({ _id: { $in: memberships.map((member) => member.ownMailboxId).filter(Boolean) }, isActive: { $ne: false }, isVisible: { $ne: false } })
    .select("_id address")
    .lean() as any[]
  const mailboxById = new Map(mailboxes.map((mailbox) => [String(mailbox._id), mailbox]))
  const userById = new Map(users.map((user) => [String(user._id), user]))
  const contacts = memberships.flatMap((member) => {
    const user = userById.get(String(member.userId))
    const accountEmail = normalizeEmail(user?.email)
    const ownMailbox = member.ownMailboxId ? mailboxById.get(String(member.ownMailboxId)) : null
    const email = ownMailbox?.address
      ? normalizeEmail(ownMailbox.address)
      : accountEmail.endsWith(`@${domain}`)
        ? accountEmail
        : user?.username ? `${String(user.username).trim().toLowerCase()}@${domain}` : ""
    if (!user || !EMAIL_PATTERN.test(email) || !email.endsWith(`@${domain}`)) return []
    const firstname = String(user.firstName || "").trim().split(/\s+/)[0]
    return [{ email, ...(firstname ? { firstname } : {}) }]
  })
  const latestMembershipUpdate = memberships.reduce((latest, member) => Math.max(latest, new Date(member.updatedAt || member.createdAt || 0).getTime()), 0)
  return { contacts, latestMembershipUpdate }
}

export async function syncWorkspaceBrand(workspace: any, logo?: { data: Buffer; mime: string } | null) {
  const internalDomains = internalEmailDomains()
  const [{ contacts: teamContacts, latestMembershipUpdate }, sharedMailbox] = await Promise.all([
    getVisibleTeamContacts(workspace),
    BusinessMailbox.findOne({ workspaceId: workspace._id, mailboxType: "workspace", isActive: true }).select("address").lean() as any,
  ])
  const listingUpdatedAt = new Date(Math.max(new Date(workspace.updatedAt || 0).getTime(), latestMembershipUpdate))
  const category = BUSINESS_CATEGORIES.includes(workspace.category) ? workspace.category : "Other"
  const categories = Array.isArray(workspace.categories)
    ? [...new Set(workspace.categories.filter((value: unknown): value is string => typeof value === "string" && (BUSINESS_CATEGORIES as readonly string[]).includes(value)))].slice(0, 2)
    : [category]
  const tags = [...new Set([...categories, ...(Array.isArray(workspace.tags) ? workspace.tags : [])]
    .map((tag: unknown) => String(tag || "").trim()).filter(Boolean))].slice(0, 6)
  let logoToSet = logo || null
  if (!logoToSet && workspace.hasLogo) {
    const mirroredLogoExists = await Brand.exists({ _id: workspace._id, sourceWorkspaceId: workspace._id, imageMime: { $type: "string" } })
    if (!mirroredLogoExists) {
      const source = await BusinessWorkspace.findById(workspace._id).select("+logoData +logoMime").lean() as any
      if (source?.logoData && source?.logoMime) {
        const raw = source.logoData
        const data = Buffer.isBuffer(raw) ? raw : raw?.buffer && Buffer.isBuffer(raw.buffer) ? raw.buffer : Buffer.from(raw)
        logoToSet = { data, mime: String(source.logoMime) }
      }
    }
  }
  const emailRows = businessBrandEmailList(workspace, teamContacts, String(sharedMailbox?.address || ""))
  const priorBrand = await Brand.findById(workspace._id)
    .select({ name: 1, description: 1, tags: 1, "aiContext.summary": 1, "aiContext.recentItems": 1, "aiContext.descriptionNeedsReview": 1, emailList: 1, emailVerificationHistory: 1 })
    .lean() as any
  const latestDeliveryByEmail = new Map<string, Date>()
  for (const row of [...(priorBrand?.emailVerificationHistory || []), ...(priorBrand?.emailList || [])]) {
    const email = normalizeEmail(row.email)
    if (isInternalPlatformEmail(email, internalDomains)) continue
    const deliveredAt = row.lastDeliveredAt ? new Date(row.lastDeliveredAt) : null
    if (!email || !deliveredAt || Number.isNaN(deliveredAt.getTime())) continue
    const current = latestDeliveryByEmail.get(email)
    if (!current || deliveredAt > current) latestDeliveryByEmail.set(email, deliveredAt)
  }

  // Recover badges already erased by an older sync: Message.status is also
  // updated by the authenticated Resend webhook, so it is a durable source
  // for the latest delivery date when the embedded Brand field was lost.
  const emailsNeedingRecovery = emailRows
    .map((row) => normalizeEmail(row.email))
    .filter((email) => email && !isInternalPlatformEmail(email, internalDomains) && !latestDeliveryByEmail.has(email))
  if (emailsNeedingRecovery.length) {
    const deliveredMessages = await Message.find({
      toAddress: { $in: emailsNeedingRecovery },
      provider: "resend",
      direction: "outbound",
      status: "delivered",
    })
      .select({ toAddress: 1, updatedAt: 1, createdAt: 1 })
      .sort({ updatedAt: -1 })
      .lean() as any[]
    for (const message of deliveredMessages) {
      const email = normalizeEmail(message.toAddress)
      if (!email || latestDeliveryByEmail.has(email)) continue
      const deliveredAt = new Date(message.updatedAt || message.createdAt)
      if (!Number.isNaN(deliveredAt.getTime())) latestDeliveryByEmail.set(email, deliveredAt)
    }
  }
  for (const row of emailRows) {
    if (!isInternalPlatformEmail(row.email, internalDomains) && !row.lastDeliveredAt) {
      row.lastDeliveredAt = latestDeliveryByEmail.get(normalizeEmail(row.email)) || null
    }
  }

  const update: Record<string, unknown> = {
    sourceWorkspaceId: workspace._id,
    sourceWorkspaceVisible: workspace.directoryVisible !== false,
    sourceWorkspaceUpdatedAt: listingUpdatedAt,
    sourceWorkspaceHasBanner: workspace.hasBanner === true,
    sourceWorkspaceHasCardBanner: workspace.hasCardBanner === true,
    name: workspace.name,
    nameLower: String(workspace.name || "").toLowerCase(),
    description: String(workspace.description || `${workspace.name} business profile.`).slice(0, BRAND_DESCRIPTION_MAX_LENGTH),
    tags: tags.length ? tags : [category],
  }
  const unset: Record<string, 1> = {}
  if (logoToSet) {
    update.imageData = logoToSet.data
    update.imageMime = logoToSet.mime
  } else if (!workspace.hasLogo) {
    unset.imageData = 1
    unset.imageMime = 1
  }
  // Keep emailList intact in this metadata update; it is rebuilt atomically
  // below so Resend delivery/bounce events survive every workspace sync.
  await Brand.updateOne(
    { _id: workspace._id },
    {
      $set: update,
      $setOnInsert: { emailList: [], emailVerificationHistory: [] },
      ...(Object.keys(unset).length ? { $unset: unset } : {}),
    },
    { upsert: true, setDefaultsOnInsert: true, runValidators: true },
  )

  await Brand.updateOne(
    { _id: workspace._id },
    [
      { $set: { emailVerificationHistory: verificationHistoryFromCurrentList(internalDomains), updatedAt: new Date() } },
      { $set: { emailList: synchronizedEmailList(emailRows, internalDomains) } },
    ] as any,
  )

  const syncedBrand: any = await Brand.findById(workspace._id)
    .select("name description tags aiContext.summary aiContext.recentItems aiContext.descriptionNeedsReview")
    .lean()
  if (syncedBrand && (!priorBrand || buildBrandKnowledgeText(priorBrand) !== buildBrandKnowledgeText(syncedBrand))) {
    try {
      await ensureBrandAiContextEmbedding(String(workspace._id), { force: true })
    } catch (error: any) {
      console.warn("[businessBrandSync] brand embedding refresh failed", error?.name || "embedding_error")
    }
  }
}

/** Idempotently materializes legacy workspaces as Creator-visible brand records. */
export async function syncBusinessBrandListings() {
  const workspaces = await BusinessWorkspace.find({ status: "active" })
    .select("name description category categories tags contactEmail contactEmailVisible contacts hasLogo hasBanner hasCardBanner directoryVisible updatedAt")
    .lean() as any[]
  if (!workspaces.length) return
  const brands = await Brand.find({ _id: { $in: workspaces.map((workspace) => workspace._id) } })
    .select("_id sourceWorkspaceId sourceWorkspaceUpdatedAt emailList.email emailVerificationHistory.email")
    .lean() as any[]
  const memberships = await BusinessMembership.find({ workspaceId: { $in: workspaces.map((workspace) => workspace._id) }, status: "active", showEmailToCreators: true })
    .select("workspaceId updatedAt createdAt")
    .lean() as any[]
  const latestMembershipUpdate = new Map<string, number>()
  for (const membership of memberships) {
    const workspaceId = String(membership.workspaceId)
    const updatedAt = new Date(membership.updatedAt || membership.createdAt || 0).getTime()
    latestMembershipUpdate.set(workspaceId, Math.max(latestMembershipUpdate.get(workspaceId) || 0, updatedAt))
  }
  const brandById = new Map(brands.map((brand) => [String(brand._id), brand]))
  for (const workspace of workspaces) {
    const brand = brandById.get(String(workspace._id))
    const workspaceUpdated = Math.max(new Date(workspace.updatedAt || 0).getTime(), latestMembershipUpdate.get(String(workspace._id)) || 0)
    const brandUpdated = brand?.sourceWorkspaceUpdatedAt ? new Date(brand.sourceWorkspaceUpdatedAt).getTime() : -1
    const historyEmails = new Set((brand?.emailVerificationHistory || []).map((entry: any) => normalizeEmail(entry.email)))
    const verificationHistoryIsBackfilled = (brand?.emailList || []).every((entry: any) => historyEmails.has(normalizeEmail(entry.email)))
    if (brand?.sourceWorkspaceId && brandUpdated === workspaceUpdated && verificationHistoryIsBackfilled) continue
    try {
      await syncWorkspaceBrand(workspace)
    } catch (error: any) {
      // Two first-time directory requests can race on the workspace-derived
      // Brand _id. Once one upsert wins, retry as a regular update.
      if (error?.code === 11000) {
        try {
          await syncWorkspaceBrand(workspace)
          continue
        } catch (retryError: any) {
          console.error(`[businessBrandSync] failed to sync workspace ${String(workspace._id)} after duplicate-key retry:`, retryError?.message || retryError)
          continue
        }
      }
      // One legacy or malformed workspace must not make the entire Creator
      // brand directory return 500; keep its current listing and sync others.
      console.error(`[businessBrandSync] failed to sync workspace ${String(workspace._id)}:`, error?.message || error)
    }
  }
}
