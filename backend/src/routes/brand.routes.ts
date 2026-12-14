import { Router } from "express"
import {
  listBrands,
  getBrand,
  createBrand,
  updateBrand,
  deleteBrand,
  listBrandTagsCounts,
  uploadBrandImage,
  uploadBrandImageMiddleware,
  getBrandImageFile, // 👈 novo import
  getBrandAiResearch,
  refreshBrandAiContext,
  previewBrandAiContext,
} from "../controllers/brand.controller.js"
import { requireAuth, requireAdm } from "../middleware/requireAuth.js"
import { applyToBrandCampaign, listCreatorBrandCampaigns, withdrawCreatorCampaignApplication } from "../controllers/campaign.controller.js"

const router = Router()

// listas / consulta
router.get("/tags", listBrandTagsCounts)
router.get("/admin", requireAuth, requireAdm, listBrands)
router.get("/", listBrands)
router.get("/:brandId/campaigns", requireAuth, listCreatorBrandCampaigns)
router.post("/:brandId/campaigns/:campaignId/apply", requireAuth, applyToBrandCampaign)
router.delete("/campaign-applications/:applicationId", requireAuth, withdrawCreatorCampaignApplication)
router.get("/:id", getBrand)

// rota pública da imagem
// essa rota NÃO tem requireAuth porque o <img> no front precisa acessar direto
router.get("/:id/image/file", getBrandImageFile)

// admin (criar / editar / deletar brand)
router.post("/", requireAuth, requireAdm, createBrand)
router.put("/:id", requireAuth, requireAdm, updateBrand)
router.delete("/:id", requireAuth, requireAdm, deleteBrand)

// upload da imagem da brand (admin)
router.post(
  "/:id/image",
  requireAuth,
  requireAdm,
  uploadBrandImageMiddleware,
  uploadBrandImage
)

// admin-only sourced research; never returns the embedding vector.
router.get("/:id/ai-context", requireAuth, requireAdm, getBrandAiResearch)

// admin: refreshes sourced brand research without replacing description
router.post("/:id/ai-context/refresh", requireAuth, requireAdm, refreshBrandAiContext)

// admin: preview pra brand AINDA não salva — devolve summary sem persistir
router.post("/preview-ai-context", requireAuth, requireAdm, previewBrandAiContext)

export default router
