import { Router } from "express"
import { login, completeRegistration, signup, forgotPassword, resetPassword } from "../controllers/auth.controller.js"
import { requireAdm, requireAuth } from "../middleware/requireAuth.js"

const router = Router()

router.post("/signup", signup)
router.post("/complete-registration", completeRegistration)
router.post("/login", login)

router.post("/forgot", forgotPassword)
router.post("/reset", resetPassword)

router.get("/adm/brands", requireAuth, requireAdm, async (_req, res) => {
  res.json({ ok: true, data: [] })
})

export default router