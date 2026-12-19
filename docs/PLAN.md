# VetCare Plan

> **Status:** Active · **Updated:** Dec 19, 2026

## Goal

A local-first veterinary clinic system that works offline first and syncs when
a connection exists: React/Vite web UI, Expo mobile companion, a shared
TypeScript sync core, and one Rust API (Axum + SQLx + PostgreSQL + S3).

## What this build contains

- **Phase 1 — Foundation & shared contracts**
  - pnpm + Turborepo workspace, `apps/*` and `packages/*`.
  - Rust API with SQLx migrations, typed errors, tracing and health check.
  - ts-rs generation from the Rust wire types into `packages/api-client`.
- **Phase 2 — Local-first sync core**
  - `packages/sync-engine`: `StorageAdapter` boundary, idempotent outbox
    worker with exponential backoff, save-status resolver.
  - API `POST /v1/sync/push` (dedup log + field-level LWW + `VISIT_LOCKED`)
    and `GET /v1/sync/pull` (cursor-based).
  - Web IndexedDB adapter and Expo SQLite media queue.
- **Phase 3 — Desktop visit experience**
  - Patient search/registration, visit encounter (CC, Hx, PE, Assessment,
    Plan), finalization, conflict banner.
- **Phase 4 — Mobile companion & media**
  - Active visits + QR handoff, camera capture (WebP), voice notes, the
    presign → direct upload → confirm retry queue.
- **Phase 5 — Clinic validation & hardening** (next)
  - Shadow-mode pilot, simulated Wi-Fi cutouts and mid-upload drops,
    export/backup portability.

## Deliberate deviations from the original proposal

- **The clinic UI was restored.** At the user's request the pre-migration
  React clinic app is back at `apps/web` (with its shared TS core, locales and
  design assets in `apps/shared`), running on its existing local
  IndexedDB/localStorage store. The new API, mobile companion and sync packages
  remain in place; wiring the restored UI to the outbox is the next
  integration step. See `apps/web/README.md`.
- Browser local storage for the new sync surfaces is IndexedDB behind the
  `StorageAdapter` interface rather than an OPFS SQLite VFS; the boundary is
  identical, so the VFS can be swapped in without touching the UI or sync
  engine.
- The push endpoint returns per-mutation results (including
  `code: "VISIT_LOCKED"`) with HTTP 200 so one locked visit cannot discard the
  rest of a batch; the client maps that code to the amendment flow.
- Registration/finalization are online actions for now; clinical encounter
  edits are the offline-first surface.

## Next steps

1. OPFS SQLite adapter for the web behind the existing interface.
2. Amendment dialog and attachment viewer in the web app.
3. Background upload task and push notifications on mobile.
4. Automated backup/export and the multi-clinic deployment story.
