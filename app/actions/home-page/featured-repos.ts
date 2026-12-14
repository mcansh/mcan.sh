import * as s from "remix/data-schema"

const GITHUB_USER_AGENT = "personal-website (https://www.mcan.sh)"
const CACHE_MAX_AGE_SECONDS = 24 * 60 * 60
const RATE_LIMIT_DEFAULT_SECONDS = 60
const RATE_LIMIT_MAX_SECONDS = 60 * 60
const GITHUB_API = "https://api.github.com/repos"

type ProjectRole = "Remix Core Team" | "Author & maintainer"

export type FeaturedRepo = {
  owner: string
  repo: string
  name: string
  role: ProjectRole
  blurb: string
  fallbackStars: number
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

export type FeaturedProject = {
  name: string
  role: ProjectRole
  blurb: string
  stars: number
  starsLabel: string
  href: string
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
    fallbackStars: 33_493,
  },
  {
    owner: "remix-run",
    repo: "react-router",
    name: "React Router",
    role: "Remix Core Team",
    blurb: "Core team contributor across React Router and Remix.",
    fallbackStars: 56_669,
  },
  {
    owner: "mcansh",
    repo: "remix-fastify",
    name: "remix-fastify",
    role: "Author & maintainer",
    blurb: "Fastify server adapter and Vite dev plugin for serving Remix and React Router apps.",
    fallbackStars: 221,
  },
  {
    owner: "mcansh",
    repo: "vite-plugin-svg-sprite",
    name: "vite-plugin-svg-sprite",
    role: "Author & maintainer",
    blurb: "Vite plugin that combines imported SVGs into one cacheable sprite sheet.",
    fallbackStars: 29,
  },
] as const satisfies readonly FeaturedRepo[]

export function fallbackFeaturedProjects(): readonly FeaturedProject[] {
  return FEATURED_REPOS.map((repo) => present(repo, fallbackStats(repo)))
}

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

export async function loadFeaturedProjects(
  client: RepoClient,
): Promise<readonly FeaturedProject[]> {
  return Promise.all(FEATURED_REPOS.map((repo) => loadProject(repo, client)))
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

function present(repo: FeaturedRepo, stats: RepoStats): FeaturedProject {
  return {
    name: repo.name,
    role: repo.role,
    blurb: repo.blurb,
    stars: stats.stars,
    starsLabel: formatStarCount(stats.stars),
    href: `https://github.com/${repo.owner}/${repo.repo}`,
  }
}

function formatStarCount(stars: number): string {
  let label = stars === 1 ? "star" : "stars"
  return `${stars.toLocaleString("en-US")} ${label}`
}

function fallbackStats(repo: FeaturedRepo): RepoStats {
  return { description: null, stars: repo.fallbackStars }
}

async function loadProject(repo: FeaturedRepo, client: RepoClient): Promise<FeaturedProject> {
  return present(repo, await loadStats(repo, client))
}

async function loadStats(repo: FeaturedRepo, client: RepoClient): Promise<RepoStats> {
  let cached = await readCache(repo, client)
  if (cached !== null) return cached
  try {
    let response = await client.fetch(githubUrl(repo), {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": GITHUB_USER_AGENT,
      },
      signal: requestSignal(client),
    })
    if (!response.ok) {
      if (response.status === 403 || response.status === 429) {
        await writeCache(repo, fallbackStats(repo), client, rateLimitSeconds(response))
      }
      await response.body?.cancel()
      return fallbackStats(repo)
    }
    let parsed = s.parseSafe(githubRepoSchema, await response.json())
    if (!parsed.success) return fallbackStats(repo)
    await writeCache(repo, parsed.value, client, CACHE_MAX_AGE_SECONDS)
    return parsed.value
  } catch {
    return fallbackStats(repo)
  }
}

function githubUrl(repo: FeaturedRepo): string {
  return `${GITHUB_API}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}`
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

async function readCache(repo: FeaturedRepo, client: RepoClient): Promise<RepoStats | null> {
  if (client.cache === null) return null
  try {
    let hit = await client.cache.match(cacheRequest(repo))
    if (hit === undefined) return null
    let parsed = s.parseSafe(cachedStatsSchema, await hit.json())
    if (!parsed.success) return null
    return parsed.value
  } catch {
    return null
  }
}

function rateLimitSeconds(response: Response): number {
  let retryAfter = retryAfterSeconds(response.headers.get("Retry-After"))
  if (retryAfter !== null) return retryAfter
  let reset = resetSeconds(response.headers.get("X-Ratelimit-Reset"))
  if (reset !== null) return reset
  return RATE_LIMIT_DEFAULT_SECONDS
}

function retryAfterSeconds(header: string | null): number | null {
  if (header === null) return null
  let seconds = Number(header)
  if (Number.isInteger(seconds) && seconds >= 0) return clampRateLimit(seconds)
  let date = Date.parse(header)
  if (Number.isNaN(date)) return null
  return clampRateLimit(Math.ceil((date - Date.now()) / 1000))
}

function resetSeconds(header: string | null): number | null {
  if (header === null) return null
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
  stats: RepoStats,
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
