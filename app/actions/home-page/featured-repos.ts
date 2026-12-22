import { Octokit } from "@octokit/core"
import { RequestError } from "@octokit/request-error"
import * as s from "remix/data-schema"

const GITHUB_USER_AGENT = "personal-website (https://www.mcan.sh)"
const CACHE_MAX_AGE_SECONDS = 24 * 60 * 60
const RATE_LIMIT_DEFAULT_SECONDS = 60
const RATE_LIMIT_MAX_SECONDS = 60 * 60
const github = new Octokit({ userAgent: GITHUB_USER_AGENT })

type ProjectRole = "Remix Core Team" | "Author & maintainer"

export type FeaturedRepo = {
  owner: string
  repo: string
  name: string
  role: ProjectRole
  blurb: string
}

export type ResponseCache = {
  match(request: Request): Promise<Response | undefined>
  put(request: Request, response: Response): Promise<void>
}

export type RepoClient = {
  fetch: typeof fetch
  cache: ResponseCache | null
  timeoutMs: number
  signal: AbortSignal | null
}

type RepoStats = {
  description: string | null
  stars: number
}

const githubRepoSchema = s
  .object({
    description: s.nullable(s.string()),
    stargazers_count: s.number().refine((value) => Number.isInteger(value) && value >= 0, "stars"),
  })
  .transform((value) => ({ description: value.description, stars: value.stargazers_count }))

const cachedStatsSchema = s.object({
  description: s.nullable(s.string()),
  stars: s.number().refine((value) => Number.isInteger(value) && value >= 0, "stars"),
})

export const FEATURED_REPOS = [
  {
    owner: "remix-run",
    repo: "remix",
    name: "Remix",
    role: "Remix Core Team",
    blurb:
      "Built the flat-routes convention, @remix-run/testing, nightly releases and deployment adapters.",
  },
  {
    owner: "remix-run",
    repo: "react-router",
    name: "React Router",
    role: "Remix Core Team",
    blurb: "Core team contributor across React Router and Remix.",
  },
  {
    owner: "mcansh",
    repo: "remix-fastify",
    name: "remix-fastify",
    role: "Author & maintainer",
    blurb: "Fastify server adapter and Vite dev plugin for serving Remix and React Router apps.",
  },
  {
    owner: "mcansh",
    repo: "vite-plugin-svg-sprite",
    name: "vite-plugin-svg-sprite",
    role: "Author & maintainer",
    blurb: "Vite plugin that combines imported SVGs into one cacheable sprite sheet.",
  },
] as const satisfies readonly FeaturedRepo[]

export function pageRepoClient(signal: AbortSignal | null): RepoClient {
  if (process.env.NODE_ENV === "test") {
    return {
      fetch: async () => new Response(null, { status: 503 }),
      cache: null,
      timeoutMs: 1,
      signal,
    }
  }
  return {
    fetch: globalThis.fetch.bind(globalThis),
    cache: workerCache(),
    timeoutMs: 1_500,
    signal,
  }
}

function workerCache(): ResponseCache | null {
  try {
    // SAFETY: Cloudflare Workers exposes caches.default. The DOM CacheStorage type only has open().
    let storage = globalThis.caches as CacheStorage & { default?: ResponseCache }
    if (storage.default === undefined) return null
    return storage.default
  } catch {
    return null
  }
}

export function formatStarCount(stars: number): string {
  let label = stars === 1 ? "star" : "stars"
  return `${stars.toLocaleString("en-US")} ${label}`
}

const pending = new Map<string, Promise<RepoStats | null>>()

export function loadStats(repo: FeaturedRepo, client: RepoClient): Promise<RepoStats | null> {
  let key = `${repo.owner}/${repo.repo}`
  let current = pending.get(key)
  if (current) return current
  let task = fetchStats(repo, client).finally(() => {
    pending.delete(key)
  })
  pending.set(key, task)
  return task
}

async function fetchStats(repo: FeaturedRepo, client: RepoClient): Promise<RepoStats | null> {
  let cached = await readCache(repo, client)
  if (cached !== undefined) return cached
  try {
    let { data } = await github.request("GET /repos/{owner}/{repo}", {
      owner: repo.owner,
      repo: repo.repo,
      headers: { Accept: "application/vnd.github+json" },
      request: { fetch: client.fetch, signal: requestSignal(client) },
    })
    let parsed = s.parseSafe(githubRepoSchema, data)
    if (!parsed.success) return null
    await writeCache(repo, parsed.value, client, CACHE_MAX_AGE_SECONDS)
    return parsed.value
  } catch (error) {
    if (error instanceof RequestError && (error.status === 403 || error.status === 429)) {
      let headers = error.response?.headers
      let seconds = rateLimitSeconds(
        headers?.["retry-after"]?.toString(),
        headers?.["x-ratelimit-reset"]?.toString(),
      )
      await writeCache(repo, null, client, seconds)
    }
    return null
  }
}

function cacheRequest(repo: FeaturedRepo): Request {
  return new Request(
    `https://github-cache.mcan.sh/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}`,
  )
}

function requestSignal(client: RepoClient): AbortSignal {
  let timeout = AbortSignal.timeout(client.timeoutMs)
  if (client.signal === null) return timeout
  return AbortSignal.any([timeout, client.signal])
}

async function readCache(
  repo: FeaturedRepo,
  client: RepoClient,
): Promise<RepoStats | null | undefined> {
  if (client.cache === null) return undefined
  try {
    let hit = await client.cache.match(cacheRequest(repo))
    if (hit === undefined) return undefined
    let parsed = s.parseSafe(s.nullable(cachedStatsSchema), await hit.json())
    if (!parsed.success) return undefined
    return parsed.value
  } catch {
    return undefined
  }
}

function rateLimitSeconds(retry: string | undefined, resetAt: string | undefined): number {
  let retryAfter = retryAfterSeconds(retry)
  if (retryAfter !== null) return retryAfter
  let reset = resetSeconds(resetAt)
  if (reset !== null) return reset
  return RATE_LIMIT_DEFAULT_SECONDS
}

function retryAfterSeconds(header: string | undefined): number | null {
  if (header === undefined) return null
  let seconds = Number(header)
  if (Number.isInteger(seconds) && seconds >= 0) return clampRateLimit(seconds)
  let date = Date.parse(header)
  if (Number.isNaN(date)) return null
  return clampRateLimit(Math.ceil((date - Date.now()) / 1000))
}

function resetSeconds(header: string | undefined): number | null {
  if (header === undefined) return null
  let unix = Number(header)
  if (!Number.isFinite(unix)) return null
  return clampRateLimit(Math.ceil(unix - Date.now() / 1000))
}

function clampRateLimit(seconds: number): number {
  if (seconds < 1) return RATE_LIMIT_DEFAULT_SECONDS
  if (seconds > RATE_LIMIT_MAX_SECONDS) return RATE_LIMIT_MAX_SECONDS
  return seconds
}

async function writeCache(
  repo: FeaturedRepo,
  stats: RepoStats | null,
  client: RepoClient,
  maxAgeSeconds: number,
): Promise<void> {
  if (client.cache === null) return
  try {
    await client.cache.put(
      cacheRequest(repo),
      new Response(JSON.stringify(stats), {
        headers: {
          "Cache-Control": `public, max-age=${maxAgeSeconds}`,
          "Content-Type": "application/json",
        },
      }),
    )
  } catch {
    return
  }
}
