# VetCare Plan

> **Status:** Active · **Updated:** Dec 29, 2026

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
- **Phase 5 — Clinic validation & hardening**
  - Shadow-mode pilot, simulated Wi-Fi cutouts and mid-upload drops,
    export/backup portability.

## Production cloud deployment

Decisions: ADR-0047 (tenancy and device auth), ADR-0048 (cloud topology and
environments), ADR-0049 (web sync, Visit lifecycle and go-live scope).

- **Phase 0 — Decisions and toolchain** (done)
  - ADRs 0047–0049 recorded; Rust toolchain pinned in `rust-toolchain.toml`;
    plan and domain glossary updated.
- **Phase 1 — Tenancy and API hardening** (done)
  - Migration 0002: `clinics`, `devices` (hashed tokens, revocation),
    `clinic_id` on every table, and a server change-log sequence for pull.
  - Device enrolment, listing and revocation endpoints; Bearer middleware;
    all queries scoped to the calling clinic (cross-clinic ids = not found).
  - Production config refuses dev defaults; explicit CORS allowlist; request
    size limits; `/healthz` (liveness) and `/readyz` (database); graceful
    SIGTERM; rate limits on enrolment/auth failures.
  - Media presign/confirm scoped to the clinic; confirm verifies the object
    with HEAD and records the verified byte size.
  - Operator admin CLI (`create-clinic`, `rotate-enrolment-token`,
    `list-devices`, `migrate`, `sweep-pending-media`), audit events, and
    PostgreSQL integration tests (`apps/api/tests/tenancy.rs`).
- **Phase 2 — Packaging and hosting** (done)
  - API Dockerfile; Compose projects `vetcare-staging` and `vetcare-prod` on
    one VPS, each with its own API, PostgreSQL and network.
  - Cloudflare Tunnel ingress (no open inbound ports), DNS, per-environment
    R2 buckets, scheduled encrypted `pg_dump` backups to R2 and a restore
    runbook.
  - CI: PostgreSQL service for API tests and image build.
- **Phase 3 — Web sync and Visit lifecycle**
  - Align web Owner/Patient/Visit/Attachment shapes with the API schema
    (owner address, MRN, microchip, allergies, diagnoses, visit
    status/finalizedAt, optional visit link on attachments).
  - Replace the whole-document web transport with entity-staged outbox sync
    over `/v1/sync/push` and sequence-cursor `/v1/sync/pull`.
  - Finalized Visit lock plus append-only Amendment flow in the web UI; Draft
    visits keep saving continuously.
  - Attachments upload through presigned R2 PUT and verified confirm.
- **Phase 4 — Client auth**
  - Enrolment flow and secure device-token storage on web and mobile; API
    base URL per environment; `401` returns to reconnect.
- **Phase 5 — Go-live validation**
  - Staging pilot with the clinical core only; restore drill, Wi-Fi cutout and
    mid-upload drop tests, backup verification, logs/alerts.
  - Promote the same image tag from staging to production.

### Go-live scope

- **On the server:** Owners, Patients, Visits (with sections, treatments,
  prescriptions, amendments) and Attachments.
- **Local-only for now:** Appointments, audit events, pharmacy/billing
  (catalog, stock ledger, dispensing, sales, payments), and RBAC/user accounts.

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

1. Phase 3: web entity staging plus Amendment dialog and attachment viewer;
   presigned R2 uploads from the web UI.
2. OPFS SQLite adapter for the web behind the existing interface.
3. Phase 4: enrolment flow, secure device-token storage and 401 reconnect.
4. Background upload task and push notifications on mobile.
5. Phase 5: staging pilot, restore drill, Wi-Fi cutout and mid-upload drop
   tests, then promote the same image tag to production.
