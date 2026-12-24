import assert from "node:assert/strict"
import { test } from "node:test"

import type { RepoClient } from "./featured-repos.ts"
import { FEATURED_REPOS, loadStats } from "./featured-repos.ts"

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

function githubResponse(stars: number): Response {
  return Response.json({ description: "unused", stargazers_count: stars, private: false })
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
    return githubResponse(stars ?? 0)
  })

  let first = await loadAllStats(client)
  assert.deepEqual(
    first.map((stats) => stats?.stars),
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
      stargazers_count: starsByRepo.get(repo),
    })
  }

  let fetchCalls = calls.length
  let second = await loadAllStats(client)
  assert.equal(calls.length, fetchCalls)
  assert.deepEqual(second, first)
})

test("GitHub errors, bad payloads, and timeouts omit counts and skip the cache", async () => {
  let cases: Array<(url: string, init: RequestInit | undefined) => Response | Promise<Response>> = [
    () => new Response(null, { status: 500 }),
    () => new Response("not-json", { status: 200 }),
    () => Response.json({ description: "missing stars" }),
    () => Response.json({ stargazers_count: "10" }),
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
      projects,
      FEATURED_REPOS.map(() => null),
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
    first,
    FEATURED_REPOS.map(() => null),
  )
  assert.deepEqual(second, first)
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

test("one failed repository omits its count without dropping the others", async () => {
  let { client, entries } = createClient((url) => {
    if (url.endsWith("/remix-fastify")) return new Response(null, { status: 500 })
    return githubResponse(7)
  })
  let projects = await loadAllStats(client)
  assert.deepEqual(
    projects.map((stats) => stats?.stars),
    [7, 7, undefined, 7],
  )
  assert.equal(entries.size, 3)
})

test("a legacy rate-limit fallback stays blank until the cached response expires", async () => {
  let repo = FEATURED_REPOS[0]
  let key = `https://github-cache.mcan.sh/repos/${repo.owner}/${repo.repo}`
  let { client, calls, entries } = createClient(() => githubResponse(33_493))
  let legacy = Response.json(
    { description: null, stars: 33_493 },
    {
      headers: { "Cache-Control": "public, max-age=3600" },
    },
  )
  entries.set(key, legacy)

  assert.equal(await loadStats(repo, client), null)
  assert.equal(calls.length, 0)
  assert.equal(entries.get(key), legacy)

  entries.delete(key)
  assert.equal((await loadStats(repo, client))?.stars, 33_493)
  assert.equal((await loadStats(repo, client))?.stars, 33_493)
  assert.equal(calls.length, 1)
})

test("a previous cache entry with description and stars is reused until it expires", async () => {
  let repo = FEATURED_REPOS[0]
  let key = `https://github-cache.mcan.sh/repos/${repo.owner}/${repo.repo}`
  let { client, calls, entries } = createClient(() => githubResponse(1))
  entries.set(
    key,
    Response.json(
      { description: "cached", stars: 12 },
      {
        headers: { "Cache-Control": "public, max-age=86400" },
      },
    ),
  )

  assert.equal((await loadStats(repo, client))?.stars, 12)
  assert.equal(calls.length, 0)
})

test("a corrupt cache entry is ignored and replaced by a fresh GitHub response", async () => {
  let { client, entries } = createClient(() => githubResponse(8))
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
  assert.ok(bodies.some((body) => body.stargazers_count === 8))
})
