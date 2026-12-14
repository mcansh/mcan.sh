# mcan.sh

This is my [website](https://www.mcan.sh). It's pretty simple.

## Homepage

The homepage lists Remix, React Router, remix-fastify, and vite-plugin-svg-sprite. Each card shows the cached star count, or the built-in count when the cache has no entry. The page does not wait on GitHub. A missing count is refreshed after the response through the Worker `waitUntil` hook, and one refresh is shared by concurrent requests for the same repository. Octokit reads the public GitHub API. A successful response stays in the Workers Cache API for 24 hours, so a later visit shows that count. If GitHub is unavailable, the built-in count stays. A rate limit is remembered for the Retry-After or reset window, up to one hour. Each card shows a hand-written summary.

## Running Locally

Get the source:

```sh
gh repo clone mcansh/mcan.sh
cd mcan.sh
```

Get the dependencies:

```sh
pnpm install
```

Put Worker values in `.dev.vars`. If that file is missing, the Vite plugin also reads `.env`. Names must be declared in `cloudflare.config.ts` or the Worker never sees them. `CLOUDINARY_CLOUD_NAME` is required. `SENTRY_REPORT_URL` is required in production. `SENTRY_DSN` is optional and enables error reporting when set in production. `PUBLIC_ORIGIN` is optional. Production defaults it to `https://www.mcan.sh` when it is unset. In development it stays unset unless you set it in `.dev.vars`. A `.dev.vars` file replaces shell environment values for those declared names. Browser reporting also needs `SENTRY_DSN` in the production build environment. See [Configure Sentry](docs/sentry.md).

```sh
CLOUDINARY_CLOUD_NAME=your-cloud-name
```

Start the Vite dev server. It runs the Worker in workerd:

```sh
pnpm run dev
```

Then open <http://localhost:44100> in your browser to see it running.

`cloudflare.config.ts` names the Worker `personal-website`. That name must match the Worker in the Cloudflare account. Build the production client and Worker bundles with `pnpm run build`. The build writes Cloudflare Build Output under `.cloudflare/output/`. Preview that build locally with `pnpm run preview` or `pnpm start`. After you authenticate the Cloudflare CLI, deploy the prebuilt output with `pnpm exec cf deploy --prebuilt`. Workers Builds uses the same Worker name. Its version command is `npx cf workers versions create`. Its deploy command is `npx wrangler deploy`.

## Testing

Run the Node tests:

```sh
pnpm test
```

For browser and end-to-end tests, install Chromium and its system dependencies before running the suite:

```sh
pnpm exec playwright install --with-deps chromium
pnpm test:browser
```

Repeat the install step after updating Playwright. On Linux, `--with-deps` may require administrator privileges.
