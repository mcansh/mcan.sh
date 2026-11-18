import { coep, coepHeaders } from "./coep.ts"
import { coop, coopHeaders } from "./coop.ts"
import { corp, corpHeaders } from "./corp.ts"
import { permissionsPolicy, permissionsPolicyHeaders } from "./permissions-policy.ts"
import { responseHeaders, withResponseHeaders } from "./response-headers.ts"

const browserHeaders = {
  "Referrer-Policy": "same-origin",
  "Strict-Transport-Security": "max-age=15552000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "X-DNS-Prefetch-Control": "on",
  "X-Frame-Options": "DENY",
  "X-XSS-Protection": "1; mode=block",
}

const securityHeaderValues = {
  ...coepHeaders,
  ...coopHeaders,
  ...corpHeaders,
  ...permissionsPolicyHeaders,
  ...browserHeaders,
}

export const securityHeaderMiddleware = [
  coep(),
  coop(),
  corp(),
  permissionsPolicy,
  responseHeaders(browserHeaders),
]

export function applySecurityHeaders(response: Response): Response {
  return withResponseHeaders(response, securityHeaderValues)
}
