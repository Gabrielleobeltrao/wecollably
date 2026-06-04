import { Router } from "express"
import rateLimit from "express-rate-limit"
import { requireAuth } from "../middleware/requireAuth.js"
import { upsertTemplate, deleteTemplate, aiGenerateTemplateHandler } from "../controllers/template.controller.js"

const router = Router()

// Limite específico pra AI: 30 calls/hora por IP (mitiga abuso e custo).
const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "rate_limited" },
})

router.post("/", requireAuth, upsertTemplate)
router.post("/ai-generate", requireAuth, aiLimiter, aiGenerateTemplateHandler)
router.delete("/:id", requireAuth, deleteTemplate)

export default router
