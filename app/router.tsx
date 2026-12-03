import { captureException } from "@sentry/cloudflare"
import { asyncContext } from "remix/middleware/async-context"
import { render } from "remix/middleware/render"
import { staticFiles } from "remix/middleware/static"
import type { MiddlewareContext } from "remix/router"
import { createRouter } from "remix/router"

import controller from "./actions/controller.tsx"
import { assets } from "./assets.ts"
import { coep } from "./middleware/coep.ts"
import { appConfig } from "./middleware/config.ts"
import { coop } from "./middleware/coop.ts"
import { corp } from "./middleware/corp.ts"
import { contentSecurityPolicy } from "./middleware/csp.ts"
import { permissionsPolicy } from "./middleware/permissions-policy.ts"
import { responseHeaders } from "./middleware/response-headers.ts"
import { browserHeaders } from "./middleware/security-headers.ts"
import { routes } from "./routes.ts"
import { NotFoundPage } from "./ui/not-found-page.tsx"
import type { AppConfig } from "./utils/env.ts"
import { env } from "./utils/env.ts"

const renderMiddleware = render({
  assets,
  onError(error) {
    captureException(error)
    console.error(error)
  },
})
type AppContext = MiddlewareContext<[ReturnType<typeof appConfig>, typeof renderMiddleware]>

declare module "remix/router" {
  interface RouterTypes {
    context: AppContext
  }
}

export function createApp(config: AppConfig) {
  let router = createRouter<AppContext>({
    middleware: [
      appConfig(config),
      contentSecurityPolicy(config),
      coep(),
      coop(),
      corp(),
      permissionsPolicy,
      responseHeaders(browserHeaders),
      asyncContext(),
      staticFiles("./public", { index: false, lastModified: true }),
      renderMiddleware,
    ],
    defaultHandler(context) {
      return context.render(<NotFoundPage />, { status: 404 })
    },
  })

  router.map(routes, controller)
  return router
}

export const router = createApp(env)
