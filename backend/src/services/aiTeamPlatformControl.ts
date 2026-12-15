import { AiTeamPlatformControl } from "../models/aiTeamPlatformControl.js"

export async function getAiTeamPlatformControl() {
  return AiTeamPlatformControl.findOneAndUpdate(
    { key: "global" },
    { $setOnInsert: { key: "global", managerChatEnabled: true, automationsEnabled: true } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean()
}
