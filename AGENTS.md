# mcan.sh Agent Guide

This Remix 3 app runs on Cloudflare Workers through Pitlane. Start from the current owner of a behavior and keep changes in the narrowest module that owns it.

## Commands

```sh
nub install
pnpm dev
pnpm build
pnpm preview
pnpm start
pnpm test
pnpm test:browser
pnpm typecheck
pnpm lint
pnpm format
```

## Remix documentation

Read `./.agents/skills/remix/SKILL.md` for app work. Search `node_modules/remix/INDEX.md` by task or export, then read the linked guide and package README for the installed API contract.

## Runtime ownership

- `app/routes.ts` defines the shared route and method contract. Generate URLs from this contract.
- `app/actions/controller.tsx` maps the route contract to top-level actions. Keep route-owned response builders and page modules under `app/actions/`.
- `app/actions/document.tsx` owns the shared HTML shell, import map, preloads, and browser entry script.
- `app/actions/home-page/` owns the selectable homepage designs and their shared model.
- `app/actions/public/` contains browser-reachable source, global styles, font configuration, and the hydration entry.
- `app/router.tsx` owns middleware order, controller registration, static files, rendering, and the default 404 response.
- `app/middleware/` owns request context and response policies. Keep independently configurable policies in separate named modules and register them in `app/router.tsx`.
- `app/entry.server.ts` owns the Cloudflare Worker adapter, runtime bindings, Sentry integration, public-origin rewriting, and the plain-text 500 fallback.
- `app/assets.ts` resolves browser scripts, stylesheets, and assets from the Pitlane Vite manifest.
- `app/utils/` contains shared site-domain behavior such as canonical origins, Cloudinary URLs, and validated environment configuration.
- `app/ui/` contains UI shared across route owners. Root `public/` contains files served unchanged from the app root.

## Change placement

- Start with `app/routes.ts`, then follow the route into `app/actions/controller.tsx` and its narrowest route-owned module.
- Keep browser-only code under a colocated `public/` directory. Keep secrets and trusted server logic outside browser-reachable modules.
- Preserve middleware order. When response policy changes, cover ordinary routes, static assets, `304` revalidation, and the Worker error fallback.
- Put shared UI in `app/ui/` after more than one route owner needs it. Avoid generic `app/lib/` and `app/components/` directories.
- Update `vite.config.ts`, `cloudflare.config.ts`, and `app/assets.ts` together when an entrypoint or asset contract changes.

## Verification

- Run `pnpm test` for server, router, middleware, and tooling behavior.
- Run `pnpm test:browser` for browser components or navigation changes.
- Run `pnpm typecheck` after TypeScript or dependency changes.
- Run `pnpm build` after entrypoint, asset, Vite, Cloudflare, or production-runtime changes.
- Exercise the changed behavior through its real router, Worker, or browser entrypoint. A passing typecheck alone is insufficient.
