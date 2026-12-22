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

test("Showcase lists the four featured repositories with fallback stars when GitHub is unavailable", async () => {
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
    "33,493 stars",
    "56,669 stars",
    "221 stars",
    "29 stars",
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

test("the homepage renders fallback stars while GitHub stays in waitUntil", async (t) => {
  stubEnv(t, "NODE_ENV", "development")
  let github = Promise.withResolvers<void>()
  let urls: string[] = []
  let completed = 0
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    urls.push(input instanceof Request ? input.url : input instanceof URL ? input.href : input)
    await github.promise
    completed += 1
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
  let pending: Promise<unknown>[] = []
  let { createWorker } = await import("../../entry.server.tsx")
  let { parseEnv } = await import("../../utils/env.ts")
  let worker = createWorker(
    parseEnv({ CLOUDINARY_CLOUD_NAME: "website-test" }, "development"),
    router,
  )
  let response = await worker.fetch(new Request("https://mcan.sh/"), undefined, {
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise)
    },
    passThroughOnException() {},
  })
  assert.equal(response.status, 200)
  let html = await Promise.race([
    response.text(),
    new Promise<string>((_resolve, reject) => {
      setTimeout(() => reject(new Error("homepage waited on GitHub")), 1_000)
    }),
  ])
  assert.match(html, /Featured Projects/)
  assert.match(html, /33,493 stars/)
  assert.match(html, /56,669 stars/)
  assert.match(html, /221 stars/)
  assert.match(html, /29 stars/)
  assert.doesNotMatch(html, /123,456 stars/)
  assert.deepEqual(urls.toSorted(), [
    "https://api.github.com/repos/mcansh/remix-fastify",
    "https://api.github.com/repos/mcansh/vite-plugin-svg-sprite",
    "https://api.github.com/repos/remix-run/react-router",
    "https://api.github.com/repos/remix-run/remix",
  ])
  assert.equal(completed, 0)
  assert.ok(pending.length >= urls.length)
  github.resolve()
  await Promise.all(pending)
  assert.equal(completed, urls.length)
  let warm = await worker.fetch(new Request("https://mcan.sh/"), undefined, {
    waitUntil() {},
    passThroughOnException() {},
  })
  let warmHtml = await warm.text()
  assert.match(warmHtml, /123,456 stars/)
  assert.equal(urls.length, 4)
  assert.equal(completed, 4)
})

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
