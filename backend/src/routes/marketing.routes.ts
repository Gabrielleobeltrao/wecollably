import { Router } from "express"
import rateLimit from "express-rate-limit"
import { requireAuth, requireAdm } from "../middleware/requireAuth.js"
import {
  listCampaigns, createCampaign, updateCampaign, sendCampaign, deleteCampaign, cancelCampaign, restoreCampaign, previewRecipients, getCampaignDetail, listCampaignSends,
  listTriggers, createTrigger, updateTrigger, deleteTrigger, runTrigger, getTriggerDetail, listTriggerSends,
  listTemplates, createTemplate, updateTemplate, deleteTemplate, aiGenerateMarketingTemplate,
  listAllMarketingSends, getMarketingStats,
  unsubscribe,
} from "../controllers/marketing.controller.js"
import {
  listAdminMailboxes, createAdminMailbox, archiveAdminMailbox,
  restoreAdminMailbox, deleteAdminMailbox, listAdminMailboxMessages, getAdminMailboxThread, sendAdminMailboxMessage, downloadAdminMailboxAttachment,
} from "../controllers/adminEmail.controller.js"
import { createEmailForm, createEmailFormLink, deleteEmailForm, getPublicEmailForm, listEmailFormResponses, listEmailForms, recordPublicEmailFormView, submitPublicEmailForm, updateEmailForm } from "../controllers/emailForms.controller.js"

const router = Router()
const publicFormLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false })

// Public — sem auth (URL com token identifica o user)
router.get("/unsub", unsubscribe)
router.get("/public/email-forms/:token", publicFormLimiter, getPublicEmailForm)
router.post("/public/email-forms/:token/view", publicFormLimiter, recordPublicEmailFormView)
router.post("/public/email-forms/:token/submit", publicFormLimiter, submitPublicEmailForm)

router.get("/admin/email-forms", requireAuth, requireAdm, (req, res) => listEmailForms(req, res, "admin"))
router.post("/admin/email-forms", requireAuth, requireAdm, (req, res) => createEmailForm(req, res, "admin"))
router.patch("/admin/email-forms/:formId", requireAuth, requireAdm, (req, res) => updateEmailForm(req, res, "admin"))
router.delete("/admin/email-forms/:formId", requireAuth, requireAdm, (req, res) => deleteEmailForm(req, res, "admin"))
router.post("/admin/email-forms/:formId/links", requireAuth, requireAdm, (req, res) => createEmailFormLink(req, res, "admin"))
router.get("/admin/email-form-responses", requireAuth, requireAdm, (req, res) => listEmailFormResponses(req, res, "admin"))

// Admin only — log agregado (broadcasts + triggers) pro dashboard
router.get   ("/admin/marketing/sends",            requireAuth, requireAdm, listAllMarketingSends)
router.get   ("/admin/marketing/stats",            requireAuth, requireAdm, getMarketingStats)

// Shared company addresses on the existing MAIL_FROM_DOMAIN. noreply is a
// protected send-only identity; custom aliases use the existing inbound hook.
router.get   ("/admin/marketing/mailboxes",                                      requireAuth, requireAdm, listAdminMailboxes)
router.post  ("/admin/marketing/mailboxes",                                      requireAuth, requireAdm, createAdminMailbox)
router.delete("/admin/marketing/mailboxes/:id",                                  requireAuth, requireAdm, archiveAdminMailbox)
router.post  ("/admin/marketing/mailboxes/:id/restore",                           requireAuth, requireAdm, restoreAdminMailbox)
router.delete("/admin/marketing/mailboxes/:id/permanent",                         requireAuth, requireAdm, deleteAdminMailbox)
router.get   ("/admin/marketing/mailboxes/:localPart/messages",                  requireAuth, requireAdm, listAdminMailboxMessages)
router.get   ("/admin/marketing/mailboxes/:localPart/messages/threads/:threadId", requireAuth, requireAdm, getAdminMailboxThread)
router.post  ("/admin/marketing/mailboxes/:localPart/messages",                 requireAuth, requireAdm, sendAdminMailboxMessage)
router.get   ("/admin/marketing/mailboxes/messages/:id/attachments/:idx",       requireAuth, requireAdm, downloadAdminMailboxAttachment)

// Admin only — broadcasts
router.get   ("/admin/marketing/campaigns",         requireAuth, requireAdm, listCampaigns)
router.post  ("/admin/marketing/campaigns",         requireAuth, requireAdm, createCampaign)
router.post  ("/admin/marketing/campaigns/preview", requireAuth, requireAdm, previewRecipients)
router.get   ("/admin/marketing/campaigns/:id",         requireAuth, requireAdm, getCampaignDetail)
router.get   ("/admin/marketing/campaigns/:id/sends",   requireAuth, requireAdm, listCampaignSends)
router.patch ("/admin/marketing/campaigns/:id",         requireAuth, requireAdm, updateCampaign)
router.post  ("/admin/marketing/campaigns/:id/send",    requireAuth, requireAdm, sendCampaign)
router.post  ("/admin/marketing/campaigns/:id/cancel",  requireAuth, requireAdm, cancelCampaign)
router.post  ("/admin/marketing/campaigns/:id/restore", requireAuth, requireAdm, restoreCampaign)
router.delete("/admin/marketing/campaigns/:id",         requireAuth, requireAdm, deleteCampaign)

// Admin only — triggers
router.get   ("/admin/marketing/triggers",         requireAuth, requireAdm, listTriggers)
router.post  ("/admin/marketing/triggers",         requireAuth, requireAdm, createTrigger)
router.get   ("/admin/marketing/triggers/:id",       requireAuth, requireAdm, getTriggerDetail)
router.get   ("/admin/marketing/triggers/:id/sends", requireAuth, requireAdm, listTriggerSends)
router.patch ("/admin/marketing/triggers/:id",       requireAuth, requireAdm, updateTrigger)
router.delete("/admin/marketing/triggers/:id",       requireAuth, requireAdm, deleteTrigger)
router.post  ("/admin/marketing/triggers/:id/run",   requireAuth, requireAdm, runTrigger)

// Admin only — reusable templates
router.get   ("/admin/marketing/templates",             requireAuth, requireAdm, listTemplates)
router.post  ("/admin/marketing/templates",             requireAuth, requireAdm, createTemplate)
router.post  ("/admin/marketing/templates/ai-generate", requireAuth, requireAdm, aiGenerateMarketingTemplate)
router.patch ("/admin/marketing/templates/:id",         requireAuth, requireAdm, updateTemplate)
router.delete("/admin/marketing/templates/:id",         requireAuth, requireAdm, deleteTemplate)

export default router
