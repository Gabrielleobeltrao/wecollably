const FALLBACK_URL = "/"
const SHELL_CACHE = "wecollably-app-shell-v1"

async function cacheAppShell() {
  const cache = await caches.open(SHELL_CACHE)
  const rootRequest = new Request(new URL("/", self.location.origin), { cache: "reload" })
  const response = await fetch(rootRequest)
  if (!response.ok) throw new Error("Could not fetch the app shell")
  const html = await response.clone().text()
  await cache.put(rootRequest, response)

  // Cache only the public, content-hashed Vite bundle referenced by index.html.
  // Authenticated API responses and user content are never placed in Cache Storage.
  const assetPaths = [...html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g)].map(match => match[1])
  await Promise.all(assetPaths.map(async path => {
    try {
      const request = new Request(new URL(path, self.location.origin), { cache: "reload" })
      const asset = await fetch(request)
      if (asset.ok) await cache.put(request, asset)
    } catch { /* a missing optional asset should not block installation */ }
  }))
  await Promise.all(["/manifest.webmanifest", "/icons/wecollably-192.png", "/icons/wecollably-512.png"].map(async path => {
    try {
      const request = new Request(new URL(path, self.location.origin), { cache: "reload" })
      const asset = await fetch(request)
      if (asset.ok) await cache.put(request, asset)
    } catch { /* optional metadata / icons */ }
  }))
}

self.addEventListener("install", event => {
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
    event.respondWith(fetch(request).catch(async () => (await caches.match(rootRequest)) || Response.error()))
    return
  }

  if (url.pathname.startsWith("/assets/")) {
    event.respondWith((async () => {
      const cached = await caches.match(request)
      if (cached) return cached
      return fetch(request)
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

  const title = String(payload.title || "WeCollably")
  const options = {
    body: String(payload.body || "You have a new update."),
    icon: "/icons/wecollably-192.png",
    badge: "/icons/wecollably-192.png",
    tag: payload.notificationId ? `wecollably-${payload.notificationId}` : undefined,
    data: { url: typeof payload.url === "string" && payload.url.startsWith("/") && !payload.url.startsWith("//") ? payload.url : FALLBACK_URL },
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener("notificationclick", event => {
  event.notification.close()
  const target = event.notification.data?.url || FALLBACK_URL
  event.waitUntil((async () => {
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
