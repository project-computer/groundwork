---
name: deploy-poc
description: Deploy the VetCare clinic web build to Cloudflare Pages (free tier) as a static PoC site. Use when the user asks to deploy, publish or share the browser build of the clinic app.
---

# Deploy POC frontend

Ship the VetCare browser build to Cloudflare Pages (free tier) as a static
site. No server is involved: the browser build keeps its document in
IndexedDB (localStorage is the legacy fallback) and attachment bytes in
IndexedDB too. The build is an installable PWA: the service worker precaches
the shell, so the deployed site reopens offline.

## Background

- Frontend: `apps/desktop` (Vite + React SPA). Views are state-driven (no
  router): navigation is the sidebar, not URLs.
- The app is browser-safe: every Tauri/IPC call is guarded by `isTauri()`,
  falling back to IndexedDB (the document and the attachment bytes).
- Data is per-browser, which is fine for PoC demos and design review. One tab
  writes at a time (a Web Locks lease); a second tab is read-only.
- Deploy tooling lives in the root `Makefile`: `WRANGLER` is pinned and
  `PAGES_CLINIC` defaults to `vetcare-clinic` (override with `PAGES_CLINIC=…`).

## Steps

1. One-time per machine/account: log in and create the project.

   ```bash
   pnpm dlx wrangler login        # or export CLOUDFLARE_API_TOKEN
   make pages-init               # creates the Pages project if missing
   ```

2. Build + deploy from the repo root:

   ```bash
   make deploy                   # = build-clinic + wrangler pages deploy
   ```

   `make deploy-clinic` uploads the already-built `apps/desktop/dist`. The
   Makefile pins `--branch=main`, so each upload refreshes the production URL
   instead of spawning previews; wrangler prints the URL.

3. The SPA fallback (`apps/desktop/public/_redirects` → `/* /index.html 200`)
   ships in the build output, so any path serves the app.

## Notes

- Pages is the static PoC target and stays one. The hosted Worker deployment
  was removed undeployed (ADR-0034 superseded ADR-0033); the one sync
  backend is the Rust `server/`. The historical plan is in
  `docs/BACKEND.md` §11.
- New `*.pages.dev` subdomains take a few minutes to provision SSL. If you see
  `ERR_SSL_VERSION_OR_CIPHER_MISMATCH`, wait 2–5 minutes before investigating.
- Verify with `curl -sI https://<deployment>.pages.dev` (expect `HTTP/2 200`).
- List deployments:
  `pnpm dlx wrangler@4.156.0 pages deployment list --project-name vetcare-clinic`.
- Desktop/mobile builds are not deployed this way; they come from
  `make tauri` (dev) or the release workflow (installers/APK).
