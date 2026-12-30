# Groundwork → VetCare

Groundwork is the repository codename for a local-first foundation for business
software that small businesses run on their own machines. The first application
built on it is **VetCare**, a clinic management system for veterinary practices.

The current codebase is the unified VetCare architecture:

- **Web/desktop clinic UI** (`apps/web`) for high-density clinical encounters.
- **Mobile companion** (`apps/mobile`, Expo) for camera capture, voice notes and
  resilient background uploads.
- **Shared TypeScript core** (`packages/sync-engine`, `packages/api-client`)
  including the offline outbox and the truthful save-state machine.
- **Rust API** (`apps/api`, Axum + SQLx + PostgreSQL) with idempotent sync,
  visit lifecycle locks, append-only amendments and presigned S3/R2 media.

The second application on the foundation is the **hotel back office**
([ADR-0047](docs/decisions/0047-hotel-back-office-on-groundwork.md)):

- **Hotel UI** (`apps/hotel`, `@groundwork/hotel`) — room board, room types,
  guests, bookings with check-in / check-out, and settings; React + Vite +
  Tailwind + Lingui, English and Thai, sharing the VetCare design tokens.
- **Hotel API** (`apps/hotel-api`, `groundwork-hotel-api`) — Axum + SQLx +
  PostgreSQL; owns the room and booking lifecycle rules.
- **Hotel client** (`packages/hotel-api-client`) — ts-rs wire types generated
  from the Rust API plus a typed fetch client.

## Principles

- **Free core.** Operating a business on the software requires no
  subscription.
- **Local-first.** The local database is the operational database; the cloud is
  an optional capability. Every clinical edit lands locally first and shows
  "Saved on device" before it ever says "Synced to clinic".
- **Idempotency everywhere.** Client-generated UUIDs make retries safe.
- **Data ownership.** Records can be exported and backed up without a cloud
  account.
- **Paid convenience only.** Managed hosting, cloud sync and automated backup
  are paid services; portability, security updates and basic reliability are not.
- **Built for operators.** The interface targets daily use by veterinarians,
  technicians and reception staff.

## Layout

```
apps/
  web/        React + Vite + Tailwind clinic UI
  mobile/     Expo companion app (capture + upload queue)
  api/        Rust API (Axum + SQLx + S3)
  hotel/      React + Vite + Tailwind hotel back office (EN/TH)
  hotel-api/  Rust hotel API (Axum + SQLx + PostgreSQL)
crates/
  api-common/ shared Rust HTTP plumbing for both APIs: error envelope,
              extractors, CORS allowlist, security headers, timeout
packages/
  sync-engine/ outbox worker, StorageAdapter, save-status resolver
  api-client/ typed HTTP client + ts-rs generated wire types
  hotel-api-client/ typed hotel HTTP client + ts-rs generated wire types
```

## Prerequisites

- Node 26 (LTS) and pnpm 12
- Rust 1.101 (pinned in `rust-toolchain.toml`; 2024 edition)
- PostgreSQL 15+ for the API (local Compose files use PostgreSQL 18)
- An S3-compatible bucket (AWS S3, Cloudflare R2 or MinIO) for media

## Commands

```bash
pnpm install       # install the whole workspace
pnpm dev           # web + mobile dev servers through turbo
pnpm build         # web production build
pnpm test          # vitest across the workspace
pnpm typecheck     # tsc --noEmit everywhere
pnpm lint          # workspace lint
pnpm knip          # unused files / exports / dependencies
pnpm audit         # production dependency advisories

cargo run -p vetcare-api    # API on :8787 (migrations run on startup; production uses vetcare-admin migrate)
cargo test -p vetcare-api   # Rust tests + ts-rs binding generation; tests/tenancy.rs needs TEST_DATABASE_URL
cargo audit                 # RustSec advisories

# hotel back office
docker compose -f apps/hotel-api/compose.yml up -d   # local PostgreSQL 18
cargo run -p groundwork-hotel-api                    # Hotel API on :8788 (runs migrations)
cargo test -p groundwork-hotel-api                   # unit tests + ts-rs; tests/http.rs needs TEST_DATABASE_URL
pnpm --filter @groundwork/hotel dev                  # Hotel UI on http://127.0.0.1:1421
```

`apps/api/README.md` documents the VetCare API and `apps/hotel-api/README.md`
the hotel API (environment variables, endpoints, rules, tests). The hotel
domain glossary is [`apps/hotel/CONTEXT.md`](apps/hotel/CONTEXT.md).

`docs/DEPLOYMENT.md` covers the production Compose stacks, Cloudflare Tunnel
and R2 setup, backups and the restore runbook. `docs/TOOLING.md` explains the
frontend/Rust toolchain and scanners, and `docs/SECURITY.md` records the
security controls and review.

## Docs

| Document | Read it for |
|---|---|
| [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md) | Illustrated user guide with every product page and use case |
| [`docs/PLAN.md`](docs/PLAN.md) | The active roadmap and what is in this build |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Production deployment, backups and restore runbook |
| [`docs/GO-LIVE.md`](docs/GO-LIVE.md) | Phase 5 staging pilot, restore drill and promotion checklist |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Threat model, controls and security review findings |
| [`docs/TOOLING.md`](docs/TOOLING.md) | Frontend, Rust and security tooling (including Knip and Semgrep) |
| [`docs/HISTORY.md`](docs/HISTORY.md) | Frozen history of earlier platform work |
| [`CONTEXT.md`](CONTEXT.md) | Domain language |
| [`AGENT.md`](AGENT.md) | Rules for agents and contributors |
| [`docs/decisions/`](docs/decisions/) | ADRs that bind the code |
| [`docs/README.md`](docs/README.md) | The map of all documentation |

## License

[MIT](LICENSE) — free to use, modify and build on.
