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

test("every homepage design renders numeric image dimensions and search metadata", async () => {
  for (let design = 1; design <= 4; design++) {
    let response = await router.fetch(`https://mcan.sh/?design=${design}`)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get("Cross-Origin-Embedder-Policy"), "require-corp")
    let html = await response.text()
    assert.match(html, /<button[^>]+popovertarget="design-font-picker"/)
    assert.match(html, /<nav[^>]+id="design-font-picker"[^>]+popover="auto"/)
    assert.doesNotMatch(html, /<details|<summary/)
    let headMatch = html.match(/<head>([\s\S]*?)<\/head>/)
    assert.ok(headMatch)
    let head = headMatch[1]
    assert.ok(head.includes(`<meta name="description" content="${HOME_PAGE_DESCRIPTION}"`))
    assert.match(
      head,
      /<meta name="theme-color" content="#ffffff" media="\(prefers-color-scheme: light\)"/,
    )
    let darkThemeColor = design === 4 ? "#0a0a0a" : "#000000"
    assert.ok(
      head.includes(
        `<meta name="theme-color" content="${darkThemeColor}" media="(prefers-color-scheme: dark)"`,
      ),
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
    assert.match(image, design === 2 ? /width="224"/ : /width="480"/)
    assert.match(image, design === 2 ? /height="624"/ : /height="480"/)
    if (design === 2) {
      let srcSetMatch = image.match(/srcset="([^"]+)"/)
      assert.ok(srcSetMatch)
      let srcSet = srcSetMatch[1]
      let candidates = srcSet.split(/, (?=https:)/)
      assert.equal(candidates.length, 2)
      assert.match(candidates[0], /c_fill/)
      assert.match(candidates[0], /h_624/)
      assert.match(candidates[0], /w_224/)
      assert.match(candidates[0], / 1x$/)
      assert.match(candidates[1], /h_1248/)
      assert.match(candidates[1], /w_448/)
      assert.match(candidates[1], / 2x$/)
      assert.ok(data.image.includes("h_624"))
    }
    assert.ok(data.image.includes("res.cloudinary.com/website-test/"))
    assert.doesNotMatch(html, /loganmcanish/)
    if (design === 2 || design === 3)
      assert.match(html, /href="https:\/\/linkedin\.com\/in\/loganmcansh"/)
  }
})

test("preview rejects direct navigation and stays out of search indexes", async () => {
  for (let method of ["GET", "HEAD"]) {
    for (let frame of [undefined, "false"]) {
      let response = await router.fetch(
        new Request("https://mcan.sh/preview?design=2", {
          method,
          headers: frame ? { "X-Remix-Frame": frame } : {},
        }),
      )
      assert.equal(response.status, 404)
      assert.equal(response.headers.get("X-Robots-Tag"), "noindex")
      assert.equal(response.headers.get("Cache-Control"), "no-store")
      assert.equal(response.headers.get("Vary"), "X-Remix-Frame")
      if (method === "HEAD") assert.equal(response.body, null)
      else {
        let html = await response.text()
        assert.ok(html.includes('<link rel="canonical" href="https://mcan.sh/preview"'))
        assert.ok(html.includes('<meta name="robots" content="noindex, follow" />'))
      }
    }
  }
})

test("Remix frame requests can render every preview design without indexing it", async () => {
  for (let design = 1; design <= 4; design++) {
    let response = await router.fetch(
      new Request(`https://mcan.sh/preview?design=${design}&font=2`, {
        headers: { "X-Remix-Frame": "true", "X-Remix-Target": "preview" },
      }),
    )
    assert.equal(response.status, 200)
    assert.equal(response.headers.get("X-Robots-Tag"), "noindex")
    assert.equal(response.headers.get("Cache-Control"), "no-store")
    assert.equal(response.headers.get("Vary"), "X-Remix-Frame")
    let html = await response.text()
    assert.ok(html.includes("Logan McAnsh"))
    assert.ok(html.includes('id="design-font-picker"'))
    assert.ok(!html.includes("<html"))
  }
  let home = await router.fetch("https://mcan.sh/")
  assert.equal(home.headers.get("X-Robots-Tag"), null)
  await home.body?.cancel()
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
    assert.equal(cached.headers.get("Content-Security-Policy"), null)
    assert.equal(cached.headers.get("X-Content-Type-Options"), "nosniff")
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

test("design links navigate the document so layout styles update with the preview", async () => {
  let response = await router.fetch(
    new URL(routes.home.href(undefined, { searchParams: { design: 4 } }), "https://mcan.sh").href,
  )
  let html = await response.text()
  let links = [...html.matchAll(/<a\b[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => tag.includes('data-rmx-target="preview"'))
  assert.ok(links.length > 0)
  for (let link of links) assert.match(link, /\bdata-rmx-document(?:\s|=|>)/)
})

test("documents load only the active Google font and preconnect, with picker previews deferred", async () => {
  let home = await router.fetch(new URL(routes.home.href(), "https://mcan.sh").href)
  let homeHtml = await home.text()
  assert.match(homeHtml, /<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com" \/>/)
  assert.match(
    homeHtml,
    /<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin="anonymous" \/>/,
  )
  let homeSheets = googleFontStylesheets(homeHtml)
  assert.equal(homeSheets.length, 1)
  assert.match(homeSheets[0], /family=Inter:wght@400\.\.700&amp;display=swap/)
  assert.doesNotMatch(homeSheets[0], /text=/)
  assert.doesNotMatch(homeSheets[0], /Geist|Instrument|DM\+Sans|Space\+Grotesk/)
  assert.match(homeHtml, /data-picker-fonts="https:\/\/fonts\.googleapis\.com\/css2\?[^"]+text=/)
  assert.match(homeHtml, /data-picker-fonts="[^"]*family=Geist:wght@400/)
  assert.match(homeHtml, /data-picker-fonts="[^"]*family=Instrument\+Sans:wght@400/)
  assert.match(homeHtml, /data-picker-fonts="[^"]*family=DM\+Sans:wght@400/)
  assert.match(homeHtml, /data-picker-fonts="[^"]*family=Space\+Grotesk:wght@400/)
  assert.doesNotMatch(homeHtml, /data-picker-fonts="[^"]*family=Inter/)
  assert.doesNotMatch(homeHtml, /berkeley-mono/)

  let geist = await router.fetch(
    new URL(routes.home.href(undefined, { searchParams: { font: 2 } }), "https://mcan.sh").href,
  )
  let geistHtml = await geist.text()
  let geistSheets = googleFontStylesheets(geistHtml)
  assert.equal(geistSheets.length, 1)
  assert.match(geistSheets[0], /family=Geist:wght@400\.\.700&amp;display=swap/)
  assert.match(geistHtml, /data-picker-fonts="[^"]*family=Inter:wght@400/)
  assert.doesNotMatch(geistHtml, /data-picker-fonts="[^"]*family=Geist/)

  let resume = await router.fetch(new URL(routes.resume.href(), "https://mcan.sh").href)
  let resumeHtml = await resume.text()
  let resumeSheets = googleFontStylesheets(resumeHtml)
  assert.equal(resumeSheets.length, 1)
  assert.match(resumeSheets[0], /family=Inter:wght@400\.\.700&amp;display=swap/)
  assert.doesNotMatch(resumeHtml, /data-picker-fonts/)
  assert.doesNotMatch(resumeHtml, /design-font-picker/)
  assert.doesNotMatch(resumeHtml, /berkeley-mono/)

  let preview = await router.fetch(
    new Request(new URL(routes.preview.href(), "https://mcan.sh"), {
      headers: { "X-Remix-Frame": "true" },
    }),
  )
  let previewHtml = await preview.text()
  assert.equal(googleFontStylesheets(previewHtml).length, 0)
  assert.match(previewHtml, /data-picker-fonts="https:\/\/fonts\.googleapis\.com\/css2\?/)
})

function googleFontStylesheets(html: string): string[] {
  return [
    ...html.matchAll(/<link rel="stylesheet" href="(https:\/\/fonts\.googleapis\.com\/[^"]+)"/g),
  ].map((match) => match[1])
}
