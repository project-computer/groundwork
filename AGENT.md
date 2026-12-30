# AGENT.md — repo standard for agents (and humans)

You are working in the Groundwork repo: a local-first foundation for
small-business software. Its first application is **VetCare**, a veterinary
clinic app; its second is the **hotel back office** (ADR-0047). Everything is
one pnpm + Turborepo TypeScript workspace plus Rust APIs.

Read this file before writing code. Where a rule points to a canonical source,
the source wins.

## Architecture at a glance

| Path | Purpose |
|---|---|
| `apps/web` | Clinic web/desktop UI (the restored pre-migration React app) — React + Vite + Tailwind |
| `apps/mobile` | Mobile companion — Expo Router, camera, voice notes, upload queue |
| `apps/api` | Rust API — Axum + SQLx (PostgreSQL) + S3-compatible media storage |
| `apps/hotel` | Hotel back-office UI — React + Vite + Tailwind + Lingui (EN/TH), shares design tokens |
| `apps/hotel-api` | Hotel API — Axum + SQLx (PostgreSQL): rooms, room types, guests, bookings, settings |
| `crates/api-common` | Shared Rust HTTP plumbing (`groundwork-api-common`): error envelope, extractors, CORS allowlist, security headers, timeout |
| `packages/sync-engine` | Shared sync wire types (`EntityType`, `Mutation`, `OutboxRow`) |
| `packages/api-client` | Typed HTTP client; wire types generated from Rust with ts-rs |
| `packages/hotel-api-client` | Typed hotel HTTP client; wire types generated from the hotel API with ts-rs |

Hotel domain vocabulary is in `apps/hotel/CONTEXT.md`; the VetCare vocabulary
below is the repo-wide default.

## Non-negotiables

1. **Use the domain vocabulary** from `CONTEXT.md` — `Patient` (never pet),
   `Owner` (never client), `Visit` (never appointment/consultation),
   `Appointment`, `Attachment`, `MRN`, … in code, comments, tests and docs.
   Synonyms are bugs. (The PostgreSQL table named `clients` is the historic
   persistence name for Owners; the API and UI speak Owner.)
2. **All functions are arrow function expressions** assigned to `const` in
   TypeScript/JavaScript — never `function` declarations. Named exports only;
   the exceptions are framework-required defaults (Expo Router screens, Vite
   config). Full rules: `.agents/skills/code-standard/SKILL.md`.
3. **Local-first truthfulness.** A clinical edit is committed to local storage
   first (entity + outbox row in one transaction). The UI may say "Saved on
   device" immediately, and may say "Synced to clinic" only after the server
   acknowledged every pending mutation. Never flip the pill optimistically.
4. **Idempotency everywhere.** Every mutation and attachment carries a
   client-generated UUID. Retries after a dropped connection must never create
   duplicate prescriptions, treatments or photos.
5. **One write path.** Clinic UI: UI → store reducer → persistence.
   Sync surfaces: UI → sync provider/outbox (`apps/web/src/shared/api/sync.ts`)
   → API transport. Views never talk to IndexedDB, SQLite or the API
   transport directly.
6. **The server owns lifecycle locks.** A finalized Visit rejects edits with
   `VISIT_LOCKED`; corrections go through append-only amendments. The client
   surfaces that conflict, it never silently drops text.
7. **Migrations are append-only** under `apps/api/migrations/`. Never rewrite an
   applied migration; add the next numbered SQL file. SQLx applies them on API
   startup.
8. **Rust types are the API contract.** TS wire types live in
   `packages/api-client/src/generated/` and are produced by ts-rs
   (`cargo test -p vetcare-api`). Never hand-edit generated files; change the
   Rust type and regenerate.
9. **Tests go through the interface:**
   - Pure logic: `packages/*/src/__tests__/*.test.ts`
   - Web components: beside the feature as `*.test.tsx`
   - Rust: unit tests in-module; integration tests in `apps/api/tests/`
   - Mobile: `pnpm --filter @vetcare/mobile typecheck` is the floor until the
     Jest harness lands.

## Commands

`pnpm` and `cargo` are the two task surfaces; Turbo fans tasks out to the apps.

```bash
pnpm install         # once
pnpm dev             # web + mobile dev servers through turbo
pnpm build           # web production build
pnpm test            # vitest across packages and web
pnpm typecheck       # tsc --noEmit everywhere
pnpm lint            # tsc-based lint across the workspace
pnpm knip            # unused files, exports and dependencies (knip.json)

cargo run -p vetcare-api    # API on :8787 (runs migrations)
cargo test -p vetcare-api   # Rust tests + ts-rs binding generation
cargo clippy -p vetcare-api --all-targets -- -D warnings

cargo run -p groundwork-hotel-api    # Hotel API on :8788 (runs migrations)
cargo test -p groundwork-hotel-api   # Hotel Rust tests + ts-rs; tests/http.rs needs TEST_DATABASE_URL
cargo clippy -p groundwork-hotel-api --all-targets -- -D warnings
pnpm --filter @groundwork/hotel dev  # Hotel UI on http://127.0.0.1:1421 (needs the hotel API)
```

The API needs PostgreSQL (`DATABASE_URL`) and an S3-compatible bucket for
presigned media uploads; see `apps/api/README.md`. Browser persistence uses
IndexedDB plus localStorage for the sync outbox; the mobile companion keeps
its media upload queue in expo-sqlite.

## Tooling

- **Frontend / TypeScript:** pnpm + Turbo, TypeScript (`tsc --noEmit`),
  oxlint, Vitest (jsdom; `@vitest/browser` + Playwright in `apps/web`),
  Playwright page/e2e tests, Lingui (`i18n:extract` / `i18n:compile`) and
  knip at the repo root (`pnpm knip`) for unused files, exports and
  dependencies.
- **Backend / Rust:** rustfmt (`cargo fmt --all --check`), clippy
  (`cargo clippy --workspace --all-targets -- -D warnings`),
  `cargo test --workspace` (the hotel HTTP test needs `TEST_DATABASE_URL`),
  and `cargo audit` for dependency advisories (run before a release).
- **Security scanning:** Semgrep runs in CI from the pinned
  `semgrep/semgrep:1.189.0` container (`semgrep.yml` plus `p/default`,
  `p/security-audit`, `p/secrets`, `p/typescript`, `p/rust`, `p/react`,
  `p/github-actions`, `--error`). Run it locally with the same `docker run` command from
  `.github/workflows/ci.yml` against a clean export/copy of the repo:
  semgrep 1.189's target enumeration descends into ignored `node_modules/`
  and `target/` and stalls on them.
- **Dependency updates:** `pnpm update -r --latest` and `cargo update`, then
  re-run the checks above plus `pnpm audit`, `cargo audit` and Semgrep.
  `pnpm-workspace.yaml` enables `trustPolicy: no-downgrade` and
  `blockExoticSubdeps: true`; the 7-day `minimumReleaseAge` cooldown is
  deferred until the 0.4.2 latest-release upgrade ages past it.

## Docs discipline

- `CONTEXT.md` is the domain language (VetCare); `apps/hotel/CONTEXT.md` is the
  hotel back-office domain language. Keep both current when concepts change.
- Hotel data lives in PostgreSQL behind `apps/hotel-api`; the hotel UI reads
  and writes only through `apps/hotel/src/app/api/api-provider.tsx`.
- `docs/decisions/` is the **single, append-only** ADR series. New decisions
  append a new number; never edit or renumber old ADRs.
- `docs/PLAN.md` is the one active plan; `docs/HISTORY.md` is frozen and is
  **never** updated to match later code.
- `docs/README.md` is the map of all documentation.

## Commits

Conventional commits with a scope: `type(scope): summary` — types in use:
`feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `build`. Scope is an area,
not a ticket: `sync`, `visits`, `media`, `web`, `mobile`, `api`. Example:
`feat(sync): reject finalized-visit mutations with VISIT_LOCKED`.
