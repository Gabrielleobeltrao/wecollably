import { Schema, model, Types, InferSchemaType } from "mongoose"

/**
 * Durable, account-scoped instance of a supported Collab automation.
 *
 * Runtime execution still belongs to the existing automation handlers. This
 * document owns the user's assignment state (enabled/paused, schedule, and
 * last run) so the workspace can display and control real work.
 */
const AiTeamAssignmentSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  automationId: {
    type: String,
    enum: ["max-inbox-auto-index", "inbox-auto-categorize", "inbox-reply", "brand-opportunity", "outreach-followup", "brand-discovery"],
    required: true,
  },
  collabId: { type: String, required: true, maxlength: 80 },
  assignmentKey: { type: String, required: true, default: "default", maxlength: 80 },
  title: { type: String, required: true, maxlength: 120 },
  trigger: { type: String, enum: ["schedule", "event"], required: true },
  status: { type: String, enum: ["active", "paused"], required: true, default: "paused", index: true },
  approvalMode: { type: String, enum: ["automatic", "review"], required: true, default: "review" },
  timezone: { type: String, default: "UTC", maxlength: 80 },
  intervalHours: { type: Number, min: 1, max: 168, default: null },
  nextRunAt: { type: Date, default: null, index: true },
  lastRunAt: { type: Date, default: null },
  lastExecutionId: { type: Schema.Types.ObjectId, ref: "AiTeamExecution", default: null },
  updatedByUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true, collection: "aiTeamAssignments" })

AiTeamAssignmentSchema.index({ userId: 1, automationId: 1, assignmentKey: 1 }, { unique: true })
AiTeamAssignmentSchema.index({ status: 1, trigger: 1, nextRunAt: 1 })

export type AiTeamAssignmentDoc = InferSchemaType<typeof AiTeamAssignmentSchema> & { _id: Types.ObjectId }
export const AiTeamAssignment = model<AiTeamAssignmentDoc>("AiTeamAssignment", AiTeamAssignmentSchema)
