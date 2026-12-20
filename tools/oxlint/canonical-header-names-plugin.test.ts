import { describe, it } from "node:test"

import { RuleTester } from "oxlint/plugins-dev"

import canonicalHeaderNamesPlugin from "./canonical-header-names-plugin.ts"

RuleTester.describe = describe
RuleTester.it = it

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } })
const canonicalHeaderNamesRule = canonicalHeaderNamesPlugin.rules["canonical-header-name"]

tester.run("canonical-header-name", canonicalHeaderNamesRule, {
  valid: [
    `new Headers({ "x-request-id"() {} })`,
    `let response = { headers: { "x-request-id"() {} } }`,
  ],
  invalid: [
    {
      code: `new Headers({ "x-request-id": "value" })`,
      output: `new Headers({ "X-Request-Id": "value" })`,
      errors: [{ message: "Use canonical HTTP header name 'X-Request-Id'." }],
    },
  ],
})
