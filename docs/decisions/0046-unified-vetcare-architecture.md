# 0046: Unified VetCare architecture (pnpm/Turbo monorepo, Expo mobile, Rust Axum API)

**Date:** 2026-12-19 · **Status:** active

## Context

The repository had grown separate native shells (Tauri desktop, Compose
Android, SwiftUI iOS, a shared Rust core and a document-sync server) plus a
Make-based polyglot task surface. The clinic product needs one smaller system:
a web/desktop UI, a capture-focused mobile companion, a shared offline sync
core, and one deployable API.

## Decision

Adopt the unified architecture:

- One pnpm + Turborepo workspace with `apps/web`, `apps/mobile`, `apps/api`
  and `packages/domain`, `packages/sync-engine`, `packages/api-client`.
- The web app is React + Vite + Tailwind. The mobile app is Expo Router.
- The API is Rust (Axum + SQLx) over PostgreSQL, with S3-compatible presigned
  media uploads. PostgreSQL tables are the server source of truth; each client
  keeps a local database and an idempotent outbox.
- Wire types are generated from Rust with ts-rs into
  `packages/api-client/src/generated/` and are never hand-edited.
- Visits have a server-enforced lifecycle: Draft → Finalized; post-finalization
  corrections are append-only amendments, and stale edits are rejected with
  `VISIT_LOCKED`.

## Supersedes

- 0001 (Tauri 2 local-first app), 0002 (single app, no workspace packages),
  0003 (SQLite behind Tauri commands), 0012 (clinic document as source of
  truth), 0032 (whole-document sync), 0034/0035/0036 (native shells on a shared
  Rust core), 0038 (Make, no Nx-style orchestrator), 0039 (shared packages
  extraction), 0042 (local DB & sync), 0045 (attachment bytes by content hash).

Kept: 0005 (money/time), 0007 (append-only migrations), 0008 (UI primitives),
0013 (appointment clashes), 0015 (rejection channel), 0016 (Owner is
first-class), 0031 (pharmacy ledger).

## Consequences

- Root JS workspace files exist; Make is retired as the root task surface.
- Native Android/iOS shells, the Rust core crates and the old sync server are
  deleted (recoverable in git history).
- Clinic data can be exported/backed up, but the deployment story now centers
  on the API binary plus PostgreSQL and object storage.
- Browser storage starts on IndexedDB behind `StorageAdapter`; an OPFS SQLite
  VFS can replace it without touching the UI or sync engine.
