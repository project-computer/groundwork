# 0048: Cloud topology and environments

**Date:** 2026-12-29 · **Status:** active

## Context

ADR-0046 defined the API binary plus PostgreSQL and S3-compatible storage, but
no hosting plan. The cloud tier is a paid convenience (README principles), so
it must be cheap to run, simple to restore, and safe to operate by one person
without a platform team. The earlier Cloudflare Workers decision (ADR-0033) was
already superseded by ADR-0046's Rust/Axum service.

## Decision

Host the cloud tier on one VPS with Docker Compose behind Cloudflare, as two
independent environments.

- **Runtime:** one VPS runs Docker Compose. Each environment is its own Compose
  project (`vetcare-staging`, `vetcare-prod`) with its own API container,
  PostgreSQL container and volume, and private Docker network. PostgreSQL is
  never published on the host.
- **Ingress:** Cloudflare Tunnel (`cloudflared`) is the only way in; no inbound
  ports are opened on the VPS. Cloudflare terminates TLS and maps
  `api.<env>.<domain>` to the environment's API container. The web app is a
  static build served through Cloudflare (Pages or the same tunnel) and calls
  the API cross-origin; allowed origins are explicit configuration
  (`CORS_ALLOWED_ORIGINS`), never `*`.
- **Media:** Cloudflare R2 via the S3 API, one bucket per environment. Clients
  upload directly with short-lived presigned PUTs. Object keys are scoped by
  clinic id; `confirm` verifies the object with HEAD and its byte size before
  the attachment becomes visible.
- **State and secrets:** environment files on the VPS hold secrets
  (`DATABASE_URL`, R2 credentials, enrolment tokens); they are never committed
  or baked into images. Images are built from the repo Dockerfile and tagged by
  commit; deployment pulls the tag and recreates containers. Migrations run as
  an explicit operator CLI step before the new container serves traffic, not
  implicitly on every production process start.
- **Environments:** staging and production use the same images and config
  shape, with distinct domains, databases, R2 buckets and enrolment tokens.
  Staging receives a release first; production promotes the same image tag.
- **Operations:**
  - `APP_ENV=production` refuses development defaults (missing
    `DATABASE_URL`, wildcard CORS, default credentials).
  - `GET /healthz` is a liveness probe with no dependencies; `GET /readyz`
    checks PostgreSQL and fails when not ready.
  - The API handles SIGTERM with graceful shutdown.
  - Request body size limits and rate limits on enrolment and auth failures are
    enforced at the API edge; logs go to stdout with request ids.
  - Backups: scheduled encrypted `pg_dump` shipped to R2 plus R2 bucket
    retention; restore is documented and rehearsed before go-live.
- **Explicitly out of scope:** Kubernetes, Terraform, blue/green or zero-downtime
  deploys, autoscaling and multi-region. A short deploy restart window is
  acceptable.

## Supersedes

- None. Confirms the Rust API deployment path from ADR-0046 (ADR-0033
  Cloudflare Workers stays superseded).

## Consequences

- Costs stay close to one small VPS plus R2/Cloudflare usage; there is no
  control-plane to maintain.
- The single VPS is a single point of failure: staging and prod share hardware
  but not data or processes. Recovery relies on backups and the documented
  Compose bring-up.
- Deploys are simple (pull, migrate, `up -d`) and visible, at the cost of a few
  seconds of downtime.
- Cloudflare remains the trust boundary for TLS/DNS; Cloudflare account access
  and VPS SSH access are the two privileged surfaces to protect.
