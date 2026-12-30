# Tooling

What the repo uses, what each tool catches, and how to run it locally. CI runs
the same checks (`.github/workflows/ci.yml`).

## Frontend and TypeScript workspace

| Tool | Role | Command |
|---|---|---|
| **pnpm 12.31.0** | Workspace package manager, lockfile, supply-chain policy checks | `pnpm install --frozen-lockfile` |
| **Turborepo** | Task graph across `apps/*` and `packages/*`; CI runs typecheck, test, build and lint in one `--affected` pass, with `apps/shared/**` and root config as global dependencies | `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` |
| **TypeScript 7.1** (workspace) / **6.0.3** (Expo SDK 59 mobile) | Strict type checking (`tsc --noEmit`); `expo install --check` pins the mobile app to Expo's expected TypeScript | `pnpm typecheck` |
| **oxlint** | Fast linting with the project's arrow-function, React and import rules | `pnpm --filter @vetcare/web lint` |
| **Knip** | Finds unused files, exports, types and dependencies | `pnpm knip` |
| **Vitest (unit)** | Reducers, domain logic, sync/outbox helpers in jsdom | `pnpm --filter @vetcare/web test:unit` |
| **Vitest browser mode + Playwright** | Component and screenshot tests in Chromium | `pnpm --filter @vetcare/web test:component`, `test:screenshot` |
| **Playwright** | Browser page tests, PWA checks, and the scene suites that drive every product page and write the screenshots embedded in `docs/USER-GUIDE.md` | `pnpm --filter @vetcare/web test:pages` (web scenes: `playwright test e2e/pages/scenes.spec.ts`), `test:pwa`, `pnpm --filter @groundwork/hotel test:pages` |
| **Lingui** | Extracts and compiles `en`/`th` catalogs from `<Trans>`/`t` | `pnpm --filter @vetcare/web i18n:extract`, `i18n:compile` |
| **Vite** | Web build | `pnpm --filter @vetcare/web build` |

Playwright browsers must be installed once on a developer machine:
`pnpm --filter @vetcare/web exec playwright install chromium` (the hotel
Playwright package reuses the same browser cache). Web scene tests seed local
clinic/pharmacy documents in `localStorage`; hotel scene tests answer every
`/v1` call from an in-memory fixture in `apps/hotel/e2e/support/hotel-mock.ts`,
so neither suite needs PostgreSQL or a running API.

Knip's configuration is `knip.json` at the repo root; new public exports or
entry points should be added there rather than suppressed one by one.

### Should we use pnpr?

No, not for this repo's current shape. pnpm already keeps a content-addressed
store and metadata cache on disk, so a localhost registry adds a hop without
saving downloads for a single developer. pnpr becomes useful only when several
machines or ephemeral CI runners share one nearby registry (or when publishing
private npm/Cargo/Python/OCI artifacts). If CI cache misses become expensive,
use pnpm's store cache (`actions/setup-node` with `cache: pnpm`) or a remote
build cache first; revisit pnpr if a homelab/office cache is actually needed.

## Rust API

The toolchain is pinned in `rust-toolchain.toml` (Rust 1.101.0).

| Tool | Role | Command |
|---|---|---|
| **rustfmt** | Formatting | `cargo fmt --all --check` |
| **Clippy** | Static analysis, warnings are errors in CI | `cargo clippy -p vetcare-api --all-targets -- -D warnings` |
| **cargo test** | Unit tests + PostgreSQL integration tests (`TEST_DATABASE_URL`) and ts-rs binding export | `cargo test -p vetcare-api` |
| **cargo-audit** | RustSec advisory scan against `Cargo.lock` | `cargo audit` |
| **SQLx migrate** | Migrations are embedded with `sqlx::migrate!` and applied by `vetcare-admin migrate`; no `sqlx-cli` needed | `cargo run -p vetcare-api --bin vetcare-admin -- migrate` |
| **Docker + Compose** | API/backup image builds and per-environment config validation | `docker build -t vetcare-api:test .`; see `docs/DEPLOYMENT.md` |

Useful optional upgrades once the team grows: `cargo-nextest` (faster parallel
test runs; drop-in for `cargo test`), `cargo-deny` (licence/bans/advisory
policy), and `actionlint` for workflow files. They are not required for the
current workspace.

API integration tests need PostgreSQL:

```bash
# any local Postgres; CI uses the postgres:18 service
export TEST_DATABASE_URL=postgres://vetcare:vetcare@127.0.0.1:5432/vetcare_test
cargo test -p vetcare-api
```

## Security scanning

| Check | What it covers | Command |
|---|---|---|
| **Semgrep** (`semgrep.yml` + registry packs) | Custom rules for dynamic SQL in Rust, `unsafe`, XSS sinks (`dangerouslySetInnerHTML`, `innerHTML`, `eval`/`Function`), hardcoded credentials, plus `p/default`, `p/security-audit`, `p/secrets`, `p/typescript`, `p/rust`, `p/react`, `p/github-actions` | CI job runs the digest-pinned `semgrep/semgrep:1.189.0` image with `--error --metrics=off`; see `.github/workflows/ci.yml` |
| **pnpm audit** | Production dependency advisories | `pnpm audit --prod --audit-level high` |
| **cargo-audit** | RustSec advisories | `cargo audit` |

The Semgrep job runs in the digest-pinned `semgrep/semgrep:1.189.0` container
because the CLI's target enumeration can descend into ignored `node_modules/`
and `target/` directories in this repo and stall. Run it locally with the
`docker run` command from CI against a clean export/copy of the repo (or rely
on CI).

CI runs all three scans plus affected typecheck, lint, unit tests and
production builds, Knip, Rust fmt/clippy/tests for both APIs and
`groundwork-api-common`, and image builds. Findings from `docs/SECURITY.md` are
fixed; treat new findings as build failures rather than suppressing them.
