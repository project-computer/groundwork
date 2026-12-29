# 0048: Shared API plumbing and the pre-release security baseline

**Date:** 2026-12-29 · **Status:** active

## Context

After the hotel API landed (ADR-0047) it carried its own copy of the error
envelope and the `ApiJson` / `ApiPath` / `ApiQuery` extractors from
`apps/api`, both APIs used `CorsLayer::permissive()`, listened on
`0.0.0.0` by default, and set no baseline security headers. A pre-release
scan also found advisories in the dependency tree: the pinned pnpm 12.6.0
(critical), `node-forge` 1.4.5 and `minimatch` 10.x through Expo's tooling.
`cargo audit` reported no vulnerabilities (one unmaintained-transitive
warning for `chrono`, which SQLx depends on and which has no fixed upgrade).
The CI workflow ran every job for every change with no dependency cache.

## Decision

- **One shared crate for HTTP plumbing:** `crates/api-common`
  (`groundwork-api-common`) owns the `AppError` / `ErrorBody` envelope
  (union of both APIs' codes), the request extractors, the CORS allowlist,
  the security-headers middleware and a request-timeout layer.
  `apps/api/src/error.rs`, `apps/hotel-api/src/error.rs` and both
  `routes/extract.rs` files are now one-line re-exports; the duplication
  ADR-0047 recorded as follow-up is gone.
- **Browser access is allowlisted.** `CorsLayer::permissive()` is replaced by
  `CORS_ALLOWED_ORIGINS` (comma-separated `http://` / `https://` origins).
  Unset means the local Vite dev origins (`:1420` for VetCare, `:1421` for
  the hotel UI); set-but-blank allows no cross-origin caller, which is what
  a same-origin deployment wants. No credentials are allowed.
- **Loopback by default until authentication exists.** `BIND_ADDR` defaults
  to `127.0.0.1:8787` and `127.0.0.1:8788`; `.env.example` files document how
  to opt into another bind address. The local hotel `compose.yml` database
  binds `127.0.0.1:5432` with throwaway credentials.
- **Every response carries** `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and
  `Cache-Control: no-store`; requests are cut off after 30 seconds (status
  408). JSON bodies stay capped at Axum's 2 MiB default.
- **Uploads accept known media only.** `POST /v1/media/presign` allows the
  exact image/audio MIME types the clients upload; `image/svg+xml`, HTML and
  parameters such as `image/webp; charset=utf-8` are refused so scriptable
  content never reaches the object store.
- **Dependencies.** pnpm is bumped to `12.31.0` in `packageManager` and CI.
  `pnpm-workspace.yaml` overrides `node-forge` to `^1.6.0` and
  `@expo/fingerprint>minimatch` to `^11.0.30`; `pnpm audit` is clean.
  `cargo audit` stays clean; the `chrono` "unmaintained" warning is accepted
  and tracked because it is transitive through SQLx with no fixed release.
- **CI wall-clock.** A `changes` job (path filters) gates three parallel
  jobs: `workspace` (Turbo `typecheck test --affected` over the diff, with a
  cached `.turbo/cache`), `vetcare-api` and `hotel-api` (each cached with
  `Swatinem/rust-cache`; Postgres only for the hotel job). The workflow has
  read-only permissions, cancels superseded runs (never on `main`), and pins
  every action to a commit SHA.
- **Migration files stay LF.** `.gitattributes` forces `eol=lf` for
  `apps/*/migrations/*.sql` so Windows checkouts (`core.autocrlf=true`) do
  not change the bytes SQLx checksums at startup.

## Consequences

- One place to add routes-level security policy; both APIs automatically
  match. The shared `AppError` lists both domains' codes, but each API still
  only returns its documented subset.
- **Authentication and authorization remain an open release blocker**, not
  something this baseline fixes: the APIs are loopback-only and CORS-limited
  but unauthenticated. Exposing them beyond localhost requires authn/authz,
  TLS and rate limiting (a new ADR), and the vetcare sync client's bearer
  token is still stored in `localStorage`.
- The pnpm overrides should be removed once Expo ships patched transitive
  versions; dependency audits (`pnpm audit`, `cargo audit`) belong in the
  release checklist.
- CI verification is limited locally to syntax checks and the individual
  commands; the workflow itself has not yet run on GitHub Actions.
