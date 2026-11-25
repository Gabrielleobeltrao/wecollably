import { Request, Response } from "express"
import { Brand } from "../models/brand.js"
import multer from "multer"
import sharp from "sharp"
import { getBrandAiContext, fetchBrandSummary } from "../services/brandAiContext.js"

/**
 * Recebe um buffer de imagem em qualquer formato suportado e devolve uma versão
 * WebP otimizada + redimensionada (max 1200x1200, sem ampliar).
 * Para GIF animado (pages > 1), retorna o original — sharp não converte animação bem.
 */
const MAX_IMAGE_PIXELS = 40_000_000
const MIME_TO_SHARP_FORMAT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/jpg": "jpeg",
  "image/webp": "webp",
  "image/gif": "gif",
}

async function processImageToWebP(buffer: Buffer, declaredMime: string): Promise<{ buffer: Buffer; mime: string }> {
  const expectedFormat = MIME_TO_SHARP_FORMAT[declaredMime.toLowerCase().split(";")[0].trim()]
  if (!expectedFormat) throw new Error("Invalid image type")

  // Validate bytes with the decoder instead of trusting the browser-supplied MIME.
  // A pixel cap also limits decompression-bomb style images.
  const metadata = await sharp(buffer, { limitInputPixels: MAX_IMAGE_PIXELS }).metadata()
  if (!metadata.format || metadata.format !== expectedFormat || !metadata.width || !metadata.height) {
    throw new Error("Image data does not match its declared type")
  }

  // Keep animated GIFs as GIF, but only after the actual image format was verified.
  if (metadata.format === "gif" && (metadata.pages || 1) > 1) {
    return { buffer, mime: "image/gif" }
  }

  const out = await sharp(buffer, { limitInputPixels: MAX_IMAGE_PIXELS })
    .rotate() // respeita EXIF orientation
    .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer()
  return { buffer: out, mime: "image/webp" }
}

// ============================
// UPLOAD MIDDLEWARE (MEMÓRIA)
// ============================
// agora não salvamos mais no filesystem da Render.
// o arquivo fica em req.file.buffer e vai pro Mongo.
export const uploadBrandImageMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (_req, file, cb) => {
    const ok = Object.prototype.hasOwnProperty.call(MIME_TO_SHARP_FORMAT, file.mimetype.toLowerCase().split(";")[0].trim())
    if (ok) cb(null, true)
    else cb(new Error("Invalid image type"))
  },
}).single("image")

// ============================
// HELPERS
// ============================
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
    .filter(Boolean) as { email: string; firstname?: string; pro?: boolean }[]

  const isValid = norm.every(e => /\S+@\S+\.\S+/.test(e.email))
  if (!isValid) throw new Error("One or more emails are invalid")
  return norm
}

// helper pra montar o objeto de resposta de uma Brand
// incluindo imageUrl calculado.
// IMPORTANTE: o binário (imageData / imageMime) NUNCA vai na resposta JSON —
// o frontend acessa via /brands/:id/image/file. Spreadar o Buffer inteiro aqui
// causava trafego de ~500KB-2MB por brand desnecessariamente.
function serializeBrand(doc: any, opts?: { includeBounced?: boolean }) {
  if (!doc) return doc
  // Presence flag: prefere imageData (quando o doc veio sem .select), cai pra imageMime
  // (quando a listagem exclui imageData mas inclui imageMime como indicador leve).
  const hasImage = !!doc.imageData || !!doc.imageMime
  const { imageData: _imageData, imageMime: _imageMime, ...rest } = doc
  // Filtra emails marcados como inválidos (bounced) — escondidos automaticamente
  // pra UI normal. Admin passa includeBounced=true pra ver o estado completo
  // (e mostrar ícone de "✗ inválido" pros que vieram com bouncedAt).
  const emailList = Array.isArray(rest.emailList)
    ? (opts?.includeBounced ? rest.emailList : rest.emailList.filter((e: any) => !e?.bouncedAt))
    : rest.emailList
  return {
    ...rest,
    emailList,
    imageUrl: hasImage ? `/brands/${doc._id.toString()}/image/file` : undefined,
  }
}

// ============================
// GET /brands
// ============================
export async function listBrands(req: Request, res: Response) {
  try {
    const {
      q,
      tags: tagsParam,
      email: emailFilter,
      page = "1",
      limit = "10",
      sortBy: sortByParam,
      tagsMode,
    } = req.query as Record<string, string>

    const pageNum  = Math.max(parseInt(page || "1", 10), 1)
    const limitNum = Math.min(Math.max(parseInt(limit || "10", 10), 1), 100)

    const filter: any = {}

    // busca textual
    if (q && q.trim()) {
      const term = q.trim().toLowerCase()
      const rxPrefix   = new RegExp("^" + escapeRegExp(term))
      const rxContains = new RegExp(escapeRegExp(term), "i")
      filter.$or = [
        { nameLower: rxPrefix },
        { description: { $regex: rxContains } },
      ]
    }

    // filtro de tags
    const tags = tagsParam
      ?.split(",")
      .map(s => s.trim())
      .filter(Boolean)
    const mode = tagsMode === "all" ? "all" : "any"
    if (tags?.length) {
      filter.tags = mode === "all"
        ? { $all: tags }
        : { $in: tags }
    }

    // filtro por email dentro de emailList
    if (emailFilter && emailFilter.trim()) {
      filter["emailList.email"] = {
        $regex: emailFilter.trim(),
        $options: "i",
      }
    }

    const allowedSorts = ["popular", "replyRate", "contacts", "newest", "name"]
    const sortBy = allowedSorts.includes(sortByParam) ? sortByParam : "popular"
    const skip = (pageNum - 1) * limitNum

    // Reply rate e quantidade de contatos precisam ser ordenados no banco
    // para manter a classificação correta entre todas as páginas.
    const rawDataQuery = sortBy === "replyRate" || sortBy === "contacts"
      ? Brand.aggregate([
          { $match: filter },
          {
            $addFields: {
              _replyRateSort: {
                $cond: [
                  { $gte: [{ $ifNull: ["$stats.conversationCount", 0] }, 3] },
                  {
                    $min: [
                      1,
                      {
                        $divide: [
                          { $ifNull: ["$stats.replyCount", 0] },
                          { $ifNull: ["$stats.conversationCount", 1] },
                        ],
                      },
                    ],
                  },
                  -1,
                ],
              },
              _contactCountSort: { $size: { $ifNull: ["$emailList", []] } },
            },
          },
          {
            $sort: sortBy === "replyRate"
              ? { _replyRateSort: -1, "stats.conversationCount": -1, createdAt: -1 }
              : { _contactCountSort: -1, createdAt: -1 },
          },
          { $skip: skip },
          { $limit: limitNum },
          { $project: { imageData: 0, _replyRateSort: 0, _contactCountSort: 0 } },
        ])
      : Brand.find(filter)
          // imageData é um Buffer pesado (centenas de KB a MB) — exclui da listagem;
          // o frontend baixa via /brands/:id/image/file. imageMime fica como flag de presença.
          .select({ imageData: 0 })
          .sort(
            sortBy === "newest" ? { createdAt: -1 }
              : sortBy === "name" ? { nameLower: 1, name: 1 }
                : { "stats.score": -1, createdAt: -1 },
          )
          .skip(skip)
          .limit(limitNum)
          .lean()

    const [rawData, total] = await Promise.all([
      rawDataQuery,
      Brand.countDocuments(filter),
    ])

    // injeta imageUrl calculada (admin pode passar includeBounced=true pra
    // ver emails marcados como inválidos)
    const includeBounced = String(req.query.includeBounced || "") === "true"
    const data = rawData.map((d) => serializeBrand(d, { includeBounced }))

    // popularThreshold: score do brand no 90º percentil entre os ativos
    // (stats.score > 0). Brand com score >= esse threshold ganha badge "Popular".
    // Dinâmico — adapta conforme o ecossistema cresce. Custo: 2 queries
    // indexadas que rodam em paralelo com o list principal (skips por _id).
    const activeCount = await Brand.countDocuments({ "stats.score": { $gt: 0 } })
    let popularThreshold = Infinity
    if (activeCount > 0) {
      // Top 10% — skipa 10% e pega o próximo (= 90th percentile descending)
      const skipPos = Math.floor(activeCount * 0.1)
      const top = await Brand.find({ "stats.score": { $gt: 0 } })
        .sort({ "stats.score": -1 })
        .skip(skipPos)
        .limit(1)
        .select({ "stats.score": 1 })
        .lean()
      popularThreshold = (top[0] as any)?.stats?.score ?? Infinity
    }

    return res.json({
      data,
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.ceil(total / limitNum) || 1,
      popularThreshold,
    })
  } catch {
    return res.status(500).json({ error: "Failed to list brands" })
  }
}

// ============================
// GET /brands/:id
// ============================
export async function getBrand(req: Request, res: Response) {
  try {
    const brand = await Brand.findById(req.params.id).lean()
    if (!brand) {
      return res.status(404).json({ error: "Brand not found" })
    }
    const includeBounced = String(req.query.includeBounced || "") === "true"
    return res.json(serializeBrand(brand, { includeBounced }))
  } catch {
    return res.status(400).json({ error: "Invalid id" })
  }
}

// ============================
// POST /brands (Admin)
// ============================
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
        error:
          "Invalid payload: name, description and exactly 2 tags are required",
      })
    }

    // normaliza lista de emails
    let emails: { email: string; firstname?: string; pro?: boolean }[] = []
    try {
      emails = normalizeEmailList(emailList)
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || "Invalid email list" })
    }

    const createdDoc = await Brand.create({
      name: name.trim(),
      description: description.trim(),
      tags: tags.map(t => t.trim()),
      emailList: emails,
    })

    const created = createdDoc.toObject()

    return res.status(201).json(serializeBrand(created))
  } catch {
    return res.status(500).json({ error: "Failed to create brand" })
  }
}

// ============================
// PUT /brands/:id (Admin)
// ============================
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
        return res
          .status(400)
          .json({ error: "tags must contain exactly 2 items" })
      }
      update.tags = tags.map(t => t.trim())
    }

    if (emailList) {
      try {
        update.emailList = normalizeEmailList(emailList)
      } catch (e: any) {
        return res
          .status(400)
          .json({ error: e?.message || "Invalid email list" })
      }
    }

    const updated = await Brand.findByIdAndUpdate(
      req.params.id,
      { $set: update },
      { new: true, runValidators: true }
    ).lean()

    if (!updated) {
      return res.status(404).json({ error: "Brand not found" })
    }

    return res.json(serializeBrand(updated))
  } catch {
    return res.status(400).json({ error: "Invalid id" })
  }
}

// ============================
// DELETE /brands/:id (Admin)
// ============================
export async function deleteBrand(req: Request, res: Response) {
  try {
    const removed = await Brand.findByIdAndDelete(req.params.id).lean()
    if (!removed) {
      return res.status(404).json({ error: "Brand not found" })
    }
    return res.json({ ok: true })
  } catch {
    return res.status(400).json({ error: "Invalid id" })
  }
}

// ============================
// GET /brands/tags
// ============================
export async function listBrandTagsCounts(req: Request, res: Response) {
  try {
    const { q, email: emailFilter, top } = req.query as Record<string, string>
    const limitTop = Math.min(
      Math.max(parseInt(top || "0", 10) || 0, 0),
      500
    )

    const match: any = {}

    if (q && q.trim()) {
      const term = q.trim().toLowerCase()
      const rxPrefix   = new RegExp("^" + escapeRegExp(term))
      const rxContains = new RegExp(escapeRegExp(term), "i")
      match.$or = [
        { nameLower: rxPrefix },
        { description: { $regex: rxContains } },
      ]
    }

    if (emailFilter && emailFilter.trim()) {
      match["emailList.email"] = {
        $regex: emailFilter.trim(),
        $options: "i",
      }
    }

    const pipeline: any[] = [
      { $match: match },
      { $unwind: "$tags" },
      { $group: { _id: "$tags", amount: { $sum: 1 } } },
      { $project: { _id: 0, id: "$_id", amount: 1 } },
      { $sort: { amount: -1, id: 1 } },
    ]
    if (limitTop > 0) {
      pipeline.push({ $limit: limitTop })
    }

    const data = await Brand.aggregate(pipeline)
    return res.json({
      data,
      totalDistinct: data.length,
    })
  } catch {
    return res.status(500).json({ error: "Failed to get brand tags" })
  }
}

// ============================
// POST /brands/:id/image (Admin)
// ============================
// salva a imagem no Mongo (imageData / imageMime)
export async function uploadBrandImage(req: Request, res: Response) {
  try {
    const { id } = req.params
    const file = req.file

    if (!file) {
      return res.status(400).json({ error: "No image uploaded" })
    }

    // Processa antes de salvar: WebP + resize (GIF anim passa raw)
    const processed = await processImageToWebP(file.buffer, file.mimetype)
    const finalMime = processed.mime

    const updatedBrand = await Brand.findByIdAndUpdate(
      id,
      {
        imageData: processed.buffer,
        imageMime: finalMime,
        updatedAt: new Date(),
      },
      { new: true, runValidators: true }
    ).lean()

    if (!updatedBrand) {
      return res.status(404).json({ error: "Brand not found" })
    }

    // muito importante: garantir que serializeBrand gere uma imageUrl estável
    // tipo `/brands/:id/image`
    return res.json(serializeBrand(updatedBrand))
  } catch (err: any) {
    return res.status(400).json({
      error: err?.message || "Failed to upload image",
    })
  }
}

// ============================
// GET /brands/:id/image/file
// ============================
// rota pública para servir o binário direto do Mongo
export async function getBrandImageFile(req: Request, res: Response) {
  try {
    const id = req.params.id
    const brand = await Brand.findById(id).lean()

    if (!brand || !brand.imageData) {
      return res.status(404).send("No image")
    }

    // brand.imageData pode ser:
    // - Buffer (ideal)
    // - { type: 'Buffer', data: number[] } (obj plain)
    // - BSON Binary (possui .buffer ou .data)
    //
    // vamos normalizar para Buffer com o máximo de segurança, sem deixar TS bravo.

    let imgBuffer: Buffer

    if (Buffer.isBuffer(brand.imageData)) {
      // caso mais comum
      imgBuffer = brand.imageData as Buffer
    } else {
      // vamos tentar várias formas de extrair os bytes
      const anyData = brand.imageData as any

      if (anyData?.buffer && Buffer.isBuffer(anyData.buffer)) {
        // pode ser algo tipo { buffer: <Buffer ...>, ... }
        imgBuffer = anyData.buffer as Buffer
      } else if (Array.isArray(anyData?.data)) {
        // pode ser algo tipo { type: 'Buffer', data: [12, 34, ...] }
        imgBuffer = Buffer.from(anyData.data)
      } else {
        // fallback hard: tenta construir direto
        imgBuffer = Buffer.from(anyData)
      }
    }

    res.setHeader("Content-Type", brand.imageMime || "application/octet-stream")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Cache-Control", "public, max-age=86400") // 1 dia cache

    return res.status(200).end(imgBuffer)
  } catch (e) {
    console.error("getBrandImageFile error", e)
    return res.status(400).send("Invalid id")
  }
}

// ============================
// POST /brands/:id/ai-context/refresh  (admin)
// ============================
// Força nova busca web do contexto da brand, ignorando o cache. Util pra
// invalidar manualmente quando a brand muda de posicionamento ou se desconfia
// do summary cacheado.
export async function refreshBrandAiContext(req: Request, res: Response) {
  try {
    const id = req.params.id
    const brand = await Brand.findById(id).lean()
    if (!brand) return res.status(404).json({ error: "brand_not_found" })

    const { summary, reason } = await getBrandAiContext(id, { force: true })
    if (!summary) {
      const fresh = await Brand.findById(id).lean()
      return res.status(502).json({
        error: "ai_context_unavailable",
        message: `Couldn't fetch fresh context (${reason || "unknown"}). Description unchanged.`,
        reason,
        description: (fresh as any)?.description ?? null,
        aiContext:   (fresh as any)?.aiContext   ?? null,
      })
    }

    const fresh = await Brand.findById(id).lean()
    return res.json({
      description: (fresh as any)?.description ?? summary,
      aiContext:   (fresh as any)?.aiContext   ?? null,
    })
  } catch (e: any) {
    console.error("refreshBrandAiContext error", e)
    return res.status(500).json({ error: "internal_error", message: e?.message })
  }
}

// ============================
// POST /brands/preview-ai-context  (admin)
// ============================
// Preview pra brand AINDA não salva. Aceita {name, tags}, faz a busca web e
// devolve o summary — sem persistir. O frontend usa pra pré-preencher o textarea
// de description antes do user clicar "Create brand".
export async function previewBrandAiContext(req: Request, res: Response) {
  try {
    const body = req.body || {}
    const name = String(body.name || "").trim()
    const tags = Array.isArray(body.tags) ? body.tags.filter((t: any) => typeof t === "string" && t.trim()) : []
    if (!name || name.length < 2) {
      return res.status(400).json({ error: "brand_name_required" })
    }
    const { summary, reason } = await fetchBrandSummary({ name, tags })
    if (!summary) {
      return res.status(502).json({
        error: "ai_context_unavailable",
        message: `Couldn't fetch context (${reason || "unknown"}).`,
        reason,
      })
    }
    return res.json({ summary })
  } catch (e: any) {
    console.error("previewBrandAiContext error", e)
    return res.status(500).json({ error: "internal_error", message: e?.message })
  }
}
