import { Schema, model, InferSchemaType, Types } from "mongoose"

const TalentInboxCategorySchema = new Schema({
  managerUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  creatorUserId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
  name: { type: String, required: true, trim: true, maxlength: 40 },
  normalizedName: { type: String, required: true, trim: true, lowercase: true },
  color: { type: String, required: true, default: "#5e51a8" },
  icon: { type: String, required: true, default: "tag" },
}, { timestamps: true })

TalentInboxCategorySchema.index({ managerUserId: 1, normalizedName: 1 }, { unique: true })

export type TalentInboxCategoryDoc = InferSchemaType<typeof TalentInboxCategorySchema> & { _id: Types.ObjectId }
export const TalentInboxCategory = model<TalentInboxCategoryDoc>("TalentInboxCategory", TalentInboxCategorySchema)
