import { get, route } from "remix/routes"

export const routes = route({
  home: get("/"),
  resume: get("/resume"),
  wellKnownAvatar: get("/.well-known(/*path)/avatar"),
  sitemap: get("/sitemap.xml"),
  manifest: get("/manifest.:ext"),
})
