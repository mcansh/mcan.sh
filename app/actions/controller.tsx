import { createController } from "remix/router"

import { routes } from "../routes.ts"
import { NotFoundPage } from "../ui/not-found-page.tsx"
import { loadFeaturedProjects, pageRepoClient } from "./home-page/featured-repos.ts"
import { getIndex, getIndexOrDefault } from "./home-page/selection.ts"
import {
  DEFAULT_DESIGN_INDEX,
  DESIGN_OPTIONS,
  getHomePage,
  getMe,
  HomeShell,
} from "./home-page/shared.tsx"
import { createManifestResponse } from "./manifest.ts"
import { FONT_OPTIONS } from "./public/fonts.ts"
import { ResumePage } from "./resume-page.tsx"
import { createSitemapResponse } from "./sitemap.ts"
import { createWellKnownResponse } from "./well-known.ts"

function getDesignIndex(url: URL): number {
  return getIndexOrDefault(url.searchParams.get("design"), DESIGN_OPTIONS, DEFAULT_DESIGN_INDEX)
}

function getFontIndex(url: URL): number {
  return getIndex(url.searchParams.get("font"), FONT_OPTIONS)
}

export default createController(routes, {
  actions: {
    async home(context) {
      let designIndex = getDesignIndex(context.url)
      let fontIndex = getFontIndex(context.url)
      let design = await getHomePage(designIndex)

      return context.render(
        <HomeShell
          me={getMe(designIndex, context.config.CLOUDINARY_CLOUD_NAME)}
          designIndex={designIndex}
          fontIndex={fontIndex}
          bodyMix={design.homePageOptions}
        />,
      )
    },

    async preview(context) {
      let headers = {
        "Cache-Control": "no-store",
        Vary: "X-Remix-Frame",
        "X-Robots-Tag": "noindex",
      }
      if (context.headers.get("X-Remix-Frame") !== "true") {
        return context.render(<NotFoundPage />, { status: 404, headers })
      }

      let designIndex = getDesignIndex(context.url)
      let fontIndex = getFontIndex(context.url)
      let design = await getHomePage(designIndex)
      let featuredProjects =
        designIndex === DEFAULT_DESIGN_INDEX
          ? await loadFeaturedProjects(pageRepoClient(context.request.signal))
          : undefined

      return context.render(
        <design.HomePage
          me={getMe(designIndex, context.config.CLOUDINARY_CLOUD_NAME)}
          designIndex={designIndex}
          fontIndex={fontIndex}
          featuredProjects={featuredProjects}
        />,
        { headers },
      )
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
