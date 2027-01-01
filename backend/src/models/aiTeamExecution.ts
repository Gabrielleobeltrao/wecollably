import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiTeamExecutionStepSchema = new Schema({
  agentId: { type: String, required: true, maxlength: 80 },
  agentName: { type: String, required: true, maxlength: 100 },
  kind: { type: String, enum: ["manager", "department_manager", "specialist", "workflow", "tool", "policy"], required: true },
  status: { type: String, enum: ["succeeded", "failed", "skipped", "blocked"], default: "succeeded" },
  model: { type: String, default: null, maxlength: 80 },
  toolName: { type: String, default: null, maxlength: 100 },
  promptSummary: { type: String, default: "", maxlength: 1200 },
  outputSummary: { type: String, default: "", maxlength: 1600 },
  durationMs: { type: Number, min: 0, default: 0 },
  inputTokens: { type: Number, min: 0, default: 0 },
  outputTokens: { type: Number, min: 0, default: 0 },
  cachedInputTokens: { type: Number, min: 0, default: 0 },
  cacheWriteTokens: { type: Number, min: 0, default: 0 },
  cacheTelemetryCalls: { type: Number, min: 0, default: 0 },
  creditsCharged: { type: Number, min: 0, default: 0 },
  estimatedCostUsd: { type: Number, min: 0, default: null },
  learning: { type: Schema.Types.Mixed, default: null },
}, { _id: false })
const AiTeamRouteOverrideSchema = new Schema({
  from: { type: String, required: true, maxlength: 80 },
  to: { type: String, required: true, maxlength: 80 },
  reason: { type: String, required: true, maxlength: 120 },
}, { _id: false })

const AiTeamExecutionSchema = new Schema({
  demoSeedId: { type: String, default: null, maxlength: 80 },
  demoSeedKey: { type: String, default: null, maxlength: 120 },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  conversationId: { type: Schema.Types.ObjectId, ref: "AiTeamConversation", default: null, index: true },
  workflowTaskId: { type: String, default: null, maxlength: 48, index: true },
  workflowStatus: { type: String, enum: ["active", "awaiting_input", "awaiting_confirmation", "completed", "cancelled", "failed", "blocked", "superseded", null], default: null },
  workflowTransition: { type: String, default: null, maxlength: 100 },
  workflowInteractionKind: { type: String, default: null, maxlength: 80 },
  workflowInteractionField: { type: String, default: null, maxlength: 80 },
  workflowTaskDecision: { type: String, enum: ["continue_current", "start_new", "resume_paused", "none", null], default: null },
  workflowResumeTaskId: { type: String, default: null, maxlength: 48 },
  responseLanguage: { type: String, enum: ["pt", "en", null], default: null },
  // Client-generated idempotency key prevents a retried chat POST from running
  // the same LLM request or charging credits twice.
  clientRequestId: { type: String, default: null, maxlength: 80 },
  automationId: { type: String, default: null, maxlength: 80, index: true },
  assignmentId: { type: Schema.Types.ObjectId, ref: "AiTeamAssignment", default: null, index: true },
  trigger: { type: String, enum: ["chat", "schedule", "event"], required: true },
  status: { type: String, enum: ["running", "succeeded", "partial", "failed", "blocked", "skipped"], default: "running", index: true },
  intent: { type: String, default: "", maxlength: 100 },
  requestSummary: { type: String, default: "", maxlength: 1200 },
  resultSummary: { type: String, default: "", maxlength: 2000 },
  errorCode: { type: String, default: null, maxlength: 100 },
  // Sanitized provider/handler exception labels only; never raw request data.
  failureDetails: { type: Schema.Types.Mixed, default: null },
  routedAction: { type: String, default: null, maxlength: 80 },
  routeOverrides: { type: [AiTeamRouteOverrideSchema], default: [] },
  promptVersion: { type: String, default: null, maxlength: 80 },
  routeConfidence: { type: String, enum: ["low", "medium", "high", null], default: null },
  recoveryAttempts: { type: Number, min: 0, max: 3, default: 0 },
  failureStage: { type: String, default: null, maxlength: 80 },
  userOutcome: { type: String, enum: ["helpful", "needs_improvement", null], default: null },
  userOutcomeAt: { type: Date, default: null },
  planSnapshot: { type: String, default: "free", maxlength: 20 },
  model: { type: String, default: null, maxlength: 80 },
  runtimeId: { type: String, default: null, maxlength: 80 },
  runtimeCommitSha: { type: String, default: null, maxlength: 64 },
  architectureVersion: { type: String, default: null, maxlength: 40 },
  // Same opaque execution correlation key is propagated across Hub stages.
  traceId: { type: String, default: null, maxlength: 80, index: true },
  // Compact per-stage events; each execution retains only the most recent 64.
  traceEventCount: { type: Number, min: 0, default: 0 },
  traceEvents: { type: [Schema.Types.Mixed], default: [] },
  modelCalls: { type: [Schema.Types.Mixed], default: [] },
  modelCallCount: { type: Number, min: 0, default: 0 },
  contextMetrics: { type: Schema.Types.Mixed, default: null },
  capabilityEvents: { type: [Schema.Types.Mixed], default: [] },
  toolDiscoveryEvents: { type: [Schema.Types.Mixed], default: [] },
  inputTokens: { type: Number, min: 0, default: 0 },
  outputTokens: { type: Number, min: 0, default: 0 },
  creditsCharged: { type: Number, min: 0, default: 0 },
  // Estimated from the model's current official token rates, with optional
  // server-side rate overrides; this is not a provider invoice amount.
  estimatedCostUsd: { type: Number, min: 0, default: null },
  durationMs: { type: Number, min: 0, default: 0 },
  // Monotonic activity cursor used to order independently persisted Collabs
  // activity events across overlapping workers and reconnects.
  activitySequence: { type: Number, min: 0, default: 0 },
  steps: { type: [AiTeamExecutionStepSchema], default: [] },
  startedAt: { type: Date, default: Date.now, index: true },
  createdAt: { type: Date, default: Date.now, index: true },
  completedAt: { type: Date, default: null },
}, { timestamps: false })

AiTeamExecutionSchema.index({ userId: 1, createdAt: -1 })
AiTeamExecutionSchema.index({ status: 1, createdAt: -1 })
AiTeamExecutionSchema.index({ status: 1, trigger: 1, assignmentId: 1, startedAt: 1 })
AiTeamExecutionSchema.index(
  { userId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: "string" } } },
)

export type AiTeamExecutionDoc = InferSchemaType<typeof AiTeamExecutionSchema> & { _id: Types.ObjectId }
export const AiTeamExecution = model<AiTeamExecutionDoc>("AiTeamExecution", AiTeamExecutionSchema)
