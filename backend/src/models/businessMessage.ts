import { model, Schema, Types } from "mongoose"

const BusinessMessageAttachmentSchema = new Schema({
  filename: { type: String, required: true },
  size: { type: Number, default: 0 },
  contentType: { type: String, default: "application/octet-stream" },
  gridfsId: { type: Schema.Types.ObjectId, default: null },
}, { _id: false })

const BusinessMessageSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true },
  mailboxId: { type: Schema.Types.ObjectId, ref: "BusinessMailbox", required: true },
  conversationId: { type: Schema.Types.ObjectId, ref: "BusinessConversation", required: true },
  direction: { type: String, enum: ["inbound", "outbound"], required: true, index: true },
  fromAddress: { type: String, required: true, lowercase: true, trim: true },
  fromName: { type: String, default: "" },
  toAddress: { type: String, required: true, lowercase: true, trim: true },
  subject: { type: String, default: "" },
  html: { type: String, default: "" },
  text: { type: String, default: "" },
  messageId: { type: String, default: null },
  inReplyTo: { type: String, default: null },
  references: { type: String, default: null },
  provider: { type: String, default: null },
  providerMsgId: { type: String, default: null },
  internalDeliveryId: { type: String, default: null },
  attachments: { type: [BusinessMessageAttachmentSchema], default: [] },
  status: { type: String, enum: ["queued", "sent", "delivered", "received", "failed"], default: "received" },
  error: { type: String, default: null },
  sentByUserId: { type: String, default: null },
  idempotencyKey: { type: String, default: null },
  firstOpenAt: { type: Date, default: null },
}, { timestamps: true })

BusinessMessageSchema.index({ conversationId: 1, createdAt: 1 })
BusinessMessageSchema.index({ workspaceId: 1, mailboxId: 1, direction: 1, createdAt: 1 })
BusinessMessageSchema.index({ mailboxId: 1, messageId: 1 }, { unique: true, partialFilterExpression: { messageId: { $type: "string" } } })
BusinessMessageSchema.index({ workspaceId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } })
BusinessMessageSchema.index({ internalDeliveryId: 1 }, { unique: true, partialFilterExpression: { internalDeliveryId: { $type: "string" } } })

export type BusinessMessageDoc = {
  _id: Types.ObjectId
  workspaceId: Types.ObjectId
  mailboxId: Types.ObjectId
  conversationId: Types.ObjectId
  direction: "inbound" | "outbound"
  fromAddress: string
  fromName: string
  toAddress: string
  subject: string
  html: string
  text: string
  messageId: string | null
  inReplyTo: string | null
  references: string | null
  provider: string | null
  providerMsgId: string | null
  internalDeliveryId: string | null
  attachments: Array<{ filename: string; size: number; contentType: string; gridfsId: Types.ObjectId | null }>
  status: "queued" | "sent" | "delivered" | "received" | "failed"
  error: string | null
  sentByUserId: string | null
  idempotencyKey: string | null
  firstOpenAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export const BusinessMessage = model<BusinessMessageDoc>("BusinessMessage", BusinessMessageSchema)
