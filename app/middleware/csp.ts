import { getContext } from "remix/middleware/async-context"
import { csp, getCspNonce } from "remix/middleware/csp"

import type { AppConfig } from "../utils/env.ts"

export function getNonce(): string {
  let context = getContext()
  let nonce = getCspNonce(context)
  if (!nonce) throw new Error("CSP middleware is not installed")
  return nonce
}

export function contentSecurityPolicy(config: AppConfig): ReturnType<typeof csp> {
  let sentryOrigin = config.SENTRY_DSN && new URL(config.SENTRY_DSN).origin
  let reportUrl = config.SENTRY_REPORT_URL
  return csp({
    filter: () => true,
    reportingEndpoints: reportUrl ? { "csp-endpoint": reportUrl } : undefined,
    policy({ context, nonce }) {
      let isLocalhost =
        ["localhost", "127.0.0.1", "[::1]"].includes(context.url.hostname) ||
        context.url.hostname.endsWith(".localhost")
      return {
        defaultSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
        imgSrc: [
          "'self'",
          `https://res.cloudinary.com/${config.CLOUDINARY_CLOUD_NAME}/image/upload/`,
        ],
        scriptSrc: ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"],
        connectSrc: [
          "'self'",
          ...(config.mode === "development" ? ["ws:", "wss:"] : []),
          ...(sentryOrigin ? [sentryOrigin] : []),
        ],
        manifestSrc: ["'self'"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        upgradeInsecureRequests: config.mode === "production" && !isLocalhost,
        reportUri: reportUrl ? [reportUrl] : undefined,
        reportTo: reportUrl ? "csp-endpoint" : undefined,
      }
    },
  })
}
