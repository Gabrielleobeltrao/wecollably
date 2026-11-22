export async function onRequest(context: { request: Request }): Promise<Response> {
  const target = new URL(context.request.url)
  target.protocol = "https:"
  target.hostname = "api.wecollably.com"
  target.port = ""

  // Keep the browser on the app's origin while the backend handles Better Auth.
  // This lets Safari/PWA store the HttpOnly session cookie in the app's site context.
  return fetch(new Request(target, context.request))
}
