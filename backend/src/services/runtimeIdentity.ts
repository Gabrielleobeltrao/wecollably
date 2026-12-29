import { randomUUID } from "node:crypto"

export const HUB_ARCHITECTURE_VERSION = "llm-first-v1"
const processRuntimeId = randomUUID()

export function getRuntimeIdentity() {
  const commitSha = String(process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT_SHA || process.env.SOURCE_VERSION || "unknown").trim().slice(0, 64)
  const instanceId = String(process.env.RENDER_INSTANCE_ID || "").trim().slice(0, 120) || null
  return { runtimeId: processRuntimeId, instanceId, commitSha, architectureVersion: HUB_ARCHITECTURE_VERSION }
}
