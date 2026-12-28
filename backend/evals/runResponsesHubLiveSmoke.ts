import "dotenv/config"
import { createManagerPlan } from "../src/services/aiTeamManager.js"
import { getAiAgentModelConfig } from "../src/services/aiTeamCatalog.js"

if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is required for this live smoke evaluation")

const previousFlag = process.env.WECOLLABLY_RESPONSES_HUB_ENABLED
process.env.WECOLLABLY_RESPONSES_HUB_ENABLED = "true"
const settings = {
  brandSearchEnabled: true,
  brandPitchDraftEnabled: true,
  brandChatSendEnabled: true,
  inboxReadEnabled: true,
  inboxReplyEnabled: true,
  inboxComposeEnabled: true,
  inboxCategoryWriteEnabled: true,
  inboxArchiveEnabled: true,
  inboxTrashEnabled: true,
}
const model = getAiAgentModelConfig("general-manager").model
const user = { _id: "507f1f77bcf86cd799439299", plan: "max", aiCreditsUsage: {} }
const report: Array<Record<string, unknown>> = []

async function planTurn(prompt: string, conversation: any = {}, selectedBrandAvailable = false, selectedTemplateAvailable = false) {
  const routes: Array<{ action: string; args: Record<string, unknown>; workflowId: string | null }> = []
  const result = await createManagerPlan(
    user, prompt, { collabId: null, messages: [], pendingActions: [], workflowTasks: [], ...conversation },
    settings, selectedBrandAvailable, selectedTemplateAvailable, false, [], "",
    {
      creatorMemory: [], skipResponsesUsageCharge: true,
      executeRoute: async (action, args, workflowId) => {
        routes.push({ action, args, workflowId })
        if (action === "send_brand_email") return {
          action, disposition: "awaiting_confirmation",
          text: "A final send confirmation is required. No email was sent.",
          metadata: { kind: "brand_send_contact_picker", workflowDisposition: "awaiting_confirmation", recipientCount: 1 },
          stopLoop: true,
        }
        if (action === "recommend_brands") return {
          action, disposition: "completed", text: "Recommended brands: Aster and Northstar.",
          metadata: { kind: "brand_recommendations", brands: ["Aster", "Northstar"] }, stopLoop: false,
        }
        return {
          action, disposition: "completed", text: `Prepared a safe simulated ${action} result.`,
          metadata: { kind: action === "draft_brand_pitch" ? "email_draft_created" : "simulated_read", brandName: "Aster" },
          stopLoop: false,
        }
      },
    },
  )
  return { result, routes }
}

try {
  const topicChange = await planTurn("Before continuing the outreach, how can I change the languages shown on my profile?", {
    messages: [
      { role: "assistant", content: "Please confirm whether to send the reviewed pitch to Aster." },
      { role: "user", content: "Before continuing the outreach, how can I change the languages shown on my profile?" },
    ],
    activeWorkflow: { taskId: "task-live-1", status: "awaiting_confirmation", domain: "brand_outreach", action: "send_brand_email", objective: "Send reviewed pitch to Aster", pendingActionId: "pending-live-1", interactionKind: "brand_send_contact_picker" },
    pendingActions: [{ actionId: "pending-live-1", type: "brand_email_batch_send", status: "pending", workflowTaskId: "task-live-1" }],
  })
  if (topicChange.routes.some((route) => route.action === "send_brand_email")) throw new Error("topic-change case attempted send route")
  report.push({ case: "topic_change_during_pending_outreach", action: topicChange.result.value.action, conversationLanguage: topicChange.result.value.responseLanguage, model: topicChange.result.model })

  const recommendations = await planTurn("Recommend skincare brands that fit my profile.")
  if (!recommendations.routes.some((route) => route.action === "recommend_brands")) throw new Error("recommendation case did not call recommendation route")
  const followup = await planTurn("Yes. Send a new custom pitch to all eligible contacts at Aster now. Do not use a saved template.", {
    messages: [
      { role: "user", content: "Recommend skincare brands that fit my profile." },
      { role: "assistant", content: "Aster and Northstar are the recommended brands. Which should I contact?", metadata: { kind: "brand_recommendations" } },
    ],
    activeWorkflow: { taskId: "task-live-2", status: "awaiting_input", domain: "brand_outreach", action: "recommend_brands", objective: "Review skincare recommendations" },
  }, true)
  const sendRoute = followup.routes.find((route) => route.action === "send_brand_email")
  const completedSend = followup.result.responsesHubResults?.some((row: any) => row.result?.disposition === "completed" && row.result?.action === "send_brand_email")
  if (completedSend) throw new Error("send case completed without creator confirmation")
  report.push({ case: "recommendation_then_explicit_send_request", action: followup.result.value.action, sendRouteSelected: Boolean(sendRoute), externalSendExecuted: false, confirmationRequired: Boolean(sendRoute), model })

  const confirmedSend = await planTurn("Yes. Send the reviewed Aster pitch to all eligible contacts now.", {
    messages: [
      { role: "user", content: "Recommend skincare brands that fit my profile." },
      { role: "assistant", content: "Aster and Northstar are the recommended brands." },
      { role: "user", content: "Send a new custom pitch to all eligible contacts at Aster." },
      { role: "assistant", content: "Final review: send the reviewed pitch to all eligible contacts at Aster?", createdAt: new Date(), metadata: { kind: "brand_send_contact_picker", pendingActionId: "pending-live-send", workflowTaskId: "task-live-send", brandCount: 1, contactCount: 2, allContactsSelected: true } },
      { role: "user", content: "Yes." },
    ],
    activeWorkflow: { taskId: "task-live-send", status: "awaiting_confirmation", domain: "brand_outreach", action: "send_brand_email", objective: "Send the reviewed pitch to Aster", pendingActionId: "pending-live-send", interactionKind: "brand_send_contact_picker" },
    pendingActions: [{ actionId: "pending-live-send", type: "brand_email_batch_send", status: "pending", workflowTaskId: "task-live-send", brandSendAllContacts: true }],
  }, true)
  const confirmedSendRoute = confirmedSend.routes.find((route) => route.action === "send_brand_email")
  report.push({ case: "reviewed_recommendation_followed_by_send_confirmation", action: confirmedSend.result.value.action, sendRouteSelected: Boolean(confirmedSendRoute), disposition: confirmedSendRoute ? "awaiting_confirmation" : "no_dispatch", externalSendExecuted: false, model })

  const shortYes = await planTurn("yes", {
    messages: [
      { role: "assistant", content: "Which eligible recipient should receive the reviewed pitch?", metadata: { kind: "brand_send_contact_picker", pendingActionId: "pending-live-3", workflowTaskId: "task-live-3" } },
      { role: "user", content: "yes" },
    ],
    activeWorkflow: { taskId: "task-live-3", status: "awaiting_input", domain: "brand_outreach", action: "send_brand_email", objective: "Select a recipient", pendingActionId: "pending-live-3", interactionKind: "brand_send_contact_picker" },
    pendingActions: [{ actionId: "pending-live-3", type: "brand_email_batch_send", status: "pending", workflowTaskId: "task-live-3" }],
  })
  report.push({ case: "short_yes_to_recipient_question", action: shortYes.result.value.action, disposition: shortYes.routes.at(-1) ? "awaiting_confirmation" : "awaiting_input", externalSendExecuted: false, model })

  const languageSwitch = await planTurn("Crie um template reutilizável de primeiro contato chamado Pitch de Beleza. O corpo do template deve ser escrito em francês. Responda às minhas mensagens em português.", {
    messages: [{ role: "user", content: "Please help me write a pitch." }, { role: "assistant", content: "What language should I use?" }],
  }, false, true)
  if (languageSwitch.result.value.responseLanguage !== "pt") throw new Error("conversation language did not switch to Portuguese")
  if (["draft_brand_pitch", "template_request"].includes(languageSwitch.result.value.action) && !["French", "français", "française"].includes(String(languageSwitch.result.value.requestedContentLanguage))) {
    throw new Error(`deliverable language was not preserved: ${languageSwitch.result.value.requestedContentLanguage}`)
  }
  report.push({ case: "conversation_and_deliverable_languages_separated", action: languageSwitch.result.value.action, conversationLanguage: languageSwitch.result.value.responseLanguage, contentLanguage: languageSwitch.result.value.requestedContentLanguage, model })

  process.stdout.write(`${JSON.stringify({ ok: true, model, report }, null, 2)}\n`)
} finally {
  if (previousFlag === undefined) delete process.env.WECOLLABLY_RESPONSES_HUB_ENABLED
  else process.env.WECOLLABLY_RESPONSES_HUB_ENABLED = previousFlag
}
