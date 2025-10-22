import { Router } from "express"
import { login, completeRegistration, forgotPassword, resetPassword } from "../controllers/auth.controller"
import { requireAdm, requireAuth } from "../middleware/requireAuth"

const router = Router()

router.post("/complete-registration", completeRegistration)
router.post("/login", login)

router.post("/forgot", forgotPassword)
router.post("/reset", resetPassword)

router.get("/adm/brands", requireAuth, requireAdm, async (req, res) => {
    res.json({ ok: true, data: [] })
})

export default router