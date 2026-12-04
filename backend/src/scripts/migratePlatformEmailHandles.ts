import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../bd.js"
import { Message } from "../models/message.js"
import { User } from "../models/user.js"
import { AdminEmailMailbox } from "../models/adminEmail.js"
import { BusinessMailbox } from "../models/businessMailbox.js"
import { BusinessWorkspace } from "../models/businessWorkspace.js"

function normalizeHandle(value: unknown) {
  return String(value || "").trim().toLowerCase()
}

function validHistoricalHandle(value: string) {
  return value.length > 0 && value.length <= 64 && /^[a-z0-9][a-z0-9._+-]*[a-z0-9]$|^[a-z0-9]$/.test(value)
}

async function main() {
  await connectDB()
  const domain = (process.env.MAIL_FROM_DOMAIN || "wecollably.com").trim().toLowerCase().replace(/^@/, "")
  if (!domain) throw new Error("MAIL_FROM_DOMAIN is required")

  const [users, adminMailboxes, businessMailboxes, workspaces] = await Promise.all([
    User.find({}).select("_id email username +reservedPlatformEmailHandles").lean() as any,
    AdminEmailMailbox.find({}).select("localPart").lean() as any,
    BusinessMailbox.find({}).select("localPart workspaceId").lean() as any,
    BusinessWorkspace.find({}).select("_id ownerUserId").lean() as any,
  ]) as [any[], any[], any[], any[]]
  const handlesByUser = new Map<string, Set<string>>()
  const userIdsByLoginHandle = new Map<string, Set<string>>()
  for (const user of users) {
    const key = String(user._id)
    const email = normalizeHandle(user.email)
    const suffix = `@${domain}`
    if (email.endsWith(suffix)) {
      const loginHandle = email.slice(0, -suffix.length)
      const owners = userIdsByLoginHandle.get(loginHandle) || new Set<string>()
      owners.add(key)
      userIdsByLoginHandle.set(loginHandle, owners)
    }
    const handles = new Set<string>()
    const current = normalizeHandle(user.username)
    if (current && validHistoricalHandle(current)) handles.add(current)
    for (const raw of Array.isArray(user.reservedPlatformEmailHandles) ? user.reservedPlatformEmailHandles : []) {
      const handle = normalizeHandle(raw)
      if (handle && validHistoricalHandle(handle)) handles.add(handle)
    }
    handlesByUser.set(key, handles)
  }

  const domainPattern = new RegExp(`@${domain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i")
  const historyCursor = Message.aggregate([
    { $match: { direction: "outbound", fromAddress: domainPattern } },
    { $project: {
      userId: 1,
      handle: { $toLower: { $arrayElemAt: [{ $split: ["$fromAddress", "@"] }, 0] } },
    } },
    { $match: { handle: { $type: "string", $ne: "" } } },
    { $group: { _id: "$userId", handles: { $addToSet: "$handle" } } },
  ]).allowDiskUse(true).cursor({ batchSize: 500 })

  for await (const row of historyCursor) {
    const handles = handlesByUser.get(String(row._id))
    if (!handles) continue
    for (const raw of row.handles || []) {
      const handle = normalizeHandle(raw)
      if (validHistoricalHandle(handle)) handles.add(handle)
    }
  }

  const ownersByHandle = new Map<string, string>()
  const collisions = new Map<string, Set<string>>()
  for (const [userId, handles] of handlesByUser) {
    for (const handle of handles) {
      const existingOwner = ownersByHandle.get(handle)
      if (existingOwner && existingOwner !== userId) {
        const owners = collisions.get(handle) || new Set<string>([existingOwner])
        owners.add(userId)
        collisions.set(handle, owners)
      } else {
        ownersByHandle.set(handle, userId)
      }
    }
  }
  const externalCollisions = new Set<string>()
  const adminLocalParts = new Set(adminMailboxes.map((mailbox: any) => normalizeHandle(mailbox.localPart)))
  const workspaceOwnerById = new Map(workspaces.map((workspace: any) => [String(workspace._id), String(workspace.ownerUserId || "")]))
  const businessMailboxOwners = new Map<string, Set<string>>()
  for (const mailbox of businessMailboxes) {
    const localPart = normalizeHandle(mailbox.localPart)
    const ownerId = workspaceOwnerById.get(String(mailbox.workspaceId)) || ""
    const owners = businessMailboxOwners.get(localPart) || new Set<string>()
    if (ownerId) owners.add(ownerId)
    businessMailboxOwners.set(localPart, owners)
  }
  for (const [handle, ownerId] of ownersByHandle) {
    const loginOwners = userIdsByLoginHandle.get(handle) || new Set<string>()
    if ([...loginOwners].some((loginOwnerId) => loginOwnerId !== ownerId)) {
      externalCollisions.add(`${handle}: conflicts with another account’s @${domain} login email`)
    }
    if (adminLocalParts.has(handle)) {
      externalCollisions.add(`${handle}: conflicts with an Email Center sender address`)
    }
    const mailboxOwners = businessMailboxOwners.get(handle)
    if (mailboxOwners && [...mailboxOwners].some((mailboxOwnerId) => mailboxOwnerId !== ownerId)) {
      externalCollisions.add(`${handle}: conflicts with a Business mailbox`)
    }
  }
  if (collisions.size || externalCollisions.size) {
    const userCollisions = [...collisions.entries()].slice(0, 20).map(([handle, owners]) => `${handle}: ${[...owners].join(", ")}`)
    const examples = [...userCollisions, ...[...externalCollisions].slice(0, 20)]
    throw new Error(`Historical platform email handles conflict with another account or mailbox. Resolve these before migration:\n${examples.join("\n")}`)
  }

  const plannedUpdates = [...handlesByUser.entries()].filter(([, handles]) => handles.size > 0)
  console.log(`[platform email handles] ${users.length} users scanned; ${plannedUpdates.length} accounts have handles; no conflicts found.`)
  if (!process.argv.includes("--apply")) {
    console.log("Dry run only. Re-run with --apply to reserve the current and historically used sender addresses and build the unique index.")
    return
  }

  for (let offset = 0; offset < plannedUpdates.length; offset += 500) {
    const batch = plannedUpdates.slice(offset, offset + 500)
    await User.bulkWrite(batch.map(([userId, handles]) => ({
      updateOne: {
        filter: { _id: new mongoose.Types.ObjectId(userId) },
        update: { $set: { reservedPlatformEmailHandles: [...handles] } },
      },
    })), { ordered: true })
  }

  await User.collection.createIndex(
    { reservedPlatformEmailHandles: 1 },
    { unique: true, sparse: true, background: true, name: "unique_reserved_platform_email_handles" },
  )
  console.log(`[platform email handles] Reserved handles for ${plannedUpdates.length} accounts and created the unique index.`)
}

main()
  .catch((error) => {
    console.error("[platform email handles] migration failed:", error?.message || error)
    process.exitCode = 1
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => undefined)
  })
