import { model, Schema, Types } from "mongoose"

const BusinessConversationSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true },
  mailboxId: { type: Schema.Types.ObjectId, ref: "BusinessMailbox", required: true },
  replyToken: { type: String, default: null, unique: true, sparse: true, index: true },
  contactEmail: { type: String, required: true, lowercase: true, trim: true, index: true },
  contactName: { type: String, default: "", trim: true },
  subject: { type: String, default: "" },
  lastMessageAt: { type: Date, default: Date.now },
  lastDirection: { type: String, enum: ["inbound", "outbound"], default: "inbound" },
  lastPreview: { type: String, default: "" },
  unreadCount: { type: Number, default: 0 },
  status: { type: String, enum: ["open", "archived", "trash"], default: "open", index: true },
  categoryId: { type: Schema.Types.ObjectId, ref: "BusinessInboxCategory", default: null, index: true },
  campaignApplicationIds: { type: [{ type: Schema.Types.ObjectId, ref: "BusinessCampaignApplication" }], default: [] },
}, { timestamps: true })

BusinessConversationSchema.index({ workspaceId: 1, mailboxId: 1, lastMessageAt: -1 })
BusinessConversationSchema.index({ workspaceId: 1, mailboxId: 1, status: 1, lastMessageAt: -1, _id: -1 })
BusinessConversationSchema.index({ workspaceId: 1, mailboxId: 1, status: 1, categoryId: 1 })
BusinessConversationSchema.index({ workspaceId: 1, mailboxId: 1, contactEmail: 1, subject: 1, lastMessageAt: -1 })

export type BusinessConversationDoc = {
  _id: Types.ObjectId
  workspaceId: Types.ObjectId
  mailboxId: Types.ObjectId
  replyToken: string | null
  contactEmail: string
  contactName: string
  subject: string
  lastMessageAt: Date
  lastDirection: "inbound" | "outbound"
  lastPreview: string
  unreadCount: number
  status: "open" | "archived" | "trash"
  categoryId: Types.ObjectId | null
  campaignApplicationIds?: Types.ObjectId[]
  createdAt: Date
  updatedAt: Date
}

export const BusinessConversation = model<BusinessConversationDoc>("BusinessConversation", BusinessConversationSchema)
