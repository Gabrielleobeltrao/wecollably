import { Schema, model, InferSchemaType, Types } from "mongoose"

const InboxCategorySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    normalizedName: { type: String, required: true, trim: true, lowercase: true },
    color: { type: String, required: true, default: "#5e51a8" },
    icon: { type: String, required: true, default: "tag" },
  },
  { timestamps: true },
)

InboxCategorySchema.index({ userId: 1, normalizedName: 1 }, { unique: true })

export type InboxCategoryDoc = InferSchemaType<typeof InboxCategorySchema> & { _id: Types.ObjectId }
export const InboxCategory = model<InboxCategoryDoc>("InboxCategory", InboxCategorySchema)
