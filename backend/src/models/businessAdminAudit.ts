import { model, Schema, Types } from "mongoose"

const BusinessAdminAuditSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true, index: true },
  adminUserId: { type: String, required: true, index: true },
  action: { type: String, required: true, trim: true },
  entityType: { type: String, required: true, enum: ["workspace", "membership", "mailbox", "campaign", "application"] },
  entityId: { type: String, required: true },
  summary: { type: String, default: "", trim: true, maxlength: 500 },
  changes: { type: Schema.Types.Mixed, default: null },
}, { timestamps: true })

BusinessAdminAuditSchema.index({ workspaceId: 1, createdAt: -1 })

export type BusinessAdminAuditDoc = {
  _id: Types.ObjectId
  workspaceId: Types.ObjectId
  adminUserId: string
  action: string
  entityType: "workspace" | "membership" | "mailbox" | "campaign" | "application"
  entityId: string
  summary: string
  changes: unknown
  createdAt: Date
}

export const BusinessAdminAudit = model<BusinessAdminAuditDoc>("BusinessAdminAudit", BusinessAdminAuditSchema)
