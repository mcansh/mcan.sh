import assert from "node:assert/strict"
import { test } from "node:test"

import { routes } from "./routes.ts"

process.env.CLOUDINARY_CLOUD_NAME = "website-test"
delete process.env.SENTRY_REPORT_URL
delete process.env.SENTRY_DSN
delete process.env.VITE_SENTRY_DSN

const { createApp, router } = await import("./router.tsx")
const { DEFAULT_PUBLIC_ORIGIN, parseEnv } = await import("./utils/env.ts")
const { HOME_PAGE_DESCRIPTION } = await import("./utils/public-origin.ts")

test("concurrent applications keep their image and CSP configuration isolated", async () => {
  let first = createApp(
    parseEnv(
      {
        CLOUDINARY_CLOUD_NAME: "first-website",
        SENTRY_DSN: "https://public@first-ingest.example.com/123",
      },
      "production",
    ),
  )
  let second = createApp(
    parseEnv(
      {
        CLOUDINARY_CLOUD_NAME: "second-website",
        SENTRY_DSN: "https://public@second-ingest.example.com/456",
      },
      "production",
    ),
  )

  let [firstResponse, secondResponse] = await Promise.all([
    first.fetch("https://mcan.sh/"),
    second.fetch("https://mcan.sh/"),
  ])
  assert.equal(firstResponse.status, 200)
  assert.equal(secondResponse.status, 200)
  let [firstHtml, secondHtml] = await Promise.all([firstResponse.text(), secondResponse.text()])
  assert.match(firstHtml, /res\.cloudinary\.com\/first-website\/image\/upload\//)
  assert.doesNotMatch(firstHtml, /second-website/)
  assert.match(secondHtml, /res\.cloudinary\.com\/second-website\/image\/upload\//)
  assert.doesNotMatch(secondHtml, /first-website/)

  let firstCsp = firstResponse.headers.get("Content-Security-Policy")
  let secondCsp = secondResponse.headers.get("Content-Security-Policy")
  assert.ok(firstCsp)
  assert.ok(secondCsp)
  assert.match(firstCsp, /connect-src [^;]*https:\/\/first-ingest\.example\.com/)
  assert.doesNotMatch(firstCsp, /second-ingest\.example\.com|second-website/)
  assert.match(secondCsp, /connect-src [^;]*https:\/\/second-ingest\.example\.com/)
  assert.doesNotMatch(secondCsp, /first-ingest\.example\.com|first-website/)
})

function jsonLdGraph(head: string, type: string) {
  let graphs = [
    ...head.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi),
  ].map((match) => JSON.parse(match[1]))
  let graph = graphs.find((entry) => entry["@type"] === type)
  assert.ok(graph, `missing ${type} JSON-LD`)
  return graph
}

test("the homepage renders the portrait and search metadata", async () => {
  let response = await router.fetch("https://mcan.sh/")
  assert.equal(response.headers.get("X-Robots-Tag"), null)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("Cross-Origin-Embedder-Policy"), "require-corp")
  let html = await response.text()
  let headMatch = html.match(/<head>([\s\S]*?)<\/head>/)
  assert.ok(headMatch)
  let head = headMatch[1]
  assert.ok(head.includes(`<meta name="description" content="${HOME_PAGE_DESCRIPTION}"`))
  assert.match(
    head,
    /<meta name="theme-color" content="#ffffff" media="\(prefers-color-scheme: light\)"/,
  )
  assert.match(
    head,
    /<meta name="theme-color" content="#000000" media="\(prefers-color-scheme: dark\)"/,
  )
  assert.ok(head.includes('<link rel="canonical" href="https://mcan.sh/"'))
  assert.match(head, /<meta property="og:title" content="Logan McAnsh"/)
  assert.ok(head.includes(`<meta property="og:description" content="${HOME_PAGE_DESCRIPTION}"`))
  assert.ok(head.includes('<meta property="og:url" content="https://mcan.sh/"'))
  assert.match(
    head,
    /<meta property="og:image" content="https:\/\/res\.cloudinary\.com\/website-test\/[^"]*w_1200[^"]*h_630[^"]*"/,
  )
  assert.match(head, /<meta property="og:type" content="website"/)
  assert.match(head, /<meta name="twitter:card" content="summary_large_image"/)
  assert.match(head, /<meta property="og:site_name" content="Logan McAnsh"/)
  assert.match(head, /<meta name="twitter:title" content="Logan McAnsh"/)
  assert.ok(head.includes(`<meta name="twitter:description" content="${HOME_PAGE_DESCRIPTION}"`))
  assert.match(head, /<meta name="twitter:image" content="https:\/\/res\.cloudinary\.com\//)
  let data = jsonLdGraph(head, "Person")
  let website = jsonLdGraph(head, "WebSite")
  assert.equal(data.name, "Logan McAnsh")
  assert.equal(data.url, "https://www.mcan.sh/")
  assert.equal(data.jobTitle, "Senior Software Engineer")
  assert.deepEqual(data.sameAs, [
    "https://github.com/mcansh",
    "https://linkedin.com/in/loganmcansh",
    "https://x.com/loganmcansh",
  ])
  assert.equal(website.name, "Logan McAnsh")
  assert.equal(website.description, HOME_PAGE_DESCRIPTION)
  assert.equal(website.url, "https://mcan.sh/")
  let policy = response.headers.get("Content-Security-Policy")
  assert.ok(policy)
  let nonceMatch = policy.match(/'nonce-([^']+)'/)
  assert.ok(nonceMatch)
  let nonce = nonceMatch[1]
  for (let script of head.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>/g)) {
    assert.ok(script[0].includes(`nonce="${nonce}"`))
  }
  let imageMatch = html.match(/<img[^>]+alt="Logan McAnsh"[^>]*>/)
  assert.ok(imageMatch)
  let image = imageMatch[0]
  assert.match(image, /crossorigin="anonymous"/)
  assert.match(image, /width="480"/)
  assert.match(image, /height="480"/)
  let srcSet = image.match(/srcset="([^"]+)"/)
  assert.ok(srcSet)
  let candidates = srcSet[1].split(/, (?=https:)/)
  assert.equal(candidates.length, 3)
  for (let [index, size] of [240, 480, 720].entries()) {
    let candidate = candidates[index]
    assert.ok(candidate.includes(`h_${size}`))
    assert.ok(candidate.includes(`w_${size}`))
    assert.ok(candidate.endsWith(` ${index + 1}x`))
  }
  assert.equal(candidates[1], `${data.image} 2x`)
  assert.ok(data.image.includes("res.cloudinary.com/website-test/"))
  assert.doesNotMatch(html, /loganmcanish/)
  assert.match(html, /href="https:\/\/linkedin\.com\/in\/loganmcansh"/)
})

test("read-only pages accept GET and HEAD and reject write methods", async () => {
  for (let path of ["/", "/resume"]) {
    for (let method of ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]) {
      let response = await router.fetch(new Request(`https://mcan.sh${path}`, { method }))
      let read = method === "GET" || method === "HEAD"
      assert.equal(response.status, read ? 200 : 405, `${method} ${path}`)
      if (!read) {
        let allow = response.headers.get("Allow")
        assert.ok(allow)
        assert.match(allow, /GET/)
      }
      if (method === "HEAD") assert.equal(response.body, null)
      await response.body?.cancel()
    }
  }
})

test("non-production CSP enforcement and startup work without Sentry configuration", async () => {
  assert.doesNotThrow(() => parseEnv({ CLOUDINARY_CLOUD_NAME: "website-test" }))
  assert.equal(
    parseEnv({ CLOUDINARY_CLOUD_NAME: "website-test", SENTRY_REPORT_URL: "" }).SENTRY_REPORT_URL,
    undefined,
  )
  assert.throws(() =>
    parseEnv({ CLOUDINARY_CLOUD_NAME: "website-test", SENTRY_REPORT_URL: "not a URL" }),
  )
  let response = await router.fetch("https://mcan.sh/")
  assert.equal(response.status, 200)
  let csp = response.headers.get("Content-Security-Policy")
  assert.ok(csp)
  assert.match(csp, /default-src 'none'/)
  assert.doesNotMatch(csp, /report-uri|undefined/)
  await response.body?.cancel()
})

test("production requires a valid CSP reporting URL", () => {
  for (let reportUrl of [undefined, "", "not a URL"]) {
    assert.throws(() =>
      parseEnv(
        { CLOUDINARY_CLOUD_NAME: "website-test", SENTRY_REPORT_URL: reportUrl },
        "production",
      ),
    )
  }
  let reportUrl = "https://reports.example.com/csp"
  assert.equal(
    parseEnv({ CLOUDINARY_CLOUD_NAME: "website-test", SENTRY_REPORT_URL: reportUrl }, "production")
      .SENTRY_REPORT_URL,
    reportUrl,
  )
  for (let nodeEnv of ["development", "test"]) {
    assert.doesNotThrow(() => parseEnv({ CLOUDINARY_CLOUD_NAME: "website-test" }, nodeEnv))
  }
})

test("manifest aliases serve existing icons and support conditional requests", async () => {
  let first = await router.fetch("https://mcan.sh/manifest.webmanifest")
  assert.equal(first.status, 200)
  let contentType = first.headers.get("Content-Type")
  assert.ok(contentType)
  assert.match(contentType, /^application\/manifest\+json/)
  assert.equal(first.headers.get("Cache-Control"), "public, max-age=60, must-revalidate")
  let etag = first.headers.get("ETag")
  assert.ok(etag)
  let content = await first.text()
  let manifest = JSON.parse(content)
  assert.equal(manifest.name, "Logan McAnsh")
  assert.equal(manifest.description, HOME_PAGE_DESCRIPTION)
  assert.equal(manifest.start_url, "/?homescreen=1")
  assert.equal(manifest.display, "standalone")
  assert.equal(manifest.theme_color, "#ffffff")
  assert.equal(manifest.background_color, "#ffffff")
  for (let icon of manifest.icons) {
    let response = await router.fetch(
      new Request(new URL(icon.src, "https://mcan.sh"), { method: "HEAD" }),
    )
    assert.equal(response.status, 200, icon.src)
    let imageType = response.headers.get("Content-Type")
    assert.ok(imageType)
    assert.match(imageType, /image\/png/)
  }
  let alias = await router.fetch("https://mcan.sh/manifest.json")
  assert.equal(await alias.text(), content)
  assert.equal(alias.headers.get("ETag"), etag)
  for (let condition of [etag, etag.slice(2), `"old", ${etag}`, "*"]) {
    let cached = await router.fetch(
      new Request("https://mcan.sh/manifest.webmanifest", {
        headers: { "If-None-Match": condition },
      }),
    )
    assert.equal(cached.status, 304)
    assert.equal(cached.body, null)
    assert.equal(cached.headers.get("ETag"), etag)
    assert.equal(cached.headers.get("Cache-Control"), first.headers.get("Cache-Control"))
    assert.ok(cached.headers.has("Content-Security-Policy"))
  }
  let stale = await router.fetch(
    new Request("https://mcan.sh/manifest.json", { headers: { "If-None-Match": '"stale"' } }),
  )
  assert.equal(stale.status, 200)
  await stale.body?.cancel()
  let homepage = await router.fetch("https://mcan.sh/")
  assert.match(await homepage.text(), /<link rel="manifest" href="\/manifest.webmanifest"/)
})

test("sitemap lists the homepage and resume on the request origin", async () => {
  let response = await router.fetch("https://preview.example.com/sitemap.xml")
  assert.equal(response.status, 200)
  let contentType = response.headers.get("Content-Type")
  assert.ok(contentType)
  assert.match(contentType, /application\/xml/)
  assert.equal(response.headers.get("Cache-Control"), "public, max-age=3600")
  let xml = await response.text()
  assert.ok(xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'))
  assert.ok(xml.includes("<loc>https://preview.example.com/</loc>"))
  assert.ok(xml.includes("<loc>https://preview.example.com/resume</loc>"))
  assert.equal([...xml.matchAll(/<url>/g)].length, 2)
})

test("canonical host, robots.txt, and sitemap agree, and listed pages return 200", async () => {
  let robots = await router.fetch(`${DEFAULT_PUBLIC_ORIGIN}/robots.txt`)
  assert.equal(robots.status, 200)
  let robotsText = await robots.text()
  assert.ok(robotsText.includes(`Sitemap: ${DEFAULT_PUBLIC_ORIGIN}/sitemap.xml`))

  let sitemap = await router.fetch(`${DEFAULT_PUBLIC_ORIGIN}/sitemap.xml`)
  assert.equal(sitemap.status, 200)
  let xml = await sitemap.text()
  let locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
  assert.deepEqual(locs, [`${DEFAULT_PUBLIC_ORIGIN}/`, `${DEFAULT_PUBLIC_ORIGIN}/resume`])

  for (let loc of locs) {
    let page = await router.fetch(loc)
    assert.equal(page.status, 200, loc)
    let html = await page.text()
    assert.ok(html.includes(`<link rel="canonical" href="${loc}"`))
    assert.ok(html.includes(`<meta property="og:url" content="${loc}"`))
    assert.match(html, /<meta name="twitter:card" content="summary_large_image"/)
  }
})

test("resume keeps visible contact details and adds ProfilePage schema plus social tags", async () => {
  let response = await router.fetch(`${DEFAULT_PUBLIC_ORIGIN}/resume`)
  assert.equal(response.status, 200)
  let html = await response.text()
  let headMatch = html.match(/<head>([\s\S]*?)<\/head>/)
  assert.ok(headMatch)
  let head = headMatch[1]
  assert.ok(html.includes("Shelby Township, MI"))
  assert.ok(html.includes("logan+resume@mcan.sh"))
  assert.ok(html.includes('href="https://www.mcan.sh/"'))
  assert.ok(head.includes(`<link rel="canonical" href="${DEFAULT_PUBLIC_ORIGIN}/resume"`))
  assert.match(head, /<meta property="og:title" content="Resume \| Logan McAnsh"/)
  assert.match(head, /<meta property="og:type" content="profile"/)
  assert.equal([...head.matchAll(/<meta property="og:type"/g)].length, 1)
  let profile = jsonLdGraph(head, "ProfilePage")
  assert.equal(profile.url, `${DEFAULT_PUBLIC_ORIGIN}/resume`)
  assert.equal(profile.mainEntity["@type"], "Person")
  assert.equal(profile.mainEntity.name, "Logan McAnsh")
  assert.equal(profile.mainEntity.url, "https://www.mcan.sh/")
})

test("restored resource routes support HEAD, reject writes, and return 404 for unknown well-known paths", async () => {
  for (let path of ["/manifest.json", "/manifest.webmanifest", "/sitemap.xml"]) {
    let response = await router.fetch(new Request(`https://mcan.sh${path}`, { method: "HEAD" }))
    assert.equal(response.status, 200)
    assert.equal(response.body, null)
  }
  for (let path of [
    "/manifest.json",
    "/manifest.webmanifest",
    "/sitemap.xml",
    "/.well-known/avatar",
  ]) {
    let response = await router.fetch(new Request(`https://mcan.sh${path}`, { method: "POST" }))
    assert.equal(response.status, 405)
    await response.body?.cancel()
  }
  for (let path of ["/.well-known/", "/.well-known/security.txt", "/.well-known/avatar/extra"]) {
    let response = await router.fetch(`https://mcan.sh${path}`)
    assert.equal(response.status, 404)
    await response.body?.cancel()
  }
})

test("well-known avatar forwards transformations, cancellation, and the image response", async () => {
  let { createWellKnownResponse } = await import("./actions/well-known.ts")
  let { createRouter } = await import("remix/router")
  for (let path of ["avatar", "w_48/h_48/c_fill/avatar"]) {
    let request = new Request(`https://mcan.sh/.well-known/${path}`)
    let upstream = new Response(new Uint8Array([1, 2, 3]), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=60",
        ETag: '"image"',
      },
    })
    let avatarRouter = createRouter()
    avatarRouter.get(routes.wellKnownAvatar, (context) =>
      createWellKnownResponse(
        context.params.path,
        context.request,
        "website-test",
        async (input, init) => {
          assert.ok(input instanceof URL)
          assert.equal(input.origin, "https://res.cloudinary.com")
          assert.ok(input.pathname.startsWith("/website-test/image/upload/"))
          assert.ok(input.pathname.endsWith("/website/2498016352165139482"))
          assert.ok(input.pathname.includes("q_auto"))
          assert.ok(input.pathname.includes("f_auto"))
          if (path !== "avatar") assert.ok(input.pathname.includes(",w_48,h_48,c_fill/"))
          assert.equal(init?.signal, request.signal)
          assert.equal(init?.method, "GET")
          return upstream
        },
      ),
    )
    let response = await avatarRouter.fetch(request)
    assert.equal(response, upstream)
    assert.equal(response.headers.get("Content-Type"), "image/png")
    assert.equal(response.headers.get("Cache-Control"), "public, max-age=60")
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([1, 2, 3]))
  }
})

test("the homepage and resume preconnect to Google Fonts and load only Inter", async () => {
  for (let path of ["/", "/resume"]) {
    let response = await router.fetch(`https://mcan.sh${path}`)
    let html = await response.text()
    assert.match(html, /<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com" \/>/)
    assert.match(
      html,
      /<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin="anonymous" \/>/,
    )
    assert.deepEqual(googleFontStylesheets(html), [
      "https://fonts.googleapis.com/css2?family=Inter:wght@400..700&amp;display=swap",
    ])
    assert.doesNotMatch(html, /design-font-picker|data-picker-fonts/)
  }
})

function googleFontStylesheets(html: string): string[] {
  return [
    ...html.matchAll(/<link rel="stylesheet" href="(https:\/\/fonts\.googleapis\.com\/[^"]+)"/g),
  ].map((match) => match[1])
}
