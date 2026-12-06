const FALLBACK_URL = "/"
const SHELL_CACHE = "wecollably-app-shell-v2"

self.addEventListener("install", event => {
  // Activate immediately; don't delay app installation while downloading a
  // large JS bundle on a mobile connection. The shell fills the cache at runtime.
  event.waitUntil(self.skipWaiting())
})

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter(name => name.startsWith("wecollably-app-shell-") && name !== SHELL_CACHE).map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener("fetch", event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== self.location.origin) return

  if (request.mode === "navigate") {
    const rootRequest = new Request(new URL("/", self.location.origin))
    event.respondWith((async () => {
      try {
        const response = await fetch(request)
        if (response.ok) {
          const cache = await caches.open(SHELL_CACHE)
          await cache.put(rootRequest, response.clone())
        }
        return response
      } catch {
        return (await caches.match(rootRequest)) || Response.error()
      }
    })())
    return
  }

  if (url.pathname.startsWith("/assets/")) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request)
        if (response.ok && response.type === "basic") {
          const cache = await caches.open(SHELL_CACHE)
          await cache.put(request, response.clone())
        }
        return response
      } catch {
        return (await caches.match(request)) || Response.error()
      }
    })())
  }
})

self.addEventListener("push", event => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = { body: event.data?.text?.() || "" }
  }

  const title = String(payload.title || "WeCollably™")
  const receiptUrl = typeof payload.receiptUrl === "string" ? payload.receiptUrl : "/user/push/receipt"
  const options = {
    body: String(payload.body || "You have a new update."),
    icon: "/icons/wecollably-192-white.png",
    badge: "/icons/wecollably-192-white.png",
    tag: payload.notificationId ? `wecollably-${payload.notificationId}` : undefined,
    data: {
      url: typeof payload.url === "string" && payload.url.startsWith("/") && !payload.url.startsWith("//") ? payload.url : FALLBACK_URL,
      notificationId: String(payload.notificationId || ""),
      receiptUrl,
    },
  }
  event.waitUntil((async () => {
    await self.registration.showNotification(title, options)
    const notificationId = String(payload.notificationId || "")
    if (!/^[a-f\d]{24}$/i.test(notificationId)) return
    await fetch(receiptUrl, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationId, action: "received" }),
    }).catch(() => undefined)
  })())
})

self.addEventListener("notificationclick", event => {
  event.notification.close()
  const target = event.notification.data?.url || FALLBACK_URL
  event.waitUntil((async () => {
    const notificationId = String(event.notification.data?.notificationId || "")
    if (/^[a-f\d]{24}$/i.test(notificationId)) {
      await fetch(event.notification.data?.receiptUrl || "/user/push/receipt", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId, action: "clicked" }),
      }).catch(() => undefined)
    }
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) {
        await client.navigate(target)
        return client.focus()
      }
    }
    return self.clients.openWindow(target)
  })())
})
