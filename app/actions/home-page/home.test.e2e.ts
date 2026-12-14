import * as assert from "remix/assert"
import { createTestServer } from "remix/node-fetch-server/test"
import { test } from "remix/test"

import { routes } from "../../routes.ts"

process.env.CLOUDINARY_CLOUD_NAME = "website-test"
delete process.env.SENTRY_REPORT_URL
const { router } = await import("../../router.tsx")

test("the homepage shows projects in dark mode and links to the resume", async (t) => {
  let server = await createTestServer((request) => router.fetch(request))
  let page = await t.serve(server)
  await page.emulateMedia({ colorScheme: "dark" })
  await page.route("https://**/*", (route) => route.abort())
  await page.goto(routes.home.href())
  await page.getByRole("heading", { name: "Featured Projects" }).waitFor()
  assert.equal(
    await page.locator("body").evaluate((body) => getComputedStyle(body).backgroundColor),
    "rgb(0, 0, 0)",
  )
  await page.getByRole("link", { name: "Resume", exact: true }).click()
  await page.getByRole("heading", { name: "Selected Projects" }).waitFor()
})
