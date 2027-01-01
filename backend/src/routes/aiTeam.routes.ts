import { Router, type RequestHandler } from "express"
import rateLimit from "express-rate-limit"
import multer from "multer"
import { requireAuth, requireAdm } from "../middleware/requireAuth.js"
import {
  createCreatorManagerConversation,
  decideCreatorManagerAction,
  deleteCreatorManagerConversation,
  getAdminAiTeamCatalog,
  getAdminAiTeamPlatformControl,
  getAdminAiTeamExecution,
  getAdminAiTeamBrandIntelligence,
  getAdminAiTeamUsage,
  getCreatorManagerConversation,
  getCreatorManagerPresencePreference,
  getCreatorManagerSettings,
  listCreatorManagerAssignments,
  listCreatorManagerCollabs,
  listCreatorManagerAssignmentRuns,
  streamCreatorManagerActivity,
  listAdminAiTeamExecutions,
  listCreatorManagerConversations,
  renameCreatorManagerConversation,
  sendCreatorManagerMessage,
  submitCreatorManagerExecutionFeedback,
  transcribeCreatorManagerAudio,
  updateAdminAiTeamPlatformControl,
  getAdminAiLearningPolicy,
  updateAdminAiLearningPolicy,
  getCreatorAiLearningConsent,
  updateCreatorAiLearningConsent,
  updateCreatorManagerSettings,
  updateCreatorManagerPresencePreference,
  updateCreatorManagerAssignment,
} from "../controllers/aiTeam.controller.js"
import {
  createAdminAiKnowledge,
  deleteAdminAiKnowledge,
  listAdminAiKnowledge,
  publishAdminAiKnowledge,
  unpublishAdminAiKnowledge,
  updateAdminAiKnowledge,
} from "../controllers/aiKnowledge.controller.js"
import { createLearningExample, getLearningAgents, getLearningFeedbackDetail, getLearningOverview, listLearningCreators, listLearningExamples, listLearningFeedback, reviewLearningFeedback, updateLearningExample } from "../controllers/aiLearningAdmin.controller.js"

const router = Router()
export const managerWriteLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "manager_rate_limit_reached" },
})
const managerTranscriptionLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "manager_transcription_rate_limit_reached" },
})
export const managerFeedbackLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 60,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "manager_feedback_rate_limit_reached" },
})
const managerAudioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 2 },
  fileFilter: (_req, file, callback) => {
    const mime = String(file.mimetype || "").toLowerCase().split(";")[0].trim()
    if (["audio/flac", "audio/m4a", "audio/mp3", "audio/mp4", "audio/mpeg", "audio/ogg", "audio/wav", "audio/webm", "audio/x-m4a", "audio/x-wav"].includes(mime)) callback(null, true)
    else callback(new Error("manager_audio_format_unsupported"))
  },
}).single("audio")
const handleManagerAudioUpload: RequestHandler = (req, res, next) => {
  managerAudioUpload(req, res, (error: any) => {
    if (!error) return next()
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "manager_audio_too_large", maxBytes: 15 * 1024 * 1024 })
    }
    if (error instanceof multer.MulterError) return res.status(400).json({ error: "manager_audio_invalid" })
    return res.status(415).json({ error: "manager_audio_format_unsupported" })
  })
}

router.get("/manager/settings", requireAuth, getCreatorManagerSettings)
router.put("/manager/settings", requireAuth, managerWriteLimiter, updateCreatorManagerSettings)
router.get("/manager/presence-preference", requireAuth, getCreatorManagerPresencePreference)
router.put("/manager/presence-preference", requireAuth, managerWriteLimiter, updateCreatorManagerPresencePreference)
router.get("/manager/assignments", requireAuth, listCreatorManagerAssignments)
router.get("/manager/collabs", requireAuth, listCreatorManagerCollabs)
router.get("/manager/assignments/:id/runs", requireAuth, listCreatorManagerAssignmentRuns)
router.get("/manager/activity", requireAuth, streamCreatorManagerActivity)
router.patch("/manager/assignments/:id", requireAuth, managerWriteLimiter, updateCreatorManagerAssignment)
router.get("/manager/conversations", requireAuth, listCreatorManagerConversations)
router.post("/manager/conversations", requireAuth, managerWriteLimiter, createCreatorManagerConversation)
router.get("/manager/conversations/:id", requireAuth, getCreatorManagerConversation)
router.patch("/manager/conversations/:id", requireAuth, managerWriteLimiter, renameCreatorManagerConversation)
router.delete("/manager/conversations/:id", requireAuth, managerWriteLimiter, deleteCreatorManagerConversation)
router.post("/manager/conversations/:id/actions/:actionId", requireAuth, managerWriteLimiter, decideCreatorManagerAction)
router.post("/manager/conversations/:id/messages", requireAuth, managerWriteLimiter, sendCreatorManagerMessage)
router.put("/manager/executions/:executionId/feedback", requireAuth, managerFeedbackLimiter, submitCreatorManagerExecutionFeedback)
router.get("/learning/consent", requireAuth, getCreatorAiLearningConsent)
router.put("/learning/consent", requireAuth, managerWriteLimiter, updateCreatorAiLearningConsent)
router.post("/manager/transcribe", requireAuth, managerTranscriptionLimiter, handleManagerAudioUpload, transcribeCreatorManagerAudio)

router.get("/admin/catalog", requireAuth, requireAdm, getAdminAiTeamCatalog)
router.get("/admin/brand-intelligence", requireAuth, requireAdm, getAdminAiTeamBrandIntelligence)
router.get("/admin/knowledge", requireAuth, requireAdm, listAdminAiKnowledge)
router.post("/admin/knowledge", requireAuth, requireAdm, managerWriteLimiter, createAdminAiKnowledge)
router.patch("/admin/knowledge/:id", requireAuth, requireAdm, managerWriteLimiter, updateAdminAiKnowledge)
router.post("/admin/knowledge/:id/publish", requireAuth, requireAdm, managerWriteLimiter, publishAdminAiKnowledge)
router.post("/admin/knowledge/:id/unpublish", requireAuth, requireAdm, managerWriteLimiter, unpublishAdminAiKnowledge)
router.delete("/admin/knowledge/:id", requireAuth, requireAdm, managerWriteLimiter, deleteAdminAiKnowledge)
router.get("/admin/executions", requireAuth, requireAdm, listAdminAiTeamExecutions)
router.get("/admin/executions/:id", requireAuth, requireAdm, getAdminAiTeamExecution)
router.get("/admin/usage", requireAuth, requireAdm, getAdminAiTeamUsage)
router.get("/admin/platform-control", requireAuth, requireAdm, getAdminAiTeamPlatformControl)
router.patch("/admin/platform-control", requireAuth, requireAdm, managerWriteLimiter, updateAdminAiTeamPlatformControl)
router.get("/admin/learning/:agentId/policy", requireAuth, requireAdm, getAdminAiLearningPolicy)
router.patch("/admin/learning/:agentId/policy", requireAuth, requireAdm, managerWriteLimiter, updateAdminAiLearningPolicy)
router.get("/admin/learning/overview", requireAuth, requireAdm, getLearningOverview)
router.get("/admin/learning/agents", requireAuth, requireAdm, getLearningAgents)
router.get("/admin/learning/feedback", requireAuth, requireAdm, listLearningFeedback)
router.get("/admin/learning/feedback/:id", requireAuth, requireAdm, getLearningFeedbackDetail)
router.patch("/admin/learning/feedback/:id/review", requireAuth, requireAdm, managerWriteLimiter, reviewLearningFeedback)
router.get("/admin/learning/examples", requireAuth, requireAdm, listLearningExamples)
router.post("/admin/learning/examples", requireAuth, requireAdm, managerWriteLimiter, createLearningExample)
router.patch("/admin/learning/examples/:id", requireAuth, requireAdm, managerWriteLimiter, updateLearningExample)
router.get("/admin/learning/creators", requireAuth, requireAdm, listLearningCreators)

export default router
