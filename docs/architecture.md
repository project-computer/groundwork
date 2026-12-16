# Architecture

Two Rust-backed apps share one repository and one document shape:
`apps/desktop` is the web PWA (React + TypeScript UI;
its storage lives in the shared core model, ADR-0034), and `server/` is the
optional authoritative sync service (Axum over SQLite, or PostgreSQL
for a shared self-hosted server). The local database stays the
operational database: the app works with no server, and sync only
shares the same whole document between devices. Native apps per
platform on the shared core are planned in
[`platforms.md`](platforms.md) (ADR-0034).

```
React UI (src/features — patients, visits, appointments, pharmacy, settings; app shell in src/app/layouts)
   |
   v
Store (src/app/store/store.tsx — reducer owns every invariant; debounced
   |    save with honest status: saving / saved at time / failed; a page
   |    hide flushes the pending write so drafts are recoverable)
   |
   +---> document: shared/api/persistence.ts
   |         +---> Tauri desktop/mobile: invoke() -> Rust commands
   |         |         (crates/vetcare/storage/src/clinic.rs -> SQLite clinic_state, WAL)
   |         +---> Web: IndexedDB (the legacy localStorage key is migrated once)
   |
   +---> attachment bytes: shared/api/photos.ts
   |         +---> Tauri: invoke() -> Rust photo_* commands
   |         |         (crates/vetcare/storage/src/photos.rs -> <app data>/photos/ files)
   |         +---> Web: IndexedDB
   |
   +---> backup / restore / snapshots: shared/api/backup.ts
   |         +---> Tauri: invoke() -> Rust backup_* commands
   |         |         (crates/vetcare/storage/src/backup.rs -> one ZIP: clinic + pharmacy documents + photos)
   |         +---> Web: the same ZIP built with fflate, photos in IndexedDB
   |
   +---> sync: shared/api/sync.ts (whole document, never a partial merge)
             +---> server/ (Axum): versioned authoritative copies,
                       revisions, device tokens (SQLite; PostgreSQL for a
                       shared self-hosted server; ADR-0034 — the one Rust
                       backend)
             +---> device bookkeeping in localStorage: device id, server
                       version, unsynced flag
```

## Rules

- UI components import from `@/app/store/store` and `@/shared/domain/types` only —
  never `invoke`, never SQL, never the persistence/photos seams directly.
- All mutations go through the reducer; each commit writes the record and
  its audit event in one state transition. Encounter section edits are the
  documented exception (no per-keystroke audit entries).
- The clinic document is a single JSON blob in `clinic_state`; the encounter
  sections (CC, Hx, PE vitals, assessment, TX rows, RX rows, plan) live
  inside each Visit. Attachment *metadata* lives in the document; the bytes
  live beside it (files / IndexedDB) keyed by attachment id.
- Document shape has one home: `contracts/fixtures/clinic-document.json`. The guards
  `isClinicState` (TS) and `validate_state` (Rust) are pinned to it by
  tests — add a collection to `CLINIC_STATE_COLLECTIONS`, the fixture and
  the Rust list in the same change or CI fails.
- The visit lifecycle is reducer-enforced: encounters stay editable
  (corrections happen in place); discarding a visit removes it and sends a
  linked in-consult appointment back to the waiting queue. Appointment
  completion is an explicit day-board action, never a side effect of the
  record.
- Appointment conflicts (same veterinarian, overlapping time, active
  statuses) are surfaced as a warning the user must acknowledge — a clash is
  only saved once explicitly overridden. An empty veterinarian name never
  conflicts.
- `src/shared/lib/platform/` detects Tauri vs browser (`isTauri`);
  `shared/api/persistence.ts`, `shared/api/photos.ts`,
  `shared/api/backup.ts` and `shared/api/sync.ts` are the only
  transport-aware modules.
- Backup and restore are one audited reducer transition (`restore`): the
  file is verified (hashes, document guards, version) before anything is
  replaced, and the desktop keeps the replaced data as a rollback backup.
  A backup carries both documents (v2); a v1 clinic-only backup restores
  the clinic document and leaves the pharmacy document untouched.
  Daily snapshots are taken at startup (last seven kept) and a corrupt
  database is moved aside, never deleted, so the clinic is never locked out.
- Import is one audited reducer transition per file: the reducer owns
  owner matching, patient dedupe and MRN sequencing, so a crash can
  never leave a half-imported clinic (parsing lives in
  `src/shared/lib/import/`; vocabulary in `CONTEXT.md`).
- Schema: migrations are append-only under `crates/vetcare/storage/migrations/` and
  registered explicitly in `crates/vetcare/storage/src/db.rs`. 0001–0005 are history
  (0003 introduced the document store); 0006 dropped the retired normalized
  tables, leaving `clinic_state` + `schema_migrations`. The connection is
  opened with WAL and `synchronous=FULL` for durability.
- Pharmacy records live in their own document (`pharmacy_state`, migration
  0007), synced as a separate tenant with the same protocol: stock is the sum
  of append-only movements per Batch, money is integer minor units, and every
  sale, dispensing and refund is a reducer transition with its audit event.
  A dispensing and a sale are separate records; billing a dispensing is
  guarded so it can happen once.
- Sync is whole-document, never a merge: a device pushes only against the
  server version it last matched, retries are idempotent by content
  fingerprint, and a stale push becomes a visible conflict the user resolves
  (keep this device / use the other device). Device tokens scope a device to
  its clinic; the sync server never accepts another clinic's id from a device.
- The web build is an installable PWA (`apps/desktop/pwa.config.ts` emits
  `sw.js`): the shell is precached, `/api/` and `/v1/` are never cached, and
  one tab writes at a time (Web Locks; a second tab is read-only).
- `server/` is the one sync backend (Axum over SQLite or PostgreSQL).
  The Cloudflare Worker port that duplicated it was removed undeployed
  (ADR-0034 supersedes ADR-0033); a hosted deployment is this same Rust
  binary. The native-platforms layout (shared `crates/vetcare/`, `apps/<platform>/`)
  is planned in [`platforms.md`](platforms.md).
  A push body is capped well above what a growing document needs
  (`SYNC_MAX_BODY_BYTES`, default 64 MiB): the document grows monotonically
  (append-only audit, stock ledger), and crossing the cap would strand a
  clinic out of sync — and with it every shared stock and money action.

## Tracing one change (booking an appointment)

Every mutation follows this shape:

1. **UI dispatches** `{ type: 'bookAppointment', appointment }` — it
   never writes state itself.
2. **Reducer validates.** If the patient no longer exists it records
   `session.lastRejection` with a stable code (ADR-0015) and the
   banner explains it. The reducer is the bouncer; buttons are decor.
3. **Reducer commits.** Record change + audit event land in the same
   transition, so record and history can never disagree.
4. **Save effect persists.** The provider debounces the change and
   saves through the persistence seam only.
5. **UI re-renders** from the new store value.

## Migration history

- 0001: initial normalized schema (owners/pets/visits/…) — superseded.
- 0002: drops 0001 tables, creates VetDesk model — superseded by 0003.
- 0003: `clinic_state` document store (current persistence).
- 0004: `sync_meta` pull cursor (sidecar — module retired).
- 0005: drops the unused 0002 VetDesk tables.
- 0006: P0 scope reset — drops the remaining 0001-era tables and `sync_meta`;
  the document in `clinic_state` is the only store.
