import { captureException, init } from "@sentry/browser"
import { revalidate } from "pitlane/vite-plugin-remix/hmr"
import { defaultResolveFrame, run } from "remix/component"

const dsn = import.meta.env.SENTRY_DSN

init({
  dsn,
  enabled: import.meta.env.PROD && Boolean(dsn),
  environment: import.meta.env.MODE,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
  },
})

const app = run({
  async loadModule(moduleUrl, exportName) {
    let mod = await import(/* @vite-ignore */ moduleUrl)
    let exported = mod[exportName]

    if (!(exported instanceof Function)) {
      throw new Error(`Expected module ${moduleUrl} to export a function named ${exportName}`)
    }

    return exported
  },

  resolveFrame(src, options) {
    return defaultResolveFrame(src, options, {
      async fetch(url, init) {
        let response = await fetch(url, init)
        if (options?.navigationType && response.headers.get("Cf-Mitigated") === "challenge") {
          // Stop Remix from intercepting the reload as another client navigation.
          app.dispose()
          window.location.reload()
          return new Promise(() => {})
        }
        return response
      },
    })
  },
})

if (import.meta.hot) {
  import.meta.hot.on("server:update", () => revalidate(app))
}

app.addEventListener("error", (event) => {
  captureException(event.error)
  console.error(event.error)
})

await app.ready()
