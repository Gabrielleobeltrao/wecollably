import { randomBytes } from "node:crypto"
import { User } from "../models/user.js"

function profileSlugBase(user: { firstName?: string | null; lastName?: string | null }) {
  return `${String(user.firstName || "").trim()}-${String(user.lastName || "").trim()}`
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "creator"
}

/** Public profiles are permanent; create a stable URL the first time a creator authenticates. */
export async function ensureCreatorPublicProfileSlug(user: {
  _id: unknown
  firstName?: string | null
  lastName?: string | null
  publicProfile?: { slug?: string | null } | null
}) {
  const currentSlug = String(user.publicProfile?.slug || "").trim().toLowerCase()
  if (currentSlug) return currentSlug
  if (!user._id) throw new Error("Cannot create a public creator profile without a user id")

  const base = profileSlugBase(user)
  for (let attempt = 0; attempt < 10; attempt++) {
    const slug = `${base}-${randomBytes(6).toString("hex")}`
    try {
      const updated = await User.findOneAndUpdate(
        {
          _id: user._id,
          $or: [
            { "publicProfile.slug": { $exists: false } },
            { "publicProfile.slug": null },
            { "publicProfile.slug": "" },
          ],
        },
        { $set: { "publicProfile.slug": slug, "publicProfile.published": true } },
        { new: true },
      ).select("publicProfile.slug").lean() as any

      if (updated?.publicProfile?.slug) return String(updated.publicProfile.slug)

      // Another request for this same creator may have won the race.
      const latest = await User.findById(user._id).select("publicProfile.slug").lean() as any
      if (latest?.publicProfile?.slug) return String(latest.publicProfile.slug)
    } catch (error: any) {
      if (error?.code !== 11000) throw error
    }
  }

  throw new Error("Could not allocate a unique public creator profile URL")
}
