// controllers/brand.ts
import { Request, Response } from "express"
import { Brand } from "../models/brand"

// ===== Upload (imagem) =====
import multer from "multer"
import path from "path"
import fs from "fs"

// garante a pasta uploads/brands
const uploadDir = path.join(process.cwd(), "uploads", "brands")
fs.mkdirSync(uploadDir, { recursive: true })

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "")
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`)
  },
})

export const uploadBrandImageMiddleware = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
  fileFilter: (_req, file, cb) => {
    const ok = /image\/(png|jpe?g|webp|gif)/.test(file.mimetype)
    if (ok) {
      cb(null, true)   // primeiro parâmetro é o erro (null), segundo é se aceita
    } else {
      cb(new Error("Invalid image type"))
    }
  },  
}).single("image") // campo "image" no form

export async function uploadBrandImage(req: Request, res: Response) {
  try {
    const id = req.params.id
    if (!req.file) return res.status(400).json({ error: "No image uploaded" })

    // caminho público servido pelo app: /uploads
    const rel = `/uploads/brands/${req.file.filename}`

    const updated = await Brand.findByIdAndUpdate(
      id,
      { $set: { imageUrl: rel } },
      { new: true, runValidators: true }
    ).lean()

    if (!updated) return res.status(404).json({ error: "Brand not found" })
    return res.json(updated)
  } catch (e: any) {
    return res.status(400).json({ error: e?.message || "Failed to upload image" })
  }
}

// --- Utils -------------------------------------------------------------

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

type IncomingEmail = string | { email: string; firstname?: string; pro?: boolean }

function normalizeEmailList(input?: IncomingEmail[]) {
  const arr = Array.isArray(input) ? input : []
  const norm = arr
    .map(item => {
      const obj = typeof item === "string" ? { email: item } : item
      const email = String(obj.email || "").toLowerCase().trim()
      const firstname = obj.firstname?.trim()
      const pro = Boolean(obj.pro)
      return email ? { email, firstname, pro } : null
    })
    .filter(Boolean) as { email: string; firstname?: string }[]

  // validação simples de e-mail
  const isValid = norm.every(e => /\S+@\S+\.\S+/.test(e.email))
  if (!isValid) throw new Error("One or more emails are invalid")

  return norm
}

// --- Controllers -------------------------------------------------------

// GET /brands?q=&tags=tag1,tag2&email=@gmail.com&page=1&limit=10&tagsMode=any|all
export async function listBrands(req: Request, res: Response) {
  try {
    const {
      q,
      tags: tagsParam,
      email: emailFilter,
      page = "1",
      limit = "10",
      tagsMode,
    } = req.query as Record<string, string>

    const pageNum  = Math.max(parseInt(page || "1", 10), 1)
    const limitNum = Math.min(Math.max(parseInt(limit || "10", 10), 1), 100)

    const filter: any = {}

    // 🔎 Busca: prefixo em nameLower + fallback contains em description
    if (q && q.trim()) {
      const term = q.trim().toLowerCase()
      const rxPrefix   = new RegExp("^" + escapeRegExp(term))
      const rxContains = new RegExp(escapeRegExp(term), "i")
      filter.$or = [
        { nameLower: rxPrefix },
        { description: { $regex: rxContains } },
      ]
    }

    // tags: OR por padrão; AND se ?tagsMode=all
    const tags = tagsParam?.split(",").map(s => s.trim()).filter(Boolean)
    const mode = tagsMode === "all" ? "all" : "any"
    if (tags?.length) {
      filter.tags = mode === "all" ? { $all: tags } : { $in: tags }
    }

    // filtro por email dentro do subdocumento
    if (emailFilter && emailFilter.trim()) {
      filter["emailList.email"] = { $regex: emailFilter.trim(), $options: "i" }
    }

    const [data, total] = await Promise.all([
      Brand.find(filter)
        .sort({ createdAt: -1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum)
        .lean(),
      Brand.countDocuments(filter),
    ])

    return res.json({
      data,
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.ceil(total / limitNum) || 1,
    })
  } catch {
    return res.status(500).json({ error: "Failed to list brands" })
  }
}

// GET /brands/:id
export async function getBrand(req: Request, res: Response) {
  try {
    const brand = await Brand.findById(req.params.id).lean()
    if (!brand) return res.status(404).json({ error: "Brand not found" })
    return res.json(brand)
  } catch {
    return res.status(400).json({ error: "Invalid id" })
  }
}

// POST /brands (Admin)
export async function createBrand(req: Request, res: Response) {
  try {
    const { name, description, tags, emailList } = req.body as {
      name?: string
      description?: string
      tags?: string[]
      emailList?: IncomingEmail[]
    }

    if (!name || !description || !Array.isArray(tags) || tags.length !== 2) {
      return res.status(400).json({
        error: "Invalid payload: name, description and exactly 2 tags are required",
      })
    }

    let emails: { email: string; firstname?: string; pro?: boolean }[] = []
    try {
      emails = normalizeEmailList(emailList)
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || "Invalid email list" })
    }

    const created = await Brand.create({
      name: name.trim(),
      description: description.trim(),
      tags: tags.map(t => t.trim()),
      emailList: emails,
    })

    return res.status(201).json(created)
  } catch {
    return res.status(500).json({ error: "Failed to create brand" })
  }
}

// PUT /brands/:id (Admin)
export async function updateBrand(req: Request, res: Response) {
  try {
    const { name, description, tags, emailList } = req.body as {
      name?: string
      description?: string
      tags?: string[]
      emailList?: IncomingEmail[]
    }

    const update: any = {}
    if (name) update.name = name.trim()
    if (description) update.description = description.trim()

    if (tags) {
      if (!Array.isArray(tags) || tags.length !== 2) {
        return res.status(400).json({ error: "tags must contain exactly 2 items" })
      }
      update.tags = tags.map(t => t.trim())
    }

    if (emailList) {
      try {
        update.emailList = normalizeEmailList(emailList)
      } catch (e: any) {
        return res.status(400).json({ error: e?.message || "Invalid email list" })
      }
    }

    const updated = await Brand.findByIdAndUpdate(
      req.params.id,
      { $set: update },
      { new: true, runValidators: true }
    ).lean()

    if (!updated) return res.status(404).json({ error: "Brand not found" })
    return res.json(updated)
  } catch {
    return res.status(400).json({ error: "Invalid id" })
  }
}

// DELETE /brands/:id (Admin)
export async function deleteBrand(req: Request, res: Response) {
  try {
    const removed = await Brand.findByIdAndDelete(req.params.id).lean()
    if (!removed) return res.status(404).json({ error: "Brand not found" })
    return res.json({ ok: true })
  } catch {
    return res.status(400).json({ error: "Invalid id" })
  }
}

// --- Tags -------------------------------------------------------
export async function listBrandTagsCounts(req: Request, res: Response) {
  try {
    const { q, email: emailFilter, top } = req.query as Record<string, string>
    const limitTop = Math.min(Math.max(parseInt(top || "0", 10) || 0, 0), 500)

    const match: any = {}

    // busca por nome (prefixo) e descrição (contains)
    if (q && q.trim()) {
      const term = q.trim().toLowerCase()
      const rxPrefix   = new RegExp("^" + escapeRegExp(term))
      const rxContains = new RegExp(escapeRegExp(term), "i")
      match.$or = [
        { nameLower: rxPrefix },
        { description: { $regex: rxContains } },
      ]
    }

    // filtro por e-mail dentro do subdocumento
    if (emailFilter && emailFilter.trim()) {
      match["emailList.email"] = { $regex: emailFilter.trim(), $options: "i" }
    }

    const pipeline: any[] = [
      { $match: match },
      { $unwind: "$tags" },
      { $group: { _id: "$tags", amount: { $sum: 1 } } },
      { $project: { _id: 0, id: "$_id", amount: 1 } },
      { $sort: { amount: -1, id: 1 } },
    ]
    if (limitTop > 0) pipeline.push({ $limit: limitTop })

    const data = await Brand.aggregate(pipeline)
    return res.json({ data, totalDistinct: data.length })
  } catch (e) {
    return res.status(500).json({ error: "Failed to get brand tags" })
  }
}