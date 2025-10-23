import { Router } from "express"
import { requireAuth } from "../middleware/requireAuth.js"
import { upsertTemplate, deleteTemplate } from "../controllers/template.controller.js"

const router = Router()

router.post("/", requireAuth, upsertTemplate)
router.delete("/:id", requireAuth, deleteTemplate)

export default router