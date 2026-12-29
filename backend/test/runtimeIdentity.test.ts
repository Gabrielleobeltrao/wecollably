import test from "node:test"
import assert from "node:assert/strict"
import { getRuntimeIdentity } from "../src/services/runtimeIdentity.js"

test("runtime identity reports deployment metadata without environment secrets", () => {
  const previousCommit = process.env.RENDER_GIT_COMMIT
  const previousInstance = process.env.RENDER_INSTANCE_ID
  process.env.RENDER_GIT_COMMIT = "abcdef0123456789"
  process.env.RENDER_INSTANCE_ID = "srv-test-instance"
  try {
    const identity = getRuntimeIdentity()
    assert.equal(identity.commitSha, "abcdef0123456789")
    assert.equal(identity.instanceId, "srv-test-instance")
    assert.equal(identity.architectureVersion, "llm-first-v1")
    assert.ok(identity.runtimeId.length > 10)
    assert.equal(Object.hasOwn(identity, "apiKey"), false)
  } finally {
    if (previousCommit === undefined) delete process.env.RENDER_GIT_COMMIT
    else process.env.RENDER_GIT_COMMIT = previousCommit
    if (previousInstance === undefined) delete process.env.RENDER_INSTANCE_ID
    else process.env.RENDER_INSTANCE_ID = previousInstance
  }
})

test("runtime identity rejects malformed deployment SHA values", () => {
  const previous = process.env.RENDER_GIT_COMMIT
  process.env.RENDER_GIT_COMMIT = "not-a-sha"
  try {
    assert.match(getRuntimeIdentity().commitSha, /^(unknown|[a-f0-9]{7,64})$/)
  } finally {
    if (previous === undefined) delete process.env.RENDER_GIT_COMMIT
    else process.env.RENDER_GIT_COMMIT = previous
  }
})

test("runtime identity reads Coolify's deployed SOURCE_COMMIT", () => {
  const keys = ["RENDER_GIT_COMMIT", "GIT_COMMIT_SHA", "SOURCE_COMMIT", "SOURCE_VERSION"] as const
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  delete process.env.RENDER_GIT_COMMIT
  delete process.env.GIT_COMMIT_SHA
  delete process.env.SOURCE_VERSION
  process.env.SOURCE_COMMIT = "50994fcd264b8d0474a7388d18357f95fc76e82f"
  try {
    assert.equal(getRuntimeIdentity().commitSha, "50994fcd264b8d0474a7388d18357f95fc76e82f")
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
})
