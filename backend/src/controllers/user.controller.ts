import { Request, Response } from "express"
import { User } from "../models/user.js"
import { sanitizeFollowupSettings } from "../lib/followupLimits.js"
import { validateUsername, normalizeUsername, isUsernameAvailable } from "../lib/username.js"

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

type BasicUpdates = {
  firstName?: string
  lastName?: string
  birthday?: string
  phone?: string
  country?: string
  city?: string
}

type FollowupSettingsUpdates = {
  enabled?: boolean
  delayDays?: number
  maxCount?: number
  monthlyLimit?: number | null
}

export async function getMe(req: Request, res: Response) {
  try {
    const authUser = (req as any).user
    const userId = authUser?._id
    if (!userId) {
      return res.status(401).json({ error: "unauthorized" })
    }

    // IMPORTANTE: sem .lean() para poder usar .toJSON() com o transform do schema
    const doc = await User.findById(userId)
    if (!doc) {
      return res.status(404).json({ error: "user_not_found" })
    }

    return res.json(doc.toJSON())
  } catch (e) {
    console.error("[GET /user/me] error:", e)
    return res.status(500).json({ error: "server_error" })
  }
}

type FollowupTemplateInput = { body: string }

export async function updateMe(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).send("unauthorized")

  const basic: BasicUpdates = {}
  if (typeof req.body.firstName === "string") basic.firstName = req.body.firstName
  if (typeof req.body.lastName === "string")  basic.lastName  = req.body.lastName
  if (typeof req.body.birthday === "string")  basic.birthday  = req.body.birthday
  if (typeof req.body.phone === "string")     basic.phone     = req.body.phone
  if (typeof req.body.country === "string")   basic.country   = req.body.country
  if (typeof req.body.city === "string")      basic.city      = req.body.city

  // Username (opcional): valida formato + unicidade antes de aceitar
  let usernameToSet: string | undefined
  if (typeof req.body.username === "string") {
    const next = normalizeUsername(req.body.username)
    const v = validateUsername(next)
    if (!v.ok) return res.status(400).json({ error: "invalid_username", reason: v.reason })
    const free = await isUsernameAvailable(next, String(authUser._id))
    if (!free) return res.status(409).json({ error: "username_taken" })
    usernameToSet = next
  }

  // Address subdoc (todos os campos opcionais — granular via dot-set)
  const addressSet: Record<string, string> = {}
  if (req.body?.address && typeof req.body.address === "object") {
    const a = req.body.address as Record<string, unknown>
    for (const key of ["street", "number", "complement", "neighborhood", "state", "zipCode"] as const) {
      if (typeof a[key] === "string") addressSet[`address.${key}`] = (a[key] as string).trim()
    }
  }

  let followupSettings: FollowupSettingsUpdates | undefined
  if (req.body && typeof req.body.followupSettings === "object") {
    followupSettings = sanitizeFollowupSettings(req.body.followupSettings)
  }

  let followupTemplates: FollowupTemplateInput[] | undefined
  if (Array.isArray(req.body?.followupTemplates)) {
    followupTemplates = (req.body.followupTemplates as any[])
      .map((t) => ({ body: String(t?.body || "").trim() }))
      .filter((t) => t.body.length > 0)
  }

  const $set: Record<string, any> = {}
  for (const [k, v] of Object.entries(basic)) {
    if (v !== undefined) $set[k] = v
  }
  for (const [k, v] of Object.entries(addressSet)) {
    $set[k] = v
  }
  if (usernameToSet)     $set.username = usernameToSet
  if (followupSettings)  $set["followupSettings"] = followupSettings
  if (followupTemplates) $set["followupTemplates"] = followupTemplates

  // creatorProfile (niche / contentStyle / bio / languages) — usados como
  // variáveis de template e exibidos como contexto pra brands.
  if (req.body?.creatorProfile && typeof req.body.creatorProfile === "object") {
    const cp = req.body.creatorProfile as any
    if (typeof cp.niche === "string")        $set["creatorProfile.niche"]        = cp.niche.trim()
    if (typeof cp.contentStyle === "string") $set["creatorProfile.contentStyle"] = cp.contentStyle.trim()
    if (typeof cp.bio === "string")          $set["creatorProfile.bio"]          = cp.bio.trim()
    if (Array.isArray(cp.languages)) {
      $set["creatorProfile.languages"] = cp.languages
        .map((l: any) => String(l || "").trim())
        .filter(Boolean)
    }
  }

  if (Object.keys($set).length === 0) {
    const doc = await User.findById(authUser._id)
    return res.json({ user: doc ? (doc as any).toJSON() : null })
  }

  try {
    const doc = await User.findByIdAndUpdate(
      authUser._id,
      { $set: $set as any },
      { new: true, runValidators: true }
    )
    return res.json({ user: doc ? (doc as any).toJSON() : null })
  } catch (err) {
    console.error("updateMe error:", err)
    return res.status(500).json({ error: "Failed to update profile" })
  }
}

/**
 * GET /user/username-available?username=foo
 * Retorna { available: true/false, reason?: string } pra validação ao vivo no form.
 */
export async function checkUsernameAvailability(req: Request, res: Response) {
  const authUser = (req as any).user
  const raw = typeof req.query.username === "string" ? req.query.username : ""
  const v = validateUsername(raw)
  if (!v.ok) return res.json({ available: false, reason: v.reason })
  const u = normalizeUsername(raw)
  const free = await isUsernameAvailable(u, authUser?._id ? String(authUser._id) : undefined)
  return res.json({ available: free, reason: free ? undefined : "username_taken", username: u })
}

export async function listUsers(req: Request, res: Response) {
  try {
    const page = Math.max(parseInt((req.query.page as string) ?? "1", 10) || 1, 1)
    const limit = Math.min(Math.max(parseInt((req.query.limit as string) ?? "20", 10) || 20, 1), 100)
    const qRaw = ((req.query.q as string) ?? "").trim()

    const filter: any = {}
    if (qRaw) {
      const rx = new RegExp(escapeRegex(qRaw), "i")
      filter.$or = [{ firstName: rx }, { lastName: rx }, { email: rx }]
    }

    const [rows, total] = await Promise.all([
      User.find(filter)
        .select("_id firstName lastName email")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean<{ _id: string; firstName?: string; lastName?: string; email: string }[]>(),
      User.countDocuments(filter),
    ])

    const items = rows.map((u) => ({
      id: String(u._id),
      name: [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.email || "Sem nome",
      email: u.email ?? "",
    }))

    const pages = Math.max(Math.ceil(total / limit), 1)
    return res.json({
      items,
      page,
      pages,
      total,
      limit,
      hasPrev: page > 1,
      hasNext: page < pages,
    })
  } catch (err) {
    console.error(err)
    return res.status(500).json({ error: "Failed to list users" })
  }
}