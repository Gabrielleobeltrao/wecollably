import assert from "node:assert/strict"
import { test } from "node:test"
import { webcrypto } from "node:crypto"
import express from "express"
import { betterAuth } from "better-auth"

if (typeof globalThis.crypto === "undefined") {
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: webcrypto })
}

test("requireAuth accepts a real Better Auth session cookie and rejects a missing cookie", async () => {
  const [{ createRequireAuth }, { User }] = await Promise.all([
    import("../src/middleware/requireAuth.js"),
    import("../src/models/user.js"),
  ])

  const sessionAuth = betterAuth({
    secret: "collabs-session-test-secret-with-at-least-32-characters",
    baseURL: "http://127.0.0.1:8181",
    emailAndPassword: { enabled: true, requireEmailVerification: false },
    advanced: {
      cookies: { session_token: { name: "wc_session_v2" } },
      defaultCookieAttributes: { sameSite: "lax", secure: false, httpOnly: true },
    },
  })
  const signup = await sessionAuth.handler(new Request("http://127.0.0.1:8181/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Collabs Auth Test",
      email: "collabs-auth-test@example.invalid",
      password: "Collabs-auth-test-password-123",
    }),
  }))
  assert.equal(signup.status, 200)
  const setCookie = signup.headers.get("set-cookie") || ""
  const sessionCookie = setCookie.match(/(?:^|,\s*)(wc_session_v2=[^;,]+)/)?.[1]
  assert.ok(sessionCookie, "Better Auth should issue the configured session cookie")

  const userModel = User as any
  const originalFindOne = userModel.findOne
  const testUser = {
    _id: "507f1f77bcf86cd799439011",
    email: "collabs-auth-test@example.invalid",
    role: "Creator",
    plan: "max",
    username: "collabs-auth-test",
    publicProfile: { slug: "collabs-auth-test" },
  }

  userModel.findOne = () => ({ catch: async () => testUser })

  const app = express()
  const requireAuth = createRequireAuth((headers) => sessionAuth.api.getSession({ headers }) as any)
  app.get("/protected", requireAuth, (req, res) => {
    res.json({ id: String((req.user as any)?._id), role: (req.user as any)?.role })
  })
  const server = app.listen(0, "127.0.0.1")

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve)
      server.once("error", reject)
    })
    const address = server.address()
    assert.ok(address && typeof address !== "string")
    const endpoint = `http://127.0.0.1:${address.port}/protected`

    const anonymous = await fetch(endpoint)
    assert.equal(anonymous.status, 401)
    assert.deepEqual(await anonymous.json(), { error: "unauthorized" })

    const forged = await fetch(endpoint, { headers: { cookie: "wc_session_v2=not-a-valid-session" } })
    assert.equal(forged.status, 401)
    assert.deepEqual(await forged.json(), { error: "unauthorized" })

    const authenticated = await fetch(endpoint, { headers: { cookie: sessionCookie } })
    assert.equal(authenticated.status, 200)
    assert.deepEqual(await authenticated.json(), { id: testUser._id, role: "Creator" })
  } finally {
    userModel.findOne = originalFindOne
    const closing = new Promise<void>((resolve) => server.close(() => resolve()))
    server.closeAllConnections()
    await closing
  }
})
