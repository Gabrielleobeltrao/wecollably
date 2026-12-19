import { model, Schema, Types } from "mongoose"

const TalentProfileEditEventSchema = new Schema({
  managerUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  creatorUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  changedFields: { type: [{ type: String, enum: [
    "firstName", "lastName", "username", "birthday", "bio", "niche", "contentStyle", "languages",
    "featuredWork", "featuredWorkPlatformOrder", "featuredWorkPlatformVisibility", "showLocation", "showBirthday",
    "showContentStyle", "showLanguages", "socialVisibilityConfigured", "showInstagram", "showTikTok", "showYouTube",
    "socialOrder", "bannerTheme", "addresses", "social:instagram", "social:tiktok", "social:youtube", "profilePhoto",
  ] }], default: [] },
}, { timestamps: { createdAt: true, updatedAt: false } })

TalentProfileEditEventSchema.index({ creatorUserId: 1, createdAt: -1 })

export type TalentProfileEditEventDoc = {
  _id: Types.ObjectId
  managerUserId: Types.ObjectId
  creatorUserId: Types.ObjectId
  changedFields: string[]
  createdAt: Date
}

export const TalentProfileEditEvent = model<TalentProfileEditEventDoc>("TalentProfileEditEvent", TalentProfileEditEventSchema)
