import assert from "node:assert/strict"
import { test } from "node:test"

import type { RepoClient } from "./featured-repos.ts"
import {
  FEATURED_REPOS,
  formatStarCount,
  loadStats,
  readCachedStats,
  refreshMissing,
} from "./featured-repos.ts"

function loadAllStats(client: RepoClient) {
  return Promise.all(FEATURED_REPOS.map((repo) => loadStats(repo, client)))
}

type RecordedCall = {
  url: string
  userAgent: string | null
  accept: string | null
}

function createMemoryCache() {
  let entries = new Map<string, Response>()
  return {
    entries,
    cache: {
      async match(request: Request): Promise<Response | undefined> {
        let stored = entries.get(request.url)
        if (stored === undefined) return undefined
        return stored.clone()
      },
      async put(request: Request, response: Response): Promise<void> {
        entries.set(request.url, response.clone())
      },
    },
  }
}

function requestUrl(input: RequestInfo | URL): string {
  if (input instanceof URL) return input.href
  if (input instanceof Request) return input.url
  return input
}

function createClient(
  respond: (url: string, init: RequestInit | undefined) => Response | Promise<Response>,
  timeoutMs = 1_500,
) {
  let calls: RecordedCall[] = []
  let { cache, entries } = createMemoryCache()
  let fetch: typeof globalThis.fetch = async (input, init) => {
    let url = requestUrl(input)
    let headers = new Headers(init?.headers)
    calls.push({
      url,
      userAgent: headers.get("User-Agent"),
      accept: headers.get("Accept"),
    })
    return respond(url, init)
  }
  return {
    calls,
    entries,
    client: { fetch, cache, timeoutMs, signal: null } satisfies RepoClient,
  }
}

function githubResponse(description: string | null, stars: number): Response {
  return Response.json({ description, stargazers_count: stars, private: false })
}

test("a successful GitHub response is parsed, cached for a day, and reused", async () => {
  let starsByRepo = new Map([
    ["remix-run/remix", 101],
    ["remix-run/react-router", 202],
    ["mcansh/remix-fastify", 303],
    ["mcansh/vite-plugin-svg-sprite", 404],
  ])
  let { client, calls, entries } = createClient((url) => {
    let repo = url.slice("https://api.github.com/repos/".length)
    let stars = starsByRepo.get(repo)
    assert.notEqual(stars, undefined)
    return githubResponse(`${repo} description`, stars ?? 0)
  })

  let first = await loadAllStats(client)
  assert.deepEqual(
    first.map((stats) => stats.stars),
    [...starsByRepo.values()],
  )
  assert.deepEqual(
    calls.map((call) => call.url),
    [...starsByRepo.keys()].map((repo) => `https://api.github.com/repos/${repo}`),
  )
  for (let call of calls) {
    assert.ok(call.userAgent?.startsWith("personal-website (https://www.mcan.sh)"))
    assert.equal(call.accept, "application/vnd.github+json")
  }
  assert.equal(entries.size, 4)
  for (let [url, response] of entries) {
    assert.equal(response.headers.get("Cache-Control"), "public, max-age=86400")
    let repo = decodeURIComponent(url.split("/repos/")[1] ?? "")
    assert.deepEqual(await response.clone().json(), {
      description: `${repo} description`,
      stars: starsByRepo.get(repo),
    })
  }

  let fetchCalls = calls.length
  let second = await loadAllStats(client)
  assert.equal(calls.length, fetchCalls)
  assert.deepEqual(
    second.map((project) => project.stars),
    first.map((project) => project.stars),
  )
})

test("GitHub errors, bad payloads, and timeouts use the built-in star counts and skip the cache", async () => {
  let cases: Array<(url: string, init: RequestInit | undefined) => Response | Promise<Response>> = [
    () => new Response(null, { status: 500 }),
    () => new Response("not-json", { status: 200 }),
    () => Response.json({ description: "missing stars" }),
    () => Response.json({ description: 12, stargazers_count: 10 }),
    async (_url, init) => {
      let signal = init?.signal
      if (signal == null) throw new Error("expected an abort signal")
      let keepAlive = setTimeout(() => {}, 200)
      try {
        await new Promise((_resolve, reject) => {
          if (signal.aborted) {
            reject(signal.reason)
            return
          }
          signal.addEventListener("abort", () => reject(signal.reason), { once: true })
        })
      } finally {
        clearTimeout(keepAlive)
      }
      throw new Error("the timeout did not abort the GitHub request")
    },
  ]

  for (let respond of cases) {
    let { client, entries } = createClient(respond, 30)
    let projects = await loadAllStats(client)
    assert.deepEqual(
      projects.map((project) => project.stars),
      FEATURED_REPOS.map((repo) => repo.fallbackStars),
    )
    assert.deepEqual(
      projects.map((project) => formatStarCount(project.stars)),
      ["33,493 stars", "56,669 stars", "221 stars", "29 stars"],
    )
    assert.equal(entries.size, 0)
  }
})

test("a rate limit is remembered until GitHub allows another request", async () => {
  let calls = 0
  let { client, entries } = createClient(() => {
    calls += 1
    return new Response(null, { status: 429, headers: { "Retry-After": "60" } })
  })
  let first = await loadAllStats(client)
  let second = await loadAllStats(client)
  assert.equal(calls, FEATURED_REPOS.length)
  assert.deepEqual(
    second.map((project) => project.stars),
    first.map((project) => project.stars),
  )
  assert.equal(entries.size, FEATURED_REPOS.length)
  for (let response of entries.values()) {
    assert.equal(response.headers.get("Cache-Control"), "public, max-age=60")
  }
})

test("an exhausted primary quota uses x-ratelimit-reset and caps the pause at one hour", async () => {
  let reset = Math.floor(Date.now() / 1000) + 2 * 60 * 60
  let { client, entries } = createClient(
    () => new Response(null, { status: 403, headers: { "X-Ratelimit-Reset": String(reset) } }),
  )
  await loadAllStats(client)
  let cached = [...entries.values()]
  assert.equal(cached.length, FEATURED_REPOS.length)
  for (let response of cached) {
    assert.equal(response.headers.get("Cache-Control"), "public, max-age=3600")
  }
})

test("one failed repository falls back without dropping the others", async () => {
  let { client, entries } = createClient((url) => {
    if (url.endsWith("/remix-fastify")) return new Response(null, { status: 500 })
    return githubResponse("ok", 7)
  })
  let projects = await loadAllStats(client)
  assert.deepEqual(
    projects.map((stats) => stats.stars),
    [7, 7, 221, 7],
  )
  assert.equal(entries.size, 3)
})

test("a cold read returns no count, and one shared refresh fills the cache", async () => {
  let calls = 0
  let gate = Promise.withResolvers<void>()
  let { client } = createClient(async () => {
    calls += 1
    await gate.promise
    return githubResponse("live", 9)
  })
  let repo = FEATURED_REPOS[0]
  assert.ok(repo)
  assert.equal(await readCachedStats(repo, client), null)
  let first = refreshMissing(repo, client)
  let second = refreshMissing(repo, client)
  for (let attempt = 0; calls === 0 && attempt < 10; attempt += 1) await Promise.resolve()
  assert.equal(calls, 1)
  let settled = false
  void first.then(() => {
    settled = true
  })
  await Promise.resolve()
  assert.equal(settled, false)
  gate.resolve()
  await first
  await second
  assert.equal((await readCachedStats(repo, client))?.stars, 9)
  await refreshMissing(repo, client)
  assert.equal(calls, 1)
})

test("a corrupt cache entry is ignored and replaced by a fresh GitHub response", async () => {
  let { client, entries } = createClient(() => githubResponse("fresh", 8))
  if (client.cache === null) throw new Error("expected a cache")
  let cache = client.cache
  let match = cache.match.bind(cache)
  let poisoned = false
  cache.match = async (request) => {
    if (!poisoned && request.url.includes("/remix-run/remix")) {
      poisoned = true
      return new Response("[]", { status: 200 })
    }
    return match(request)
  }
  let projects = await loadAllStats(client)
  assert.equal(projects[0]?.stars, 8)
  let bodies = await Promise.all(
    [...entries.values()].map(async (response) => response.clone().json()),
  )
  assert.equal(bodies.length, 4)
  assert.ok(bodies.some((body) => body.description === "fresh" && body.stars === 8))
})
