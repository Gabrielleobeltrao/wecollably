import { Router } from "express"
import rateLimit from "express-rate-limit"
import { requireAuth, requireAdm } from "../middleware/requireAuth.js"
import {
  createCreatorManagerConversation,
  decideCreatorManagerAction,
  deleteCreatorManagerConversation,
  getAdminAiTeamCatalog,
  getAdminAiTeamExecution,
  getAdminAiTeamUsage,
  getCreatorManagerConversation,
  getCreatorManagerSettings,
  listAdminAiTeamExecutions,
  listCreatorManagerConversations,
  renameCreatorManagerConversation,
  sendCreatorManagerMessage,
  updateCreatorManagerSettings,
} from "../controllers/aiTeam.controller.js"

const router = Router()
const managerWriteLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "manager_rate_limit_reached" },
})

router.get("/manager/settings", requireAuth, getCreatorManagerSettings)
router.put("/manager/settings", requireAuth, managerWriteLimiter, updateCreatorManagerSettings)
router.get("/manager/conversations", requireAuth, listCreatorManagerConversations)
router.post("/manager/conversations", requireAuth, managerWriteLimiter, createCreatorManagerConversation)
router.get("/manager/conversations/:id", requireAuth, getCreatorManagerConversation)
router.patch("/manager/conversations/:id", requireAuth, managerWriteLimiter, renameCreatorManagerConversation)
router.delete("/manager/conversations/:id", requireAuth, managerWriteLimiter, deleteCreatorManagerConversation)
router.post("/manager/conversations/:id/actions/:actionId", requireAuth, managerWriteLimiter, decideCreatorManagerAction)
router.post("/manager/conversations/:id/messages", requireAuth, managerWriteLimiter, sendCreatorManagerMessage)

router.get("/admin/catalog", requireAuth, requireAdm, getAdminAiTeamCatalog)
router.get("/admin/executions", requireAuth, requireAdm, listAdminAiTeamExecutions)
router.get("/admin/executions/:id", requireAuth, requireAdm, getAdminAiTeamExecution)
router.get("/admin/usage", requireAuth, requireAdm, getAdminAiTeamUsage)

export default router
