export async function onRequest(context: { request: Request }): Promise<Response> {
  const target = new URL(context.request.url)
  target.protocol = "https:"
  target.hostname = "api.wecollably.com"
  target.port = ""

  return fetch(new Request(target, context.request))
}
