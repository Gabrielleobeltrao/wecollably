import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiTeamActivityEventSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  executionId: { type: Schema.Types.ObjectId, ref: "AiTeamExecution", required: true },
  conversationId: { type: Schema.Types.ObjectId, ref: "AiTeamConversation", default: null },
  assignmentId: { type: Schema.Types.ObjectId, ref: "AiTeamAssignment", default: null },
  sequence: { type: Number, min: 1, required: true },
  eventType: { type: String, enum: ["run_started", "step", "run_finished", "entity_changed"], required: true },
  collabId: { type: String, default: null, maxlength: 80 },
  collabName: { type: String, default: null, maxlength: 100 },
  collabRole: { type: String, enum: ["LEAD", "MANAGER", "SPECIALIST", null], default: null },
  stepKind: { type: String, enum: ["manager", "department_manager", "specialist", "workflow", "tool", "policy", null], default: null },
  toolName: { type: String, default: null, maxlength: 100 },
  stepStatus: { type: String, enum: ["succeeded", "failed", "skipped", "blocked", null], default: null },
  executionStatus: { type: String, enum: ["running", "succeeded", "partial", "failed", "blocked", "skipped"], required: true },
  // Safe entity-level presence payload. Only inbox identifiers and category
  // labels are recorded; message bodies, subjects, and addresses are omitted.
  entityType: { type: String, enum: ["inbox_conversation", null], default: null },
  entityId: { type: Schema.Types.ObjectId, default: null },
  changeType: { type: String, enum: ["categorized", "uncategorized", null], default: null },
  entityLabel: { type: String, default: null, maxlength: 60 },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
}, { timestamps: false, collection: "aiTeamActivityEvents" })

AiTeamActivityEventSchema.index({ userId: 1, _id: 1 })
AiTeamActivityEventSchema.index({ executionId: 1, sequence: 1 }, { unique: true })
AiTeamActivityEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export type AiTeamActivityEventDoc = InferSchemaType<typeof AiTeamActivityEventSchema> & { _id: Types.ObjectId }
export const AiTeamActivityEvent = model<AiTeamActivityEventDoc>("AiTeamActivityEvent", AiTeamActivityEventSchema)
