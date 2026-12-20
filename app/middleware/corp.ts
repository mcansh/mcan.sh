import { responseHeaders } from "./response-headers.ts"

const header = "Cross-Origin-Resource-Policy"

export interface CorpOptions {
  policy?: "same-origin" | "same-site" | "cross-origin"
}

export const corpHeaders = { [header]: "cross-origin" } as const

export function corp({ policy = corpHeaders[header] }: CorpOptions = {}) {
  return responseHeaders({ [header]: policy })
}
