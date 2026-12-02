import { Router } from "express"
import { requireAuth } from "../middleware/requireAuth.js"
import {
  connectHandler,
  connectUrlHandler,
  callbackHandler,
  disconnectHandler,
  syncHandler,
} from "../controllers/social.controller.js"

const router = Router()

// Callback NÃO usa requireAuth — vem da plataforma; o state assinado autentica.
router.get("/social/:platform/callback", callbackHandler)

// Demais rotas exigem usuário logado.
router.get   ("/social/:platform/connect",    requireAuth, connectHandler)
router.get   ("/social/:platform/connect-url", requireAuth, connectUrlHandler)
router.post  ("/social/:platform/disconnect", requireAuth, disconnectHandler)
router.post  ("/social/:platform/sync",       requireAuth, syncHandler)

export default router
