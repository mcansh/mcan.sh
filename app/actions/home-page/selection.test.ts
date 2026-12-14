import assert from "node:assert/strict"
import { test } from "node:test"

import { getIndex, getIndexOrDefault } from "./selection.ts"

test("selection query values become zero-based indices", () => {
  for (let max of [4, 5]) {
    for (let value = 1; value <= max; value++) {
      assert.equal(getIndex(String(value), max), value - 1)
    }
  }
})

test("missing and out-of-range selections default to the first option", () => {
  for (let value of [null, "", "invalid", "0", "-1", "6", "100"]) {
    assert.equal(getIndex(value, 5), 0)
  }
})

test("a missing design selects Showcase and any other value keeps the shared index rules", async () => {
  process.env.CLOUDINARY_CLOUD_NAME ??= "website-test"
  delete process.env.SENTRY_DSN
  delete process.env.SENTRY_REPORT_URL
  delete process.env.VITE_SENTRY_DSN
  let { DEFAULT_DESIGN_INDEX } = await import("./shared.tsx")
  assert.equal(DEFAULT_DESIGN_INDEX, 2)
  assert.equal(getIndexOrDefault(null, 4, DEFAULT_DESIGN_INDEX), 2)
  assert.equal(getIndexOrDefault("3", 4, DEFAULT_DESIGN_INDEX), 2)
  assert.equal(getIndexOrDefault("1", 4, DEFAULT_DESIGN_INDEX), 0)
  assert.equal(getIndexOrDefault("4", 4, DEFAULT_DESIGN_INDEX), 3)
  for (let value of ["", "invalid", "0", "-1", "6", "100"]) {
    assert.equal(getIndexOrDefault(value, 4, DEFAULT_DESIGN_INDEX), 0)
  }
  assert.equal(getIndex(null, 4), 0)
})
