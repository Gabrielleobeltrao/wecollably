import { model, Schema, Types } from "mongoose"

const BusinessMailboxSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true },
  localPart: { type: String, required: true, lowercase: true, trim: true },
  address: { type: String, required: true, lowercase: true, trim: true, unique: true },
  displayName: { type: String, default: "", trim: true, maxlength: 120 },
  mailboxType: { type: String, enum: ["workspace", "member", "custom"], default: "custom", index: true },
  isPrimary: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true, index: true },
  // Public directory visibility is independent from mailbox activation.
  isVisible: { type: Boolean, default: true, index: true },
  createdByUserId: { type: String, required: true },
}, { timestamps: true })

BusinessMailboxSchema.index({ workspaceId: 1, localPart: 1 }, { unique: true })

export type BusinessMailboxDoc = {
  _id: Types.ObjectId
  workspaceId: Types.ObjectId
  localPart: string
  address: string
  displayName: string
  mailboxType: "workspace" | "member" | "custom"
  isPrimary: boolean
  isActive: boolean
  isVisible: boolean
  createdByUserId: string
  createdAt: Date
}

export const BusinessMailbox = model<BusinessMailboxDoc>("BusinessMailbox", BusinessMailboxSchema)
