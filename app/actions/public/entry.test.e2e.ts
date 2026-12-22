import * as assert from "remix/assert"
import { createTestServer } from "remix/node-fetch-server/test"
import { test } from "remix/test"
import { build } from "vite"

const bundle = await build({
  configFile: false,
  logLevel: "silent",
  build: {
    write: false,
    rolldownOptions: { input: "app/actions/public/entry.ts" },
  },
})
if (!("output" in bundle)) throw new Error("Expected a single browser bundle")
const entry = bundle.output[0].code

for (let challenge of [true, false]) {
  let name = challenge
    ? "a Cloudflare challenge reloads the destination once"
    : "an ordinary 403 renders in the current document"

  test(name, async (t) => {
    let server = await createTestServer(
      () =>
        new Response(
          '<a href="/resume?view=full">Resume</a><script type="module" src="/entry.js"></script>',
          { headers: { "Content-Type": "text/html" } },
        ),
    )
    let page = await t.serve(server)
    let requests: string[] = []
    await page.route("**/entry.js", (route) =>
      route.fulfill({ contentType: "text/javascript", body: entry }),
    )
    await page.route(/\/resume\?view=full$/, (route) => {
      let request = route.request()
      requests.push(request.resourceType())
      if (request.isNavigationRequest()) {
        return route.fulfill({ contentType: "text/html", body: "Full document" })
      }
      return route.fulfill({
        status: 403,
        contentType: "text/html",
        headers: challenge ? { "cf-mitigated": "challenge" } : {},
        body: challenge ? "<h1>Challenge</h1>" : "<h1>Forbidden</h1>",
      })
    })

    await page.goto("/")
    await page.getByRole("link", { name: "Resume" }).click()
    await page.getByText(challenge ? "Full document" : "Forbidden").waitFor({ timeout: 3000 })
    assert.deepEqual(requests, challenge ? ["fetch", "document"] : ["fetch"])
  })
}
