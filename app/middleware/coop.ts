import { responseHeaders } from "./response-headers.ts"

const header = "Cross-Origin-Opener-Policy"

export interface CoopOptions {
  policy?: "unsafe-none" | "same-origin" | "same-origin-allow-popups" | "noopener-allow-popups"
}

export const coopHeaders = { [header]: "same-origin" } as const

export function coop({ policy = coopHeaders[header] }: CoopOptions = {}) {
  return responseHeaders({ [header]: policy })
}
