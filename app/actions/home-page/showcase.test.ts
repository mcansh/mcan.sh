import assert from "node:assert/strict"
import { test } from "node:test"

import { stubEnv } from "../../../test/env.ts"

process.env.CLOUDINARY_CLOUD_NAME = "website-test"
delete process.env.SENTRY_REPORT_URL
delete process.env.SENTRY_DSN
delete process.env.VITE_SENTRY_DSN

const { router } = await import("../../router.tsx")

async function htmlFor(url: string): Promise<string> {
  let response = await router.fetch(url)
  assert.equal(response.status, 200)
  return response.text()
}

test("old design and font links open the same homepage", async () => {
  let html = await htmlFor("https://mcan.sh/?design=1&font=2")
  assert.match(html, /Featured Projects/)
  assert.doesNotMatch(html, /fonts\.(googleapis|gstatic)\.com/)
  assert.doesNotMatch(html, /design-font-picker|\/preview/)
})

test("Showcase lists the four featured repositories without counts when GitHub is unavailable", async () => {
  let html = await htmlFor("https://mcan.sh/")
  for (let text of [
    "Featured Projects",
    "Remix",
    "React Router",
    "remix-fastify",
    "vite-plugin-svg-sprite",
    "Remix Core Team",
    "Author &amp; maintainer",
    "Built the flat-routes convention, @remix-run/testing, nightly releases and deployment adapters.",
    "Core team contributor across React Router and Remix.",
    "Fastify server adapter and Vite dev plugin for serving Remix and React Router apps.",
    "Vite plugin that combines imported SVGs into one cacheable sprite sheet.",
    'href="https://github.com/remix-run/remix"',
    'href="https://github.com/remix-run/react-router"',
    'href="https://github.com/mcansh/remix-fastify"',
    'href="https://github.com/mcansh/vite-plugin-svg-sprite"',
    'href="https://x.com/loganmcansh"',
    'href="https://linkedin.com/in/loganmcansh"',
    'href="/resume"',
  ]) {
    assert.ok(html.includes(text), text)
  }
  assert.doesNotMatch(html, /\d stars?\b/)
  assert.doesNotMatch(html, /cachable|Remix \(React Router\) Fastify/)
})

test("the resume lists Remix and React Router with the existing projects", async () => {
  let html = await htmlFor("https://mcan.sh/resume")
  assert.match(html, /Selected Projects/)
  assert.match(html, /href="https:\/\/github\.com\/remix-run\/remix"/)
  assert.match(html, /href="https:\/\/github\.com\/remix-run\/react-router"/)
  assert.match(html, /href="https:\/\/github\.com\/mcansh\/remix-fastify"/)
  assert.match(html, /href="https:\/\/github\.com\/mcansh\/vite-plugin-svg-sprite"/)
  assert.match(html, /flat-routes convention/)
  assert.match(html, /Core team contributor across React Router and Remix/)
})

test(
  "the homepage streams fresh counts after a cancelled cold visit and reuses cached counts",
  { timeout: 5000 },
  async (t) => {
    stubEnv(t, "NODE_ENV", "development")
    let abandoned = Promise.withResolvers<void>()
    let github = Promise.withResolvers<void>()
    let urls: string[] = []
    let started = Promise.withResolvers<void>()
    let abandonedStarted = Promise.withResolvers<void>()
    t.after(() => abandoned.resolve())
    t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
      urls.push(input instanceof Request ? input.url : input instanceof URL ? input.href : input)
      if (urls.length <= 4) {
        if (urls.length === 4) abandonedStarted.resolve()
        await abandoned.promise
        return new Response(null, { status: 503 })
      }
      if (urls.length === 8) started.resolve()
      await github.promise
      return Response.json({ description: null, stargazers_count: 123456 })
    })
    let stored = new Map<string, Response>()
    let memoryCache = {
      async match(request: Request) {
        return stored.get(request.url)?.clone()
      },
      async put(request: Request, response: Response) {
        stored.set(request.url, response.clone())
      },
    }
    let previousCaches = globalThis.caches
    // SAFETY: the test installs the Worker default cache. The DOM CacheStorage type has no default.
    globalThis.caches = { default: memoryCache } as CacheStorage & { default: typeof memoryCache }
    t.after(() => {
      globalThis.caches = previousCaches
    })
    let { createWorker } = await import("../../entry.server.tsx")
    let { parseEnv } = await import("../../utils/env.ts")
    let worker = createWorker(
      parseEnv({ CLOUDINARY_CLOUD_NAME: "website-test" }, "development"),
      router,
    )
    let cancelled = await worker.fetch(new Request("https://mcan.sh/"))
    assert.ok(cancelled.body)
    await abandonedStarted.promise
    await cancelled.body.cancel()

    let response = await worker.fetch(new Request("https://mcan.sh/"))
    assert.equal(response.status, 200)
    assert.ok(response.body)
    let reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let html = ""
    while (!html.includes("Featured Projects")) {
      let chunk = await reader.read()
      assert.equal(chunk.done, false)
      html += chunk.value
    }
    assert.doesNotMatch(html, /\d stars?\b/)
    await started.promise
    assert.deepEqual(urls.slice(4).toSorted(), [
      "https://api.github.com/repos/mcansh/remix-fastify",
      "https://api.github.com/repos/mcansh/vite-plugin-svg-sprite",
      "https://api.github.com/repos/remix-run/react-router",
      "https://api.github.com/repos/remix-run/remix",
    ])
    github.resolve()
    while (true) {
      let chunk = await reader.read()
      if (chunk.done) break
      html += chunk.value
    }
    assert.equal(html.match(/123,456 stars/g)?.length, 4)
    let warm = await worker.fetch(new Request("https://mcan.sh/"))
    assert.equal((await warm.text()).match(/123,456 stars/g)?.length, 4)
    assert.equal(urls.length, 8)
  },
)

test("star frames only serve featured repositories and reject direct navigation", async () => {
  let unknown = await router.fetch(
    new Request("https://mcan.sh/stars/unknown", {
      headers: { "X-Remix-Frame": "true" },
    }),
  )
  assert.equal(unknown.status, 404)
  let direct = await router.fetch("https://mcan.sh/stars/remix")
  assert.equal(direct.status, 404)
})
