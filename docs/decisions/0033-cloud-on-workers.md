# 0033 — The cloud tier is hosted on Cloudflare Workers

- Status: accepted
- Date: 2026-12-08

## Context

The web build deploys today as a static Cloudflare Pages site (`make deploy`):
no service worker, so it needs the network even though its data is local, and
no server of its own. The cloud tier was planned as Rust + Axum + PostgreSQL
with a transactional outbox (`BACKEND.md` §7.2, ADR-0032's storage note).
Running that stack is more operations than a clinic's first cloud need
justifies.

Inkstone ([github.com/shuaiplus/inkstone](https://github.com/shuaiplus/inkstone)),
a self-hosted Markdown notebook under LGPL-3.0-only, shows a working shape for
the same job: one Cloudflare Worker serves both the SPA assets and the API,
backed by D1 (SQLite), R2 or KV for files, Durable Objects and cron. It is a
reference only: its design is ported into this repo's conventions, never
copied (different licence and code style).

## Decision

- The hosted cloud tier is one Cloudflare Worker (`apps/cloud`) serving the
  clinic SPA and the sync API on one origin.
- The Worker is the hosted sync server: Hono on Workers, Cloudflare D1 as the
  store, keeping `apps/sync-server`'s HTTP contract and tables (ADR-0032). The
  Rust server stays supported for a clinic that self-hosts.
- The web build becomes an installable PWA: a web manifest plus a build-time
  service worker that precaches the shell and never caches `/api/` or `/v1/`.
- Cloudflare Pages stays for the static PoC deploy; the Worker is a second
  deployment target (`make deploy-worker`).
- Authentication stays out of the Worker: the sync contract's administrator
  and device bearer tokens are the only authority (ADR-0032).
- This amends ADR-0032's hosting and storage note (PostgreSQL). The sync model
  itself does not change: whole document, `baseVersion`, idempotent request
  ids, explicit conflicts.

## Consequences

- One deployment unit: assets and API share an origin, so the app needs no
  CORS against itself.
- D1 and Workers limits (2 MB per row, CPU time, rows written per day) bound
  the document size; a spike measures a realistic document before the sync
  port, and the paid plan is acceptable when the free one is too small
  ("pay for convenience").
- Hosted-server backups become D1 Time Travel plus the clinic's own backup
  file, which stays the primary restore path.
- The Worker holds readable clinic data, so the PDPA review in `BACKEND.md`
  §7.2 still applies before the hosted service opens to clinics.
