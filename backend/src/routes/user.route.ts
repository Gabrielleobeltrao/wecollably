import { Router } from "express"
import { requireAdm, requireAuth } from "../middleware/requireAuth.js"
import { listUsers, updateMe } from "../controllers/user.controller.js"

const router = Router()

router.get("/me", requireAuth, (_req, res) => {
  res.json({ ok: true })
})
router.get("/users-list", requireAuth, requireAdm, listUsers)
router.put("/me", requireAuth, updateMe)

export default router