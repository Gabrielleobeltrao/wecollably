import { Router } from "express"
import { suggestBrand } from "../controllers/support.controller.js"
import { requireAuth } from "../middleware/requireAuth.js"

const router = Router()

router.post("/support/brand-suggestion", requireAuth, suggestBrand)

export default router
