import { Types } from "mongoose"
import { BusinessInboxCategory } from "../models/businessInboxCategory.js"

const TEAM_CATEGORY = {
  name: "Team",
  normalizedName: "team",
  color: "#5e51a8",
  icon: "users" as const,
  systemKey: "team" as const,
}

/** Creates or returns the protected default category for a workspace. */
export async function ensureBusinessTeamInboxCategory(workspaceId: Types.ObjectId | string) {
  const id = workspaceId instanceof Types.ObjectId ? workspaceId : new Types.ObjectId(String(workspaceId))
  const systemCategory = await BusinessInboxCategory.findOne({ workspaceId: id, systemKey: "team" })
  if (systemCategory) return systemCategory

  // Reuse a pre-existing user category named Team so its conversation links
  // remain intact while it becomes the workspace's built-in category.
  const namedCategory = await BusinessInboxCategory.findOne({ workspaceId: id, normalizedName: TEAM_CATEGORY.normalizedName })
  if (namedCategory) {
    namedCategory.set(TEAM_CATEGORY)
    await namedCategory.save()
    return namedCategory
  }

  try {
    return await BusinessInboxCategory.create({ workspaceId: id, ...TEAM_CATEGORY })
  } catch (error: any) {
    if (error?.code !== 11000) throw error
    const racedCategory = await BusinessInboxCategory.findOne({
      workspaceId: id,
      $or: [{ systemKey: "team" }, { normalizedName: TEAM_CATEGORY.normalizedName }],
    })
    if (!racedCategory) throw error
    if (racedCategory.systemKey !== "team") {
      racedCategory.set(TEAM_CATEGORY)
      await racedCategory.save()
    }
    return racedCategory
  }
}
