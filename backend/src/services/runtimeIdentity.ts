import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

export const HUB_ARCHITECTURE_VERSION = "llm-first-v1"
const processRuntimeId = randomUUID()
function builtCommitSha() {
  try {
    const path = fileURLToPath(new URL("../build-identity.json", import.meta.url))
    const parsed = JSON.parse(readFileSync(path, "utf8"))
    const value = String(parsed?.commitSha || "").trim()
    return /^[a-f0-9]{7,64}$/i.test(value) ? value.toLowerCase() : "unknown"
  } catch { return "unknown" }
}
const buildCommitSha = builtCommitSha()

export function getRuntimeIdentity() {
  const deployedCommit = String(process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT_SHA || process.env.SOURCE_COMMIT || process.env.SOURCE_VERSION || "").trim()
  const commitSha = /^[a-f0-9]{7,64}$/i.test(deployedCommit) ? deployedCommit.toLowerCase() : buildCommitSha
  const instanceId = String(process.env.RENDER_INSTANCE_ID || "").trim().slice(0, 120) || null
  return { runtimeId: processRuntimeId, instanceId, commitSha, architectureVersion: HUB_ARCHITECTURE_VERSION }
}
