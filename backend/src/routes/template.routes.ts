// routes/templates.ts
import { Router } from "express"
import { requireAuth } from "../middleware/requireAuth"
import { upsertTemplate, deleteTemplate } from "../controllers/template.controller"

const router = Router()

router.post("/", requireAuth, upsertTemplate)
router.delete("/:id", requireAuth, deleteTemplate)

export default router