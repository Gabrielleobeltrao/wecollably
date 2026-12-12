import { Schema, model } from "mongoose"

const AdminEmailAttachmentSchema = new Schema(
  {
    filename: { type: String, required: true },
    size: { type: Number, default: 0 },
    contentType: { type: String, default: "application/octet-stream" },
    gridfsId: { type: Schema.Types.ObjectId, default: null },
  },
  { _id: false },
)

const AdminEmailClickSchema = new Schema(
  {
    at: { type: Date, required: true },
    url: { type: String, required: true },
  },
  { _id: false },
)

const AdminEmailReadReceiptSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    readAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
)

/** Endereços administrativos do domínio já configurado no MAIL_FROM_DOMAIN. */
const AdminEmailMailboxSchema = new Schema(
  {
    localPart: { type: String, required: true, lowercase: true, trim: true, unique: true },
    displayName: { type: String, default: "WeCollably", trim: true },
    isActive: { type: Boolean, default: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, collection: "adminEmailMailboxes" },
)

export const AdminEmailMailbox = model("AdminEmailMailbox", AdminEmailMailboxSchema)

/** Mensagens recebidas e mensagens compostas diretamente pelo admin. */
const AdminEmailMessageSchema = new Schema(
  {
    mailboxId: { type: Schema.Types.ObjectId, ref: "AdminEmailMailbox", required: true, index: true },
    threadId: { type: String, default: null, index: true },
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
    trackingId: { type: String, default: null, index: true },
    firstOpenAt: { type: Date, default: null },
    firstClickAt: { type: Date, default: null },
    clickCount: { type: Number, default: 0 },
    clicks: { type: [AdminEmailClickSchema], default: [] },
    readBy: { type: [AdminEmailReadReceiptSchema], default: [] },
    status: { type: String, enum: ["sent", "received", "failed"], default: "received" },
    error: { type: String, default: null },
    attachments: { type: [AdminEmailAttachmentSchema], default: [] },
    sentAt: { type: Date, default: null },
    receivedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "adminEmailMessages" },
)

AdminEmailMessageSchema.index(
  { mailboxId: 1, messageId: 1 },
  { unique: true, partialFilterExpression: { messageId: { $type: "string" } } },
)
AdminEmailMessageSchema.index({ mailboxId: 1, direction: 1, createdAt: -1 })
AdminEmailMessageSchema.index({ mailboxId: 1, threadId: 1, createdAt: 1 })
AdminEmailMessageSchema.index(
  { internalDeliveryId: 1 },
  { unique: true, partialFilterExpression: { internalDeliveryId: { $type: "string" } } },
)

export const AdminEmailMessage = model("AdminEmailMessage", AdminEmailMessageSchema)
