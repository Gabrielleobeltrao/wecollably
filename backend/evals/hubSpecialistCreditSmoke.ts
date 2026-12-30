import "dotenv/config"
import mongoose from "mongoose"

if (process.env.HUB_SMOKE_USE_ISOLATED_DATABASE !== "true") throw new Error("Set HUB_SMOKE_USE_ISOLATED_DATABASE=true to create and drop a temporary database")
if (!process.env.OPENAI_API_KEY || !process.env.MONGO_URI) throw new Error("OPENAI_API_KEY and MONGO_URI are required")

const databaseName = `wc_hub_spec_${Date.now()}`
const mongoUrl = new URL(process.env.MONGO_URI)
mongoUrl.pathname = `/${databaseName}`
process.env.MONGO_URI = mongoUrl.toString()

const [
  { User }, { Brand }, { BusinessCampaign }, { Conversation }, { Message },
  { AiTeamConversation }, { AiTeamSettings }, { createLlmFirstResponsesHubTools },
  { sendCreatorManagerMessage }, { aiGenerateTemplateHandler },
] = await Promise.all([
  import("../src/models/user.js"), import("../src/models/brand.js"), import("../src/models/businessCampaign.js"),
  import("../src/models/conversation.js"), import("../src/models/message.js"),
  import("../src/models/aiTeamConversation.js"), import("../src/models/aiTeamSettings.js"),
  import("../src/services/aiTeamManager.js"), import("../src/controllers/aiTeam.controller.js"),
  import("../src/controllers/template.controller.js"),
])

await mongoose.connect(process.env.MONGO_URI)
try {
  const userId = new mongoose.Types.ObjectId()
  const user = await User.create({
    _id: userId, email: `specialist-smoke-${userId}@example.invalid`, role: "Creator", plan: "max",
    username: `hss-${userId.toString().slice(-12)}`, planGrantedAt: new Date(),
    firstName: "Synthetic", niche: "pottery", bio: "I make handmade pottery and share practical tutorials.",
  })
  const createdAt = new Date(Date.now() - 60_000)
  const brand = await Brand.create({ name: "Synthetic Ceramic Studio", description: "A synthetic pottery brand for isolated AI smoke tests.", tags: ["home", "ceramics"], sourceWorkspaceVisible: true, creatorDirectoryVisibilityOverride: true, emailList: [] })
  const workspaceId = new mongoose.Types.ObjectId()
  const campaign = await BusinessCampaign.create({
    workspaceId, brandId: brand._id, createdByUserId: String(userId), title: "Synthetic pottery tutorial campaign",
    description: "Seeking a creator to produce a practical pottery tutorial video.", compensation: { type: "paid", minUsd: 250, maxUsd: 400, details: "Synthetic test offer" },
    deliverables: ["video"], creatorSlots: 4, acceptedCount: 0, applicationDeadline: new Date(Date.now() + 7 * 86_400_000), status: "open",
  })
  const inboxConversation = await Conversation.create({ userId, brandId: brand._id, brandEmail: "brand@example.invalid", replyAddress: `reply-${userId}@example.invalid`, subject: "Synthetic Maven Proposal", status: "open", lastMessageAt: createdAt, deletedAt: null, unreadCount: 1 })
  await Message.create({
    conversationId: inboxConversation._id, userId, direction: "inbound", fromAddress: "brand@example.invalid", toAddress: "creator@example.invalid",
    subject: "Synthetic Maven Proposal", text: "We can offer $300 for one pottery tutorial video, organic usage only, with two rounds of revisions and payment net 30.",
    status: "received", createdAt,
  })
  const hubConversationId = new mongoose.Types.ObjectId()
  await AiTeamConversation.create({ _id: hubConversationId, userId, collabId: null, title: "Isolated specialist smoke", messages: [], pendingActions: [], workflowTasks: [], unreadCount: 0 })
  const settings = await AiTeamSettings.findOneAndUpdate({ userId }, { $set: {
    inboxReadEnabled: true, maxInboxDataEligibleSince: new Date(Date.now() - 86_400_000),
    inboxReplyEnabled: false, inboxComposeEnabled: false, inboxPermanentDeleteEnabled: false,
    brandSearchEnabled: true, brandPitchDraftEnabled: true, brandChatSendEnabled: false,
  } }, { upsert: true, new: true, setDefaultsOnInsert: true })

  const outcomes: any[] = []
  const execution = { steps: [], modelCalls: [], toolResults: [] }
  const liveUser: any = await User.findById(userId).lean()
  const tools = createLlmFirstResponsesHubTools({ user: liveUser, userId: String(userId), conversation: { _id: hubConversationId, userId, collabId: null, messages: [] }, settings: settings.toObject(), execution })
  async function runSpecialist(name: string, args: Record<string, unknown>) {
    const tool = tools.find((item: any) => item.name === name)
    if (!tool) throw new Error(`Expected authorized tool was not available: ${name}`)
    const before: any = await User.findById(userId).lean()
    const result: any = await tool.execute(args)
    const after: any = await User.findById(userId).lean()
    outcomes.push({ name, ok: result?.ok !== false, model: result?.model || result?.specialistUsage?.model || null,
      reasoning: result?.reasoningEffort || result?.specialistUsage?.reasoningEffort || null,
      itemCount: result?.campaigns?.length || result?.metrics?.outbound?.sentMessages || result?.terms?.length || 0,
      creditDelta: Number(after?.aiCreditsUsage?.used || 0) - Number(before?.aiCreditsUsage?.used || 0),
      error: result?.error || result?.errorCode || null })
    if (result?.ok === false) throw new Error(`${name} failed: ${String(result.error || result.errorCode || "unknown")}`)
    return result
  }

  const pitchRes: any = { statusCode: 200, body: null, status(code: number) { this.statusCode = code; return this }, json(value: any) { this.body = value; return this } }
  await aiGenerateTemplateHandler({ userId: String(userId), body: { type: "initial", prompt: "Write a personalized, long first-contact pitch for a pottery collaboration. This is a draft only.", length: "long", language: "English" } } as any, pitchRes)
  if (pitchRes.statusCode !== 200 || pitchRes.body?.ok !== true || !pitchRes.body?.template?.body) throw new Error(`Pitch Writer direct smoke failed: ${String(pitchRes.body?.error || pitchRes.statusCode)}`)
  outcomes.push({ name: "direct_pitch_writer", ok: true, model: "gpt-6-luna", reasoning: "low", generated: true, creditDelta: Number(pitchRes.body.credits?.cost || 0) })

  const pulse = await runSpecialist("pulse_read_performance", { rangeDays: 30, question: "Summarize the available synthetic account performance and coverage." })
  if (!pulse.metrics || !pulse.interpretation) throw new Error("Pulse did not return deterministic metrics and an interpretation")
  const radar = await runSpecialist("radar_search_campaigns", { query: "pottery tutorial creator", compensationType: "paid", page: 1, limit: 5 })
  if (!radar.campaigns?.some((item: any) => item.id === String(campaign._id))) throw new Error("Radar did not return the open synthetic campaign")
  const maven = await runSpecialist("maven_review_proposal", { conversationId: String(inboxConversation._id), mode: "analyze", objective: "Identify only evidenced proposal terms." })
  if (!maven.sourceMessageIds?.length || maven.draft !== null) throw new Error("Maven did not cite the synthetic inbox evidence or returned an unexpected draft")

  let status = 200; let payload: any
  await sendCreatorManagerMessage({ params: { id: String(hubConversationId) }, body: { content: "Search my inbox for Synthetic Maven Proposal", requestId: `inbox-smoke-${userId}` }, user: { _id: userId, role: "Creator", plan: "max" } } as any, {
    status(code: number) { status = code; return this }, json(value: any) { payload = value; return this },
  } as any)
  if (status !== 200 || payload?.message?.metadata?.kind !== "inbox_search" || !payload.message.metadata.results?.some((item: any) => item.conversationId === String(inboxConversation._id))) {
    throw new Error(`Inbox search did not return the scoped synthetic message: ${JSON.stringify({ status, error: payload?.error || payload?.message?.metadata?.kind })}`)
  }
  const finalUser: any = await User.findById(userId).lean()
  if (Number(finalUser?.aiCreditsUsage?.used || 0) <= 0 || Number(finalUser?.aiCreditsUsage?.reservedMicroUsd || 0) !== 0) throw new Error("AI credit ledger did not reconcile synthetic specialist usage")
  const sent = await Message.countDocuments({ userId, direction: "outbound" })
  if (sent !== 0) throw new Error("The isolated smoke created outbound email messages")
  process.stdout.write(`${JSON.stringify({ ok: true, isolated: true, externalActions: false, database: databaseName,
    checks: ["direct Pitch Writer", "Pulse metrics plus interpretation", "Radar public campaign search", "Maven source-grounded inbox analysis", "Hub inbox search", "fractional AI Credits reconciled"],
    specialists: outcomes, totalCreditsUsed: finalUser.aiCreditsUsage.used, reservationsRemaining: finalUser.aiCreditsUsage.reservedMicroUsd,
    inboxMatches: payload.message.metadata.results.length, outboundMessages: sent,
  }, null, 2)}\n`)
} finally {
  await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
}
