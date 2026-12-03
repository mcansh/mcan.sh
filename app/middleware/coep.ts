import { responseHeaders } from "./response-headers.ts"

const header = "Cross-Origin-Embedder-Policy"

export interface CoepOptions {
  policy?: "unsafe-none" | "require-corp" | "credentialless"
}

export const coepHeaders = { [header]: "require-corp" } as const

export function coep({ policy = coepHeaders[header] }: CoepOptions = {}) {
  return responseHeaders({ [header]: policy })
}
