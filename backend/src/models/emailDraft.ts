import { Schema, model, InferSchemaType, Types } from "mongoose"

const DraftAttachmentSchema = new Schema(
  {
    filename: { type: String, required: true },
    contentType: { type: String, default: null },
    content: { type: String, required: true },
    size: { type: Number, default: 0 },
  },
  { _id: false },
)

const EmailDraftSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    kind: { type: String, enum: ["custom", "brand"], default: "custom", index: true },
    brandId: { type: Schema.Types.ObjectId, ref: "Brand", default: null },
    brandName: { type: String, default: "" },
    recipients: { type: [String], default: [] },
    recipientText: { type: String, default: "" },
    subject: { type: String, default: "" },
    html: { type: String, default: "" },
    attachments: { type: [DraftAttachmentSchema], default: [] },
  },
  { timestamps: true },
)

EmailDraftSchema.index({ userId: 1, updatedAt: -1 })

export type EmailDraftDoc = InferSchemaType<typeof EmailDraftSchema> & { _id: Types.ObjectId }
export const EmailDraft = model<EmailDraftDoc>("EmailDraft", EmailDraftSchema)
