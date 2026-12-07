/**
 * Centralized UI fixtures for the AI Team preview.
 * Replace this module with read-only API queries when the execution service is ready.
 * Nothing in this file invokes OpenAI or changes Plus/Max plan behavior.
 */
export type AgentStatus = "Active" | "Idle" | "Degraded"
export type AgentKind = "General Manager" | "Department Manager" | "Specialist"
export type PlanTier = "Free" | "Pro" | "Plus" | "Max"
export type LogStatus = "Succeeded" | "Failed" | "Partial"
export type ModelName = "gpt-4.1" | "gpt-4.1-mini" | "o4-mini"

export type AgentMetrics = {
  calls: number
  successRate: number
  failures: number
  tokens: number
  estimatedCostUsd: number
  averageDurationMs: number
}

export type AITeamAgent = {
  id: string
  name: string
  initials: string
  color: string
  kind: AgentKind
  title: string
  department: string
  model: ModelName
  version: string
  status: AgentStatus
  summary: string
  responsibilities: string[]
  promptVersion: string
  promptSummary: string
  tools: Array<{ name: string; purpose: string; access: "Read" | "Write" | "Internal" }>
  permissions: string[]
  dependencies: string[]
  metrics: AgentMetrics
}

export const AI_TEAM_AGENTS: AITeamAgent[] = [
  {
    id: "general-manager",
    name: "General Manager",
    initials: "GM",
    color: "from-[#2f2b54] to-[#6f62a2]",
    kind: "General Manager",
    title: "Cross-department request orchestration",
    department: "Leadership",
    model: "gpt-4.1",
    version: "gm-1.4.2",
    status: "Active",
    summary: "Classifies incoming requests, selects the right department, and coordinates a final response.",
    responsibilities: ["Classify request intent", "Route work to department managers", "Combine approved agent outputs", "Apply response policy checks"],
    promptVersion: "system-prompt-1.4",
    promptSummary: "Routing policy, scope boundaries, response standards, escalation rules, and delegation format.",
    tools: [
      { name: "route_to_department", purpose: "Delegate a request to an approved department manager.", access: "Internal" },
      { name: "read_account_context", purpose: "Read the minimum account context required for routing.", access: "Read" },
      { name: "assemble_response", purpose: "Combine validated department results into one response.", access: "Internal" },
    ],
    permissions: ["Read request context", "Delegate to registered department managers", "Return a structured response"],
    dependencies: ["creator-experience-manager", "brand-intelligence-manager", "inbox-operations-manager"],
    metrics: { calls: 1284, successRate: 96.3, failures: 47, tokens: 1_840_000, estimatedCostUsd: 4.82, averageDurationMs: 4180 },
  },
  {
    id: "creator-experience-manager",
    name: "Creator Experience Manager",
    initials: "CE",
    color: "from-[#6551b5] to-[#bf2d99]",
    kind: "Department Manager",
    title: "Creator support and outreach workflows",
    department: "Creator Experience",
    model: "gpt-4.1",
    version: "creator-manager-1.2.0",
    status: "Active",
    summary: "Coordinates creator-facing writing and follow-up assistance within the approved product boundaries.",
    responsibilities: ["Route pitch-writing requests", "Review generated outreach drafts", "Coordinate follow-up suggestions"],
    promptVersion: "creator-manager-prompt-1.2",
    promptSummary: "Creator voice, email safety, brand context usage, and human-review expectations.",
    tools: [{ name: "delegate_agent", purpose: "Assign a request to a creator specialist.", access: "Internal" }],
    permissions: ["Read creator-provided context", "Call creator experience specialists", "Return drafts for creator review"],
    dependencies: ["pitch-writer", "follow-up-specialist"],
    metrics: { calls: 486, successRate: 98.1, failures: 9, tokens: 782_000, estimatedCostUsd: 2.47, averageDurationMs: 3920 },
  },
  {
    id: "brand-intelligence-manager",
    name: "Brand Intelligence Manager",
    initials: "BI",
    color: "from-[#246781] to-[#54b8b3]",
    kind: "Department Manager",
    title: "Brand research and matching",
    department: "Brand Intelligence",
    model: "gpt-4.1",
    version: "brand-manager-1.1.3",
    status: "Active",
    summary: "Coordinates brand research and fit signals using approved, available platform data.",
    responsibilities: ["Route research requests", "Coordinate brand fit analysis", "Return sourced summaries"],
    promptVersion: "brand-manager-prompt-1.1",
    promptSummary: "Source-grounding requirements, uncertainty handling, and brand-matching output schema.",
    tools: [{ name: "delegate_agent", purpose: "Assign a request to a brand specialist.", access: "Internal" }],
    permissions: ["Read public brand records", "Call brand intelligence specialists", "Return sourced summaries"],
    dependencies: ["brand-researcher", "creator-fit-analyst"],
    metrics: { calls: 338, successRate: 95.6, failures: 15, tokens: 608_000, estimatedCostUsd: 1.92, averageDurationMs: 4610 },
  },
  {
    id: "inbox-operations-manager",
    name: "Inbox Operations Manager",
    initials: "IO",
    color: "from-[#a75b28] to-[#ed9b52]",
    kind: "Department Manager",
    title: "Inbox classification and response assistance",
    department: "Inbox Operations",
    model: "gpt-4.1-mini",
    version: "inbox-manager-1.0.8",
    status: "Active",
    summary: "Coordinates message classification and draft assistance while leaving send actions to the user.",
    responsibilities: ["Route inbox-analysis tasks", "Coordinate message classification", "Ensure no messages are sent automatically"],
    promptVersion: "inbox-manager-prompt-1.0",
    promptSummary: "Message classification policy, privacy boundaries, and draft-only response rules.",
    tools: [{ name: "delegate_agent", purpose: "Assign a request to an inbox specialist.", access: "Internal" }],
    permissions: ["Read authorized message excerpts", "Call inbox specialists", "Return labels or drafts only"],
    dependencies: ["inbox-classifier", "reply-draft-assistant"],
    metrics: { calls: 460, successRate: 94.8, failures: 23, tokens: 1_014_000, estimatedCostUsd: 2.31, averageDurationMs: 2860 },
  },
  {
    id: "pitch-writer",
    name: "Pitch Writer",
    initials: "PW",
    color: "from-[#bf2d99] to-[#e8748a]",
    kind: "Specialist",
    title: "Personalized brand pitch drafts",
    department: "Creator Experience",
    model: "gpt-4.1",
    version: "pitch-writer-2.0.1",
    status: "Active",
    summary: "Produces editable email drafts from creator and brand context.",
    responsibilities: ["Draft subject and email body", "Adapt tone to creator settings", "Avoid claims not present in source context"],
    promptVersion: "pitch-prompt-2.0",
    promptSummary: "Structured pitch template with voice, factuality, and HTML-safety constraints.",
    tools: [{ name: "read_creator_profile", purpose: "Read creator-provided profile details.", access: "Read" }, { name: "read_brand_record", purpose: "Read the selected brand's public listing.", access: "Read" }],
    permissions: ["Read creator profile fields", "Read selected brand listing", "Generate draft text only"],
    dependencies: [],
    metrics: { calls: 322, successRate: 98.8, failures: 4, tokens: 641_000, estimatedCostUsd: 2.02, averageDurationMs: 3360 },
  },
  {
    id: "follow-up-specialist",
    name: "Follow-up Specialist",
    initials: "FU",
    color: "from-[#7152b4] to-[#a884d7]",
    kind: "Specialist",
    title: "Follow-up message suggestions",
    department: "Creator Experience",
    model: "gpt-4.1-mini",
    version: "follow-up-1.1.0",
    status: "Idle",
    summary: "Suggests concise follow-up drafts based on an existing conversation context.",
    responsibilities: ["Respect conversation history", "Create editable follow-up copy", "Avoid sending or scheduling messages"],
    promptVersion: "follow-up-prompt-1.1",
    promptSummary: "Follow-up timing context, reply detection rules, and draft-only constraints.",
    tools: [{ name: "read_conversation_excerpt", purpose: "Read the authorized conversation excerpt.", access: "Read" }],
    permissions: ["Read authorized conversation excerpts", "Create draft copy only"],
    dependencies: [],
    metrics: { calls: 164, successRate: 97.6, failures: 4, tokens: 141_000, estimatedCostUsd: 0.45, averageDurationMs: 2180 },
  },
  {
    id: "brand-researcher",
    name: "Brand Researcher",
    initials: "BR",
    color: "from-[#157a84] to-[#5eb7a7]",
    kind: "Specialist",
    title: "Grounded brand information summaries",
    department: "Brand Intelligence",
    model: "gpt-4.1-mini",
    version: "brand-research-1.3.1",
    status: "Active",
    summary: "Summarizes approved brand records and provided source material.",
    responsibilities: ["Summarize available brand information", "Separate facts from assumptions", "Include source references"],
    promptVersion: "research-prompt-1.3",
    promptSummary: "Source-grounded summaries with explicit uncertainty and citation requirements.",
    tools: [{ name: "search_brand_directory", purpose: "Find matching public brand records.", access: "Read" }, { name: "read_brand_record", purpose: "Read brand profile and contact metadata.", access: "Read" }],
    permissions: ["Read public brand directory entries", "No external write actions"],
    dependencies: [],
    metrics: { calls: 224, successRate: 94.2, failures: 13, tokens: 264_000, estimatedCostUsd: 0.58, averageDurationMs: 5100 },
  },
  {
    id: "creator-fit-analyst",
    name: "Creator Fit Analyst",
    initials: "CF",
    color: "from-[#327f92] to-[#76c9c1]",
    kind: "Specialist",
    title: "Creator-to-brand relevance signals",
    department: "Brand Intelligence",
    model: "gpt-4.1-mini",
    version: "fit-analyst-1.0.4",
    status: "Active",
    summary: "Compares creator-supplied profile signals to a selected brand's published categories.",
    responsibilities: ["Score contextual relevance", "Explain matching signals", "Avoid guaranteeing campaign outcomes"],
    promptVersion: "fit-prompt-1.0",
    promptSummary: "Transparent, non-deterministic relevance scoring with no guarantee language.",
    tools: [{ name: "read_creator_profile", purpose: "Read public creator profile fields.", access: "Read" }, { name: "read_brand_record", purpose: "Read public brand categories.", access: "Read" }],
    permissions: ["Read public creator profile fields", "Read public brand categories"],
    dependencies: [],
    metrics: { calls: 114, successRate: 98.2, failures: 2, tokens: 112_000, estimatedCostUsd: 0.31, averageDurationMs: 2910 },
  },
  {
    id: "inbox-classifier",
    name: "Inbox Classifier",
    initials: "IC",
    color: "from-[#b26a2d] to-[#e6ad52]",
    kind: "Specialist",
    title: "Incoming message labels and intent",
    department: "Inbox Operations",
    model: "gpt-4.1-mini",
    version: "inbox-classifier-1.2.5",
    status: "Degraded",
    summary: "Classifies authorized inbox excerpts into a small, defined set of categories.",
    responsibilities: ["Detect message intent", "Assign a confidence score", "Escalate uncertain cases"],
    promptVersion: "classifier-prompt-1.2",
    promptSummary: "Constrained category vocabulary, confidence thresholds, and safe fallback behavior.",
    tools: [{ name: "read_conversation_excerpt", purpose: "Read the authorized message excerpt.", access: "Read" }],
    permissions: ["Read authorized message excerpts", "No send, archive, or delete actions"],
    dependencies: [],
    metrics: { calls: 275, successRate: 91.6, failures: 23, tokens: 331_000, estimatedCostUsd: 0.74, averageDurationMs: 2440 },
  },
  {
    id: "reply-draft-assistant",
    name: "Reply Draft Assistant",
    initials: "RD",
    color: "from-[#c08037] to-[#f1bf6c]",
    kind: "Specialist",
    title: "Editable inbox reply drafts",
    department: "Inbox Operations",
    model: "gpt-4.1",
    version: "reply-draft-1.0.2",
    status: "Active",
    summary: "Creates an editable reply draft for the creator to review and send manually.",
    responsibilities: ["Use the existing conversation context", "Match creator voice settings", "Never send a reply"],
    promptVersion: "reply-draft-prompt-1.0",
    promptSummary: "Draft-only policy, voice adaptation, and uncertainty signaling.",
    tools: [{ name: "read_conversation_excerpt", purpose: "Read the authorized message excerpt.", access: "Read" }, { name: "read_creator_settings", purpose: "Read creator writing preferences.", access: "Read" }],
    permissions: ["Read authorized conversation excerpts", "Create an unsent draft only"],
    dependencies: [],
    metrics: { calls: 185, successRate: 96.8, failures: 6, tokens: 572_000, estimatedCostUsd: 1.57, averageDurationMs: 3740 },
  },
]

export const AI_TEAM_ORGANIZATION = {
  generalManagerId: "general-manager",
  departments: [
    { id: "creator-experience", name: "Creator Experience", summary: "Creator support, pitches, and follow-up drafting.", managerId: "creator-experience-manager", agentIds: ["pitch-writer", "follow-up-specialist"] },
    { id: "brand-intelligence", name: "Brand Intelligence", summary: "Brand research and creator-to-brand relevance.", managerId: "brand-intelligence-manager", agentIds: ["brand-researcher", "creator-fit-analyst"] },
    { id: "inbox-operations", name: "Inbox Operations", summary: "Message classification and draft-only reply assistance.", managerId: "inbox-operations-manager", agentIds: ["inbox-classifier", "reply-draft-assistant"] },
  ],
}

export type ExecutionStageStep = {
  id: string
  agentId: string
  status: "Succeeded" | "Failed" | "Skipped"
  durationMs: number
  estimatedCostUsd: number
  tokens: number
  detail: string
  tools: string[]
  promptSent: string
  responseReceived: string
  input: Record<string, unknown>
  output: Record<string, unknown>
}

export type ExecutionStage = {
  id: string
  label: string
  mode: "single" | "sequential" | "parallel"
  steps: ExecutionStageStep[]
}

export type AIExecutionLog = {
  id: string
  traceId: string
  parentExecutionId: string | null
  agentId: string
  accountId: string
  accountName: string
  accountEmail: string
  userId: string
  userName: string
  userEmail: string
  plan: PlanTier
  origin: string
  recipient: string
  startedAt: string
  durationMs: number
  status: LogStatus
  model: ModelName
  version: string
  inputTokens: number
  outputTokens: number
  estimatedCostUsd: number
  retries: number
  input: Record<string, unknown>
  output: Record<string, unknown>
  structuredDecisions: Record<string, unknown>
  reasoningSummary: string | null
  error: string | null
  stages: ExecutionStage[]
}

function dateHoursAgo(hours: number) {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString()
}

const makeStep = (id: string, agentId: string, durationMs: number, estimatedCostUsd: number, tokens: number, detail: string, tools: string[] = [], status: ExecutionStageStep["status"] = "Succeeded"): ExecutionStageStep => ({
  id, agentId, status, durationMs, estimatedCostUsd, tokens, detail, tools,
  promptSent: `Task: ${detail}${tools.length ? `\n\nUse only these approved tools if needed: ${tools.join(", ")}.` : "\n\nNo tools were requested for this step."}`,
  responseReceived: status === "Succeeded" ? `Completed: ${detail}` : `${status}: ${detail}`,
  input: { taskSummary: detail, requestedTools: tools },
  output: status === "Succeeded" ? { status, resultSummary: detail } : { status, errorSummary: detail },
})

export const AI_TEAM_EXECUTIONS: AIExecutionLog[] = [
  {
    id: "exe_01JEXAMPLE001",
    traceId: "trc_01JTRACE9001",
    parentExecutionId: null,
    agentId: "general-manager",
    accountId: "acct_8f2a17",
    accountName: "Sofia Creator Workspace",
    accountEmail: "sofia.rivera@example.com",
    userId: "usr_01HR8A2P",
    userName: "Sofia Rivera",
    userEmail: "sofia.rivera@example.com",
    plan: "Plus",
    origin: "Creator Home · AI pitch draft",
    recipient: "Pitch Writer",
    startedAt: dateHoursAgo(0.35),
    durationMs: 6840,
    status: "Succeeded",
    model: "gpt-4.1",
    version: "gm-1.4.2",
    inputTokens: 3420,
    outputTokens: 1180,
    estimatedCostUsd: 0.0412,
    retries: 0,
    input: { request: "Draft a first outreach email for the selected brand.", brandId: "brand_2084", locale: "en-US", includeHtml: true },
    output: { subject: "A content partnership idea for Summer 2026", draftCreated: true, sent: false },
    structuredDecisions: { intent: "creator_pitch_draft", selectedDepartment: "Creator Experience", selectedAgent: "pitch-writer", approvalRequired: true },
    reasoningSummary: "The request asks for a draft only. Creator and brand context were sufficient, so the request was routed to Pitch Writer. The resulting copy remains editable and was not sent.",
    error: null,
    stages: [
      { id: "stage-route", label: "Request routing", mode: "single", steps: [makeStep("step-gm", "general-manager", 780, 0.006, 490, "Classified request and selected Creator Experience.")] },
      { id: "stage-manager", label: "Department delegation", mode: "sequential", steps: [makeStep("step-ce", "creator-experience-manager", 1210, 0.008, 720, "Validated draft-only request and delegated pitch generation.", ["delegate_agent"])] },
      { id: "stage-context", label: "Context preparation", mode: "parallel", steps: [
        makeStep("step-profile", "pitch-writer", 1280, 0.009, 840, "Read creator preferences and profile details.", ["read_creator_profile"]),
        makeStep("step-brand", "brand-researcher", 1640, 0.006, 610, "Read the selected brand record and contact context.", ["read_brand_record"]),
      ] },
      { id: "stage-draft", label: "Draft generation and review", mode: "sequential", steps: [makeStep("step-draft", "pitch-writer", 1930, 0.0122, 1940, "Generated a personalized, unsent email draft.", ["assemble_response"])] },
    ],
  },
  {
    id: "exe_01JEXAMPLE002", traceId: "trc_01JTRACE9002", parentExecutionId: null,
    agentId: "inbox-operations-manager", accountId: "acct_9c1d43", accountName: "Maya Chen Creator Account", accountEmail: "maya.chen@example.com",
    userId: "usr_01HR7B9Q", userName: "Maya Chen", userEmail: "maya.chen@example.com", plan: "Max",
    origin: "Inbox · Message classification", recipient: "Inbox Classifier", startedAt: dateHoursAgo(1.4), durationMs: 3280, status: "Succeeded",
    model: "gpt-4.1-mini", version: "inbox-manager-1.0.8", inputTokens: 1720, outputTokens: 460, estimatedCostUsd: 0.0068, retries: 0,
    input: { conversationId: "conv_04a281", messageExcerpt: "We would love to discuss a spring product feature…", requestedAction: "classify" },
    output: { category: "Collaboration inquiry", confidence: 0.94, messageSent: false },
    structuredDecisions: { intent: "inbox_classification", label: "collaboration_inquiry", confidenceThresholdMet: true },
    reasoningSummary: "The excerpt contains an explicit invitation to discuss a product feature. The classifier returned the collaboration inquiry label above the configured confidence threshold.",
    error: null,
    stages: [
      { id: "stage-inbox-root", label: "Classification request", mode: "single", steps: [makeStep("step-inbox-manager", "inbox-operations-manager", 820, 0.0018, 580, "Confirmed the task is read-only classification.")] },
      { id: "stage-inbox-classify", label: "Message analysis", mode: "sequential", steps: [makeStep("step-classifier", "inbox-classifier", 2460, 0.005, 1600, "Assigned a label and confidence score; no inbox action was taken.", ["read_conversation_excerpt"])] },
    ],
  },
  {
    id: "exe_01JEXAMPLE003", traceId: "trc_01JTRACE9003", parentExecutionId: "exe_01JEXAMPLE001",
    agentId: "brand-researcher", accountId: "acct_8f2a17", accountName: "Sofia Creator Workspace", accountEmail: "sofia.rivera@example.com",
    userId: "usr_01HR8A2P", userName: "Sofia Rivera", userEmail: "sofia.rivera@example.com", plan: "Plus",
    origin: "General Manager → Brand Intelligence", recipient: "Selected brand record", startedAt: dateHoursAgo(3.1), durationMs: 5120, status: "Succeeded",
    model: "gpt-4.1-mini", version: "brand-research-1.3.1", inputTokens: 2440, outputTokens: 770, estimatedCostUsd: 0.0083, retries: 0,
    input: { brandId: "brand_1148", query: "Current brand categories, public contact details, and collaboration notes." },
    output: { summary: "Beauty and wellness brand with a focus on creator-led product stories.", sources: 3 },
    structuredDecisions: { sourceCount: 3, unsupportedClaimsRemoved: 1, confidence: 0.89 },
    reasoningSummary: "Three available brand records supported the summary. One inferred claim was excluded because it did not appear in the source data.",
    error: null,
    stages: [
      { id: "stage-research-context", label: "Research context", mode: "single", steps: [makeStep("step-research", "brand-researcher", 5120, 0.0083, 3210, "Summarized available brand fields with source-grounded wording.", ["search_brand_directory", "read_brand_record"])] },
    ],
  },
  {
    id: "exe_01JEXAMPLE004", traceId: "trc_01JTRACE9004", parentExecutionId: null,
    agentId: "pitch-writer", accountId: "acct_51e6d0", accountName: "Olivia Park Workspace", accountEmail: "olivia.park@example.com",
    userId: "usr_01HR4K3W", userName: "Olivia Park", userEmail: "olivia.park@example.com", plan: "Pro",
    origin: "Brands · Contact composer", recipient: "Pitch Writer", startedAt: dateHoursAgo(8.5), durationMs: 5820, status: "Succeeded",
    model: "gpt-4.1", version: "pitch-writer-2.0.1", inputTokens: 3160, outputTokens: 980, estimatedCostUsd: 0.0387, retries: 0,
    input: { brandId: "brand_0981", tone: "Warm, concise", length: "Short", html: false },
    output: { subject: "A creator partnership with Olivia Park", draftCreated: true, sent: false },
    structuredDecisions: { personalizationFields: ["brandName", "creatorNiche", "recentWork"], sent: false },
    reasoningSummary: "The selected brand, creator niche, and saved tone were available. The response contains an editable plain-text pitch draft.",
    error: null,
    stages: [
      { id: "stage-pitch-load", label: "Context loading", mode: "parallel", steps: [
        makeStep("step-load-brand", "brand-researcher", 1290, 0.004, 520, "Read the public brand listing.", ["read_brand_record"]),
        makeStep("step-load-creator", "pitch-writer", 1140, 0.0035, 480, "Read the creator's saved writing preferences.", ["read_creator_profile"]),
      ] },
      { id: "stage-pitch-create", label: "Draft creation", mode: "sequential", steps: [makeStep("step-pitch-write", "pitch-writer", 3390, 0.0312, 3140, "Created the editable pitch draft.", ["assemble_response"])] },
    ],
  },
  {
    id: "exe_01JEXAMPLE005", traceId: "trc_01JTRACE9005", parentExecutionId: null,
    agentId: "inbox-classifier", accountId: "acct_9c1d43", accountName: "Maya Chen Creator Account", accountEmail: "maya.chen@example.com",
    userId: "usr_01HR7B9Q", userName: "Maya Chen", userEmail: "maya.chen@example.com", plan: "Max",
    origin: "Inbox · Automatic categorization preview", recipient: "Conversation thread", startedAt: dateHoursAgo(19), durationMs: 7210, status: "Failed",
    model: "gpt-4.1-mini", version: "inbox-classifier-1.2.5", inputTokens: 2260, outputTokens: 0, estimatedCostUsd: 0.0031, retries: 2,
    input: { conversationId: "conv_8c112e", messageExcerpt: "Could you send over the media kit when you have a moment?" },
    output: {}, structuredDecisions: { retryPolicy: "two retries", finalAction: "no category written" },
    reasoningSummary: null, error: "Provider request timed out after two retries. No inbox category was changed.",
    stages: [
      { id: "stage-failed-read", label: "Context read", mode: "single", steps: [makeStep("step-failed-read", "inbox-classifier", 1120, 0.0014, 660, "Read the authorized message excerpt.", ["read_conversation_excerpt"])] },
      { id: "stage-failed-classify", label: "Classification attempt", mode: "sequential", steps: [makeStep("step-failed-classify", "inbox-classifier", 6090, 0.0017, 1600, "Timed out after retrying the provider request.", [], "Failed")] },
    ],
  },
  {
    id: "exe_01JEXAMPLE006", traceId: "trc_01JTRACE9006", parentExecutionId: null,
    agentId: "creator-fit-analyst", accountId: "acct_319b51", accountName: "Avery James Studio", accountEmail: "avery.james@example.com",
    userId: "usr_01HR9P2N", userName: "Avery James", userEmail: "avery.james@example.com", plan: "Plus",
    origin: "Business · Creator directory", recipient: "Creator-to-brand match", startedAt: dateHoursAgo(27), durationMs: 4190, status: "Succeeded",
    model: "gpt-4.1-mini", version: "fit-analyst-1.0.4", inputTokens: 1890, outputTokens: 510, estimatedCostUsd: 0.0064, retries: 0,
    input: { creatorId: "creator_3edb", brandId: "brand_72a0", criteria: ["beauty", "short-form video"] },
    output: { relevance: "Strong alignment", signals: ["beauty content", "short-form video"] },
    structuredDecisions: { confidence: 0.86, recommendation: "review_profile", outcomeGuaranteed: false },
    reasoningSummary: "The public creator profile includes both requested content signals. The result is a relevance summary, not a guarantee of campaign performance.",
    error: null,
    stages: [{ id: "stage-fit", label: "Fit analysis", mode: "parallel", steps: [
      makeStep("step-fit-profile", "creator-fit-analyst", 1770, 0.0025, 910, "Compared public creator content signals.", ["read_creator_profile"]),
      makeStep("step-fit-brand", "brand-researcher", 2100, 0.0039, 1490, "Read the brand's published category criteria.", ["read_brand_record"]),
    ] }],
  },
  {
    id: "exe_01JEXAMPLE007", traceId: "trc_01JTRACE9007", parentExecutionId: null,
    agentId: "reply-draft-assistant", accountId: "acct_d193c2", accountName: "Jordan Lee Workspace", accountEmail: "jordan.lee@example.com",
    userId: "usr_01HR3U7A", userName: "Jordan Lee", userEmail: "jordan.lee@example.com", plan: "Max",
    origin: "Inbox · Draft a reply", recipient: "Creator inbox", startedAt: dateHoursAgo(49), durationMs: 6040, status: "Succeeded",
    model: "gpt-4.1", version: "reply-draft-1.0.2", inputTokens: 2770, outputTokens: 820, estimatedCostUsd: 0.0354, retries: 1,
    input: { conversationId: "conv_9915d2", intent: "Thank the brand and ask for the campaign timeline." },
    output: { draftCreated: true, replySent: false, tone: "Warm and professional" },
    structuredDecisions: { userConfirmationNeeded: true, sendActionAvailableToAgent: false },
    reasoningSummary: "The user asked for a reply draft. The assistant used the conversation excerpt and creator tone settings. Sending is not available to this agent.",
    error: null,
    stages: [
      { id: "stage-reply-context", label: "Conversation context", mode: "single", steps: [makeStep("step-reply-context", "reply-draft-assistant", 1420, 0.0042, 900, "Loaded the authorized excerpt and voice settings.", ["read_conversation_excerpt", "read_creator_settings"])] },
      { id: "stage-reply-draft", label: "Reply drafting", mode: "sequential", steps: [makeStep("step-reply-draft", "reply-draft-assistant", 4620, 0.0312, 2690, "Created a draft for user review. No message was sent.", ["assemble_response"])] },
    ],
  },
  {
    id: "exe_01JEXAMPLE008", traceId: "trc_01JTRACE9008", parentExecutionId: null,
    agentId: "follow-up-specialist", accountId: "acct_8f2a17", accountName: "Sofia Creator Workspace", accountEmail: "sofia.rivera@example.com",
    userId: "usr_01HR8A2P", userName: "Sofia Rivera", userEmail: "sofia.rivera@example.com", plan: "Plus",
    origin: "Email composer · Follow-up suggestion", recipient: "Existing conversation", startedAt: dateHoursAgo(79), durationMs: 3720, status: "Partial",
    model: "gpt-4.1-mini", version: "follow-up-1.1.0", inputTokens: 1460, outputTokens: 230, estimatedCostUsd: 0.0037, retries: 1,
    input: { conversationId: "conv_ffa120", followUpStep: 2, priorMessageCount: 3 },
    output: { draftCreated: true, note: "Reply detected during context refresh; remaining follow-up steps not evaluated." },
    structuredDecisions: { replyDetected: true, automationContinued: false, draftRequiresReview: true },
    reasoningSummary: "A reply was detected while refreshing the conversation. The system stopped evaluating future scheduled follow-ups and returned a reviewable draft only.",
    error: null,
    stages: [{ id: "stage-followup", label: "Follow-up safety check", mode: "sequential", steps: [
      makeStep("step-followup-context", "follow-up-specialist", 1180, 0.0012, 500, "Read prior messages and follow-up state.", ["read_conversation_excerpt"]),
      makeStep("step-followup-stop", "follow-up-specialist", 2540, 0.0025, 1190, "Stopped continuation after detecting a reply.", [], "Succeeded"),
    ] }],
  },
  {
    id: "exe_01JEXAMPLE009", traceId: "trc_01JTRACE9009", parentExecutionId: null,
    agentId: "brand-researcher", accountId: "acct_51e6d0", accountName: "Olivia Park Workspace", accountEmail: "olivia.park@example.com",
    userId: "usr_01HR4K3W", userName: "Olivia Park", userEmail: "olivia.park@example.com", plan: "Pro",
    origin: "Brands · Brand detail summary", recipient: "Selected brand record", startedAt: dateHoursAgo(115), durationMs: 4870, status: "Succeeded",
    model: "gpt-4.1-mini", version: "brand-research-1.3.1", inputTokens: 1830, outputTokens: 620, estimatedCostUsd: 0.0061, retries: 0,
    input: { brandId: "brand_71c3", question: "Summarize the brand's public positioning." },
    output: { summary: "Independent skincare label focused on fragrance-free essentials.", sources: 2 },
    structuredDecisions: { sourceCount: 2, confidence: 0.91 },
    reasoningSummary: "The public brand listing and linked description support the positioning summary. No external browsing or unsupported inference was used.",
    error: null,
    stages: [{ id: "stage-brand-summary", label: "Brand summary", mode: "single", steps: [makeStep("step-brand-summary", "brand-researcher", 4870, 0.0061, 2450, "Summarized the two available public sources.", ["read_brand_record"])] }],
  },
  {
    id: "exe_01JEXAMPLE010", traceId: "trc_01JTRACE9010", parentExecutionId: null,
    agentId: "pitch-writer", accountId: "acct_319b51", accountName: "Avery James Studio", accountEmail: "avery.james@example.com",
    userId: "usr_01HR9P2N", userName: "Avery James", userEmail: "avery.james@example.com", plan: "Max",
    origin: "Creator Home · HTML pitch draft", recipient: "Pitch Writer", startedAt: dateHoursAgo(188), durationMs: 8930, status: "Succeeded",
    model: "gpt-4.1", version: "pitch-writer-2.0.1", inputTokens: 4110, outputTokens: 1420, estimatedCostUsd: 0.0522, retries: 0,
    input: { brandId: "brand_f17a", locale: "en-US", includeHtml: true, writingStyle: "Editorial" },
    output: { subject: "A story-led partnership with Avery James", draftCreated: true, htmlPreviewAvailable: true, sent: false },
    structuredDecisions: { htmlSanitized: true, draftOnly: true, linksNormalized: true },
    reasoningSummary: "The request asked for an HTML-formatted draft. The content was sanitized and kept as a previewable draft; no email was sent.",
    error: null,
    stages: [
      { id: "stage-html-context", label: "Context enrichment", mode: "parallel", steps: [
        makeStep("step-html-creator", "pitch-writer", 1740, 0.005, 980, "Read creator style and work examples.", ["read_creator_profile"]),
        makeStep("step-html-brand", "brand-researcher", 2130, 0.004, 720, "Read brand contact and category context.", ["read_brand_record"]),
      ] },
      { id: "stage-html-write", label: "HTML draft and safety review", mode: "sequential", steps: [makeStep("step-html-write", "pitch-writer", 5060, 0.0432, 3830, "Created and sanitized the editable HTML draft.", ["assemble_response"])] },
    ],
  },
  {
    id: "exe_01JEXAMPLE011", traceId: "trc_01JTRACE9011", parentExecutionId: null,
    agentId: "inbox-operations-manager", accountId: "acct_70aa4e", accountName: "Taylor Brooks Studio", accountEmail: "taylor.brooks@example.com",
    userId: "usr_01HR5L4T", userName: "Taylor Brooks", userEmail: "taylor.brooks@example.com", plan: "Free",
    origin: "Inbox · Category suggestion", recipient: "Inbox Classifier", startedAt: dateHoursAgo(302), durationMs: 2910, status: "Succeeded",
    model: "gpt-4.1-mini", version: "inbox-manager-1.0.8", inputTokens: 1210, outputTokens: 390, estimatedCostUsd: 0.0049, retries: 0,
    input: { conversationId: "conv_81c0a2", requestedAction: "suggest_category" },
    output: { category: "Shipping and product", confidence: 0.82, categoryApplied: false },
    structuredDecisions: { approvalRequired: true, categoryApplied: false },
    reasoningSummary: null, error: null,
    stages: [{ id: "stage-category", label: "Category suggestion", mode: "sequential", steps: [makeStep("step-category", "inbox-classifier", 2910, 0.0049, 1600, "Suggested a label without applying it to the inbox.", ["read_conversation_excerpt"])] }],
  },
  {
    id: "exe_01JEXAMPLE012", traceId: "trc_01JTRACE9012", parentExecutionId: null,
    agentId: "general-manager", accountId: "acct_d193c2", accountName: "Jordan Lee Workspace", accountEmail: "jordan.lee@example.com",
    userId: "usr_01HR3U7A", userName: "Jordan Lee", userEmail: "jordan.lee@example.com", plan: "Max",
    origin: "Creator Home · Multi-step planning preview", recipient: "Creator Experience + Brand Intelligence", startedAt: dateHoursAgo(530), durationMs: 12700, status: "Succeeded",
    model: "gpt-4.1", version: "gm-1.4.2", inputTokens: 4870, outputTokens: 1630, estimatedCostUsd: 0.0568, retries: 0,
    input: { request: "Review brand context and prepare an editable collaboration pitch plan.", brandId: "brand_a613" },
    output: { researchSummary: true, pitchPlan: true, draftCreated: true, externalActionTaken: false },
    structuredDecisions: { departments: ["Brand Intelligence", "Creator Experience"], execution: "parallel_then_sequential", approvalRequired: true },
    reasoningSummary: "Brand context and creator style were prepared in parallel. A pitch outline was then generated from those results. The request did not authorize an external action.",
    error: null,
    stages: [
      { id: "stage-plan-route", label: "Request planning", mode: "single", steps: [makeStep("step-plan-manager", "general-manager", 980, 0.0071, 560, "Identified independent research and creator-context tasks.")] },
      { id: "stage-plan-parallel", label: "Parallel preparation", mode: "parallel", steps: [
        makeStep("step-plan-brand", "brand-researcher", 4270, 0.0084, 2030, "Prepared a sourced brand context summary.", ["read_brand_record"]),
        makeStep("step-plan-style", "pitch-writer", 3810, 0.0095, 2260, "Prepared creator tone and profile context.", ["read_creator_profile"]),
      ] },
      { id: "stage-plan-draft", label: "Sequential pitch planning", mode: "sequential", steps: [makeStep("step-plan-write", "pitch-writer", 3640, 0.0318, 1650, "Created an editable outline and draft.", ["assemble_response"])] },
    ],
  },
]

/** Extra, local-only rows used to preview multiple pages in Execution Logs. */
export const AI_TEAM_EXECUTION_LOGS: AIExecutionLog[] = [
  ...AI_TEAM_EXECUTIONS,
  ...Array.from({ length: 48 }, (_, index) => {
    const base = AI_TEAM_EXECUTIONS[index % AI_TEAM_EXECUTIONS.length]!
    const suffix = String(index + 1).padStart(3, "0")
    const scale = 0.88 + (index % 6) * 0.055
    return {
      ...base,
      id: `exe_01JVISUAL${suffix}`,
      traceId: `trc_01JVISUAL${suffix}`,
      parentExecutionId: null,
      startedAt: dateHoursAgo(0.4 + index * 4.6),
      durationMs: Math.round(base.durationMs * scale),
      inputTokens: Math.round(base.inputTokens * (0.9 + (index % 4) * 0.06)),
      outputTokens: Math.round(base.outputTokens * (0.88 + (index % 5) * 0.045)),
      estimatedCostUsd: Number((base.estimatedCostUsd * scale).toFixed(4)),
      stages: base.stages.map((stage, stageIndex) => ({
        ...stage,
        id: `${stage.id}-visual-${suffix}`,
        steps: stage.steps.map((step, stepIndex) => ({
          ...step,
          id: `${step.id}-visual-${suffix}-${stageIndex}-${stepIndex}`,
          durationMs: Math.round(step.durationMs * scale),
          estimatedCostUsd: Number((step.estimatedCostUsd * scale).toFixed(4)),
          tokens: Math.round(step.tokens * scale),
        })),
      })),
    }
  }),
]

export const AI_TEAM_OVERVIEW = {
  totalCalls: 1284,
  successfulCalls: 1237,
  failedCalls: 47,
  totalTokens: 4_827_000,
  estimatedCostUsd: 12.64,
  averageDurationMs: 4180,
  successRate: 96.3,
  lastUpdated: dateHoursAgo(0.1),
}

export const AI_TEAM_DAILY_ACTIVITY = [
  { label: "Nov 23", success: 62, failed: 2, tokens: 198_000, cost: 0.58 },
  { label: "Nov 24", success: 78, failed: 3, tokens: 251_000, cost: 0.72 },
  { label: "Nov 25", success: 70, failed: 1, tokens: 224_000, cost: 0.65 },
  { label: "Nov 26", success: 84, failed: 4, tokens: 280_000, cost: 0.79 },
  { label: "Nov 27", success: 91, failed: 2, tokens: 304_000, cost: 0.83 },
  { label: "Nov 28", success: 96, failed: 3, tokens: 321_000, cost: 0.88 },
  { label: "Nov 29", success: 87, failed: 2, tokens: 287_000, cost: 0.82 },
  { label: "Nov 30", success: 103, failed: 5, tokens: 349_000, cost: 0.96 },
  { label: "Dec 1", success: 94, failed: 3, tokens: 314_000, cost: 0.89 },
  { label: "Dec 2", success: 108, failed: 4, tokens: 363_000, cost: 1.02 },
  { label: "Dec 3", success: 113, failed: 2, tokens: 376_000, cost: 1.04 },
  { label: "Dec 4", success: 119, failed: 5, tokens: 401_000, cost: 1.12 },
  { label: "Dec 5", success: 109, failed: 4, tokens: 358_000, cost: 1.03 },
  { label: "Dec 6", success: 123, failed: 7, tokens: 401_000, cost: 1.21 },
]

export const AI_TEAM_USAGE_BREAKDOWNS = {
  agent: [
    { key: "general-manager", label: "General Manager", calls: 1284, inputTokens: 1_840_000, outputTokens: 612_000, estimatedCostUsd: 4.82, averageDurationMs: 4180, failures: 47 },
    { key: "creator-experience-manager", label: "Creator Experience", calls: 486, inputTokens: 538_000, outputTokens: 244_000, estimatedCostUsd: 2.47, averageDurationMs: 3920, failures: 9 },
    { key: "brand-intelligence-manager", label: "Brand Intelligence", calls: 338, inputTokens: 426_000, outputTokens: 182_000, estimatedCostUsd: 1.92, averageDurationMs: 4610, failures: 15 },
    { key: "inbox-operations-manager", label: "Inbox Operations", calls: 460, inputTokens: 604_000, outputTokens: 410_000, estimatedCostUsd: 2.31, averageDurationMs: 2860, failures: 23 },
    { key: "pitch-writer", label: "Pitch Writer", calls: 322, inputTokens: 964_000, outputTokens: 421_000, estimatedCostUsd: 2.02, averageDurationMs: 3360, failures: 4 },
    { key: "follow-up-specialist", label: "Follow-up Specialist", calls: 164, inputTokens: 96_000, outputTokens: 45_000, estimatedCostUsd: 0.45, averageDurationMs: 2180, failures: 4 },
    { key: "brand-researcher", label: "Brand Researcher", calls: 224, inputTokens: 187_000, outputTokens: 77_000, estimatedCostUsd: 0.58, averageDurationMs: 5100, failures: 13 },
    { key: "creator-fit-analyst", label: "Creator Fit Analyst", calls: 114, inputTokens: 79_000, outputTokens: 33_000, estimatedCostUsd: 0.31, averageDurationMs: 2910, failures: 2 },
    { key: "inbox-classifier", label: "Inbox Classifier", calls: 275, inputTokens: 195_000, outputTokens: 136_000, estimatedCostUsd: 0.74, averageDurationMs: 2440, failures: 23 },
    { key: "reply-draft-assistant", label: "Reply Draft Assistant", calls: 185, inputTokens: 364_000, outputTokens: 208_000, estimatedCostUsd: 1.57, averageDurationMs: 3740, failures: 6 },
  ],
  model: [
    { key: "gpt-4.1", label: "gpt-4.1", calls: 524, inputTokens: 2_446_000, outputTokens: 1_084_000, estimatedCostUsd: 9.42, averageDurationMs: 5140, failures: 15 },
    { key: "gpt-4.1-mini", label: "gpt-4.1-mini", calls: 654, inputTokens: 1_962_000, outputTokens: 761_000, estimatedCostUsd: 2.86, averageDurationMs: 3060, failures: 29 },
    { key: "o4-mini", label: "o4-mini", calls: 106, inputTokens: 294_000, outputTokens: 280_000, estimatedCostUsd: 0.36, averageDurationMs: 2750, failures: 3 },
  ],
  version: [
    { key: "gm-1.4.2", label: "gm-1.4.2", calls: 327, inputTokens: 894_000, outputTokens: 412_000, estimatedCostUsd: 2.88, averageDurationMs: 4210, failures: 10 },
    { key: "pitch-writer-2.0.1", label: "pitch-writer-2.0.1", calls: 216, inputTokens: 821_000, outputTokens: 342_000, estimatedCostUsd: 2.14, averageDurationMs: 3640, failures: 3 },
    { key: "inbox-classifier-1.2.5", label: "inbox-classifier-1.2.5", calls: 191, inputTokens: 449_000, outputTokens: 281_000, estimatedCostUsd: 0.99, averageDurationMs: 2630, failures: 18 },
    { key: "brand-research-1.3.1", label: "brand-research-1.3.1", calls: 124, inputTokens: 173_000, outputTokens: 91_000, estimatedCostUsd: 0.53, averageDurationMs: 4960, failures: 8 },
    { key: "inbox-manager-1.0.8", label: "inbox-manager-1.0.8", calls: 102, inputTokens: 208_000, outputTokens: 134_000, estimatedCostUsd: 0.83, averageDurationMs: 2970, failures: 4 },
  ],
  plan: [
    { key: "Max", label: "Max", calls: 492, inputTokens: 1_726_000, outputTokens: 694_000, estimatedCostUsd: 5.31, averageDurationMs: 4170, failures: 17 },
    { key: "Plus", label: "Plus", calls: 428, inputTokens: 1_601_000, outputTokens: 653_000, estimatedCostUsd: 4.24, averageDurationMs: 4020, failures: 13 },
    { key: "Pro", label: "Pro", calls: 257, inputTokens: 882_000, outputTokens: 412_000, estimatedCostUsd: 2.37, averageDurationMs: 3910, failures: 11 },
    { key: "Free", label: "Free", calls: 107, inputTokens: 324_000, outputTokens: 366_000, estimatedCostUsd: 0.72, averageDurationMs: 3660, failures: 6 },
  ],
}

export function getAITeamAgent(agentId: string) {
  return AI_TEAM_AGENTS.find((agent) => agent.id === agentId) || null
}

export function getAITeamExecution(executionId: string) {
  return AI_TEAM_EXECUTION_LOGS.find((execution) => execution.id === executionId) || null
}

export function getExecutionAgentName(agentId: string) {
  return getAITeamAgent(agentId)?.name || "Unknown agent"
}

export function getExecutionAgentInitials(agentId: string) {
  return getAITeamAgent(agentId)?.initials || "AI"
}

export function getExecutionAgentColor(agentId: string) {
  return getAITeamAgent(agentId)?.color || "from-[#5e51a8] to-[#bf2d99]"
}

export type AITeamToolCatalogItem = {
  name: string
  purpose: string
  access: AITeamAgent["tools"][number]["access"]
  declaredAgentIds: string[]
  executionAgentIds: string[]
  executionCount: number
  recentExecutionAt: string | null
  recentExecutionIds: string[]
}

/** Derived from the agent configuration and static execution fixtures only. */
export const AI_TEAM_TOOL_CATALOG: AITeamToolCatalogItem[] = (() => {
  const catalog = new Map<string, AITeamToolCatalogItem>()
  for (const agent of AI_TEAM_AGENTS) {
    for (const tool of agent.tools) {
      const current = catalog.get(tool.name) || {
        name: tool.name,
        purpose: tool.purpose,
        access: tool.access,
        declaredAgentIds: [],
        executionAgentIds: [],
        executionCount: 0,
        recentExecutionAt: null,
        recentExecutionIds: [],
      }
      if (!current.declaredAgentIds.includes(agent.id)) current.declaredAgentIds.push(agent.id)
      if (!current.purpose && tool.purpose) current.purpose = tool.purpose
      catalog.set(tool.name, current)
    }
  }
  for (const execution of AI_TEAM_EXECUTIONS) {
    for (const stage of execution.stages) {
      for (const step of stage.steps) {
        for (const toolName of step.tools) {
          const current = catalog.get(toolName) || {
            name: toolName,
            purpose: "Recorded in an execution fixture; no agent configuration description is available.",
            access: "Read" as const,
            declaredAgentIds: [],
            executionAgentIds: [],
            executionCount: 0,
            recentExecutionAt: null,
            recentExecutionIds: [],
          }
          current.executionCount += 1
          if (!current.executionAgentIds.includes(step.agentId)) current.executionAgentIds.push(step.agentId)
          if (!current.recentExecutionIds.includes(execution.id)) current.recentExecutionIds.push(execution.id)
          if (!current.recentExecutionAt || execution.startedAt > current.recentExecutionAt) current.recentExecutionAt = execution.startedAt
          catalog.set(toolName, current)
        }
      }
    }
  }
  return [...catalog.values()].sort((a, b) => a.name.localeCompare(b.name))
})()
