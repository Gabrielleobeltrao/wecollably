import { Schema, model, Types, InferSchemaType } from "mongoose"

const TalentPeerMessageSchema = new Schema({
  senderUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  content: { type: String, required: true, trim: true, maxlength: 4000 },
  createdAt: { type: Date, default: Date.now },
}, { _id: true, timestamps: false })

const TalentPeerConversationSchema = new Schema({
  relationshipId: { type: Schema.Types.ObjectId, ref: "TalentRelationship", required: true, unique: true, index: true },
  managerUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  creatorUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  messages: { type: [TalentPeerMessageSchema], default: [] },
  managerUnreadCount: { type: Number, min: 0, default: 0 },
  creatorUnreadCount: { type: Number, min: 0, default: 0 },
  lastMessageAt: { type: Date, default: Date.now, index: true },
}, { timestamps: true, collection: "talentPeerConversations" })

TalentPeerConversationSchema.index({ relationshipId: 1 }, { unique: true })
TalentPeerConversationSchema.index({ managerUserId: 1, lastMessageAt: -1 })
TalentPeerConversationSchema.index({ creatorUserId: 1, lastMessageAt: -1 })

export type TalentPeerConversationDoc = InferSchemaType<typeof TalentPeerConversationSchema> & { _id: Types.ObjectId }
export const TalentPeerConversation = model<TalentPeerConversationDoc>("TalentPeerConversation", TalentPeerConversationSchema)
