import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"

const candidate = process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT_SHA || process.env.SOURCE_COMMIT || process.env.SOURCE_VERSION || (() => {
  try { return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() }
  catch { return "unknown" }
})()
const commitSha = /^[a-f0-9]{7,64}$/i.test(String(candidate).trim()) ? String(candidate).trim().toLowerCase() : "unknown"
const output = resolve(process.cwd(), "dist/build-identity.json")
mkdirSync(dirname(output), { recursive: true })
writeFileSync(output, `${JSON.stringify({ commitSha })}\n`, { mode: 0o644 })
