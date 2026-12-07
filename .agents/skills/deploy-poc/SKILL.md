---
name: deploy-poc
description: Deploy the VetCare clinic web build to Cloudflare Pages (free tier) as a static PoC site. Use when the user asks to deploy, publish or share the browser build of the clinic app.
---

# Deploy POC frontend

Deploy the VetCare clinic web build to Cloudflare Pages (free tier) as a
static site. There is no server in the deploy: the browser build runs on the
localStorage document adapter and IndexedDB for attachment bytes.

## Background

- Frontend: `apps/clinic` (Vite + React SPA). Views are state-driven (no
  router) — navigation is the sidebar, not URLs.
- The app is browser-safe: every Tauri/IPC call is guarded by `isTauri()`;
  in the browser it falls back to localStorage + IndexedDB.
- No backend in cloud deploys — data is per-browser, which is fine for PoC
  demos and design review.
- Deploy tooling lives in the root `Makefile`: `WRANGLER` is pinned and
  `PAGES_CLINIC` defaults to `vetcare-clinic` (override with
  `PAGES_CLINIC=…`).

## Steps

1. One-time per machine/account: log in to Cloudflare and create the project.

   ```bash
   pnpm dlx wrangler login        # or export CLOUDFLARE_API_TOKEN
   make pages-init               # creates the Pages project if missing
   ```

2. Build + deploy from the repo root:

   ```bash
   make deploy                   # = build-clinic + wrangler pages deploy
   ```

   `make deploy-clinic` uploads the already-built `apps/clinic/dist`; the
   Makefile pins `--branch=main` so each upload refreshes the production URL
   instead of spawning previews, and wrangler prints the URL.

3. The SPA fallback (`apps/clinic/public/_redirects` → `/* /index.html 200`)
   ships in the build output so any path serves the app.

## Notes

- New `*.pages.dev` subdomains take a few minutes for SSL provisioning — if
  you see `ERR_SSL_VERSION_OR_CIPHER_MISMATCH`, wait 2–5 minutes before
  investigating.
- Verify with `curl -sI https://<deployment>.pages.dev` (expect `HTTP/2 200`).
- List deployments:
  `pnpm dlx wrangler@4.156.0 pages deployment list --project-name vetcare-clinic`.
- The desktop/mobile app is not deployed this way; it is built with
  `make tauri` (dev) or the release workflow (installers/APK).
