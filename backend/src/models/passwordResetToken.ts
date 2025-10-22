import mongoose from "mongoose"

const PasswordResetTokenSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, index: true, required: true, ref: "User" },
  tokenHash: { type: String, required: true },
  expiresAt: { type: Date, required: true, index: true },
  usedAt: { type: Date },
  createdAt: { type: Date, default: Date.now },
})

PasswordResetTokenSchema.index({ userId: 1, createdAt: -1 })

export const PasswordResetToken = mongoose.model("PasswordResetToken", PasswordResetTokenSchema)