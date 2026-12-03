import { Brand } from "../models/brand.js"
import { BusinessMembership } from "../models/businessMembership.js"
import { BUSINESS_CATEGORIES, BusinessWorkspace } from "../models/businessWorkspace.js"
import { User } from "../models/user.js"

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase()
}

function businessBrandEmailList(workspace: any, teamContacts: Array<{ email: string; firstname?: string }> = []) {
  const primaryEmail = normalizeEmail(workspace.contactEmail)
  const rows: Array<{ email: string; firstname?: string; pro: boolean }> = []
  if (workspace.contactEmailVisible !== false && EMAIL_PATTERN.test(primaryEmail)) rows.push({ email: primaryEmail, pro: false })
  const seen = new Set(rows.map((row) => row.email))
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

async function getVisibleTeamContacts(workspace: any) {
  const memberships = await BusinessMembership.find({
    workspaceId: workspace._id,
    status: "active",
    showEmailToCreators: true,
  }).select("userId updatedAt createdAt").lean() as any[]
  if (!memberships.length) return { contacts: [], latestMembershipUpdate: 0 }

  const users = await User.find({ _id: { $in: memberships.map((member) => member.userId) }, role: "Business" })
    .select("email firstName")
    .lean() as any[]
  const domain = normalizeEmail(process.env.MAIL_FROM_DOMAIN || "wecollably.com").replace(/^@/, "")
  const userById = new Map(users.map((user) => [String(user._id), user]))
  const contacts = memberships.flatMap((member) => {
    const user = userById.get(String(member.userId))
    const email = normalizeEmail(user?.email)
    if (!user || !EMAIL_PATTERN.test(email) || !email.endsWith(`@${domain}`)) return []
    const firstname = String(user.firstName || "").trim().split(/\s+/)[0]
    return [{ email, ...(firstname ? { firstname } : {}) }]
  })
  const latestMembershipUpdate = memberships.reduce((latest, member) => Math.max(latest, new Date(member.updatedAt || member.createdAt || 0).getTime()), 0)
  return { contacts, latestMembershipUpdate }
}

export async function syncWorkspaceBrand(workspace: any, logo?: { data: Buffer; mime: string } | null) {
  const { contacts: teamContacts, latestMembershipUpdate } = await getVisibleTeamContacts(workspace)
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
  const update: Record<string, unknown> = {
    sourceWorkspaceId: workspace._id,
    sourceWorkspaceUpdatedAt: listingUpdatedAt,
    sourceWorkspaceHasBanner: workspace.hasBanner === true,
    name: workspace.name,
    nameLower: String(workspace.name || "").toLowerCase(),
    description: String(workspace.description || `${workspace.name} business profile.`).slice(0, 3000),
    tags: tags.length ? tags : [category],
    emailList: businessBrandEmailList(workspace, teamContacts),
  }
  const unset: Record<string, 1> = {}
  if (logoToSet) {
    update.imageData = logoToSet.data
    update.imageMime = logoToSet.mime
  } else if (!workspace.hasLogo) {
    unset.imageData = 1
    unset.imageMime = 1
  }
  await Brand.updateOne(
    { _id: workspace._id },
    { $set: update, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
    { upsert: true, setDefaultsOnInsert: true, runValidators: true },
  )
}

/** Idempotently materializes legacy workspaces as Creator-visible brand records. */
export async function syncBusinessBrandListings() {
  const workspaces = await BusinessWorkspace.find({ status: "active" })
    .select("name description category categories tags contactEmail contactEmailVisible contacts hasLogo hasBanner updatedAt")
    .lean() as any[]
  if (!workspaces.length) return
  const brands = await Brand.find({ _id: { $in: workspaces.map((workspace) => workspace._id) } })
    .select("_id sourceWorkspaceId sourceWorkspaceUpdatedAt")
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
    if (brand?.sourceWorkspaceId && brandUpdated === workspaceUpdated) continue
    try {
      await syncWorkspaceBrand(workspace)
    } catch (error: any) {
      // Two first-time directory requests can race on the workspace-derived
      // Brand _id. Once one upsert wins, retry as a regular update.
      if (error?.code !== 11000) throw error
      await syncWorkspaceBrand(workspace)
    }
  }
}
