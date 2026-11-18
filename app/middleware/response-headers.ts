import type { Middleware } from "remix/router"

export function responseHeaders(values: Record<string, string>): Middleware {
  return async (_context, next) => withResponseHeaders(await next(), values)
}

export function withResponseHeaders(response: Response, values: Record<string, string>): Response {
  let headers = new Headers(response.headers)
  for (let [name, value] of Object.entries(values)) {
    headers.set(name, value)
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
