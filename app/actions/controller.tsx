import { createController } from "remix/router"

import { routes } from "../routes.ts"
import { HomePage } from "./home-page.tsx"
import { loadFeaturedProjects, pageRepoClient } from "./home-page/featured-repos.ts"
import { createManifestResponse } from "./manifest.ts"
import { ResumePage } from "./resume-page.tsx"
import { createSitemapResponse } from "./sitemap.ts"
import { createWellKnownResponse } from "./well-known.ts"

export default createController(routes, {
  actions: {
    async home(context) {
      let projects = await loadFeaturedProjects(pageRepoClient(context.request.signal))
      return context.render(<HomePage projects={projects} />)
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
