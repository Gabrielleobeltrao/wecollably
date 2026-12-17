import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiTeamPlatformControlSchema = new Schema({
  key: { type: String, required: true, unique: true, default: "global" },
  managerChatEnabled: { type: Boolean, default: true },
  automationsEnabled: { type: Boolean, default: true },
  lastUpdatedByUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true, collection: "aiTeamPlatformControls" })

export type AiTeamPlatformControlDoc = InferSchemaType<typeof AiTeamPlatformControlSchema> & { _id: Types.ObjectId }
export const AiTeamPlatformControl = model<AiTeamPlatformControlDoc>("AiTeamPlatformControl", AiTeamPlatformControlSchema)
