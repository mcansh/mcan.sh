import { coepHeaders } from "./coep.ts"
import { coopHeaders } from "./coop.ts"
import { corpHeaders } from "./corp.ts"
import { permissionsPolicyHeaders } from "./permissions-policy.ts"
import { withResponseHeaders } from "./response-headers.ts"

export const browserHeaders = {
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

export function applySecurityHeaders(response: Response): Response {
  return withResponseHeaders(response, securityHeaderValues)
}
