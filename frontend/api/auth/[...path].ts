export const config = { runtime: "edge" }

export default async function handler(request: Request): Promise<Response> {
  const incoming = new URL(request.url)
  const target = new URL(`${incoming.pathname}${incoming.search}`, "https://api.wecollably.com")
  const headers = new Headers(request.headers)
  headers.delete("host")
  headers.delete("content-length")

  return fetch(new Request(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
    redirect: "manual",
  }))
}
