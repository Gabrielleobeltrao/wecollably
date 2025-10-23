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
} from "../controllers/brand.controller.js"
import { requireAuth, requireAdm } from "../middleware/requireAuth.js"

const router = Router()

router.get("/tags", listBrandTagsCounts)
router.get("/", listBrands)
router.get("/:id", getBrand)
router.post("/", requireAuth, requireAdm, createBrand)
router.put("/:id", requireAuth, requireAdm, updateBrand)
router.delete("/:id", requireAuth, requireAdm, deleteBrand)

router.post("/:id/image", requireAuth, requireAdm, uploadBrandImageMiddleware, uploadBrandImage)

export default router