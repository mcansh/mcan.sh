import { createController } from "remix/router"

import { routes } from "../routes.ts"
import { defer } from "../utils/wait-until.ts"
import { HomePage } from "./home-page.tsx"
import {
  FEATURED_REPOS,
  formatStarCount,
  pageRepoClient,
  readCachedStats,
  refreshMissing,
} from "./home-page/featured-repos.ts"
import { createManifestResponse } from "./manifest.ts"
import { ResumePage } from "./resume-page.tsx"
import { createSitemapResponse } from "./sitemap.ts"
import { createWellKnownResponse } from "./well-known.ts"

export default createController(routes, {
  actions: {
    home(context) {
      return context.render(<HomePage />)
    },

    async stars(context) {
      let repo = FEATURED_REPOS.find((item) => item.repo === context.params.repo)
      if (!repo || context.headers.get("X-Remix-Frame") !== "true") {
        return new Response("Not Found", { status: 404 })
      }
      let client = pageRepoClient(null)
      let cached = await readCachedStats(repo, client)
      if (cached === null) defer(refreshMissing(repo, client))
      let stars = cached === null ? repo.fallbackStars : cached.stars
      return context.render(<span>{formatStarCount(stars)}</span>, {
        headers: { "X-Robots-Tag": "noindex", Vary: "X-Remix-Frame" },
      })
    },

    manifest(context) {
      if (!["json", "webmanifest"].includes(context.params.ext)) {
        return new Response("Not Found", { status: 404 })
      }
      return createManifestResponse(context.request)
    },

    wellKnownAvatar(context) {
      return createWellKnownResponse(
        context.params.path,
        context.request,
        context.config.CLOUDINARY_CLOUD_NAME,
      )
    },

    resume(context) {
      return context.render(<ResumePage />)
    },

    sitemap(context) {
      return createSitemapResponse(context.request)
    },
  },
})
