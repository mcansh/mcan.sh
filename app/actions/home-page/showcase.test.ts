import assert from "node:assert/strict"
import { test } from "node:test"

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

test("the homepage defaults to Showcase and the switcher shows that design", async () => {
  let html = await htmlFor("https://mcan.sh/")
  assert.match(html, /Showcase \(3\/4\)/)
  assert.match(html, /\/preview\?design=3&amp;font=1/)
  assert.match(html, /aria-current="true"/)
  assert.doesNotMatch(html, /Minimal \(1\/4\)/)

  let minimal = await htmlFor("https://mcan.sh/?design=1")
  assert.match(minimal, /Minimal \(1\/4\)/)
  assert.doesNotMatch(minimal, /Featured Projects/)

  let blank = await htmlFor("https://mcan.sh/?design=")
  assert.match(blank, /Minimal \(1\/4\)/)

  let explicit = await htmlFor("https://mcan.sh/?design=3")
  assert.match(explicit, /Showcase \(3\/4\)/)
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
