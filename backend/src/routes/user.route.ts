import { Router } from "express"
import { requireAdm, requireAuth } from "../middleware/requireAuth"
import { listUsers, updateMe } from "../controllers/user.controller"

const router = Router()

router.get("/me", requireAuth, (req, res) => {
    res.json({ ok: true })
})
router.get("/users-list", requireAuth, requireAdm, listUsers)

router.put("/me", requireAuth, updateMe)

export default router