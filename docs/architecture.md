# Architecture

Single app: `apps/clinic` — a local-first Tauri 2 desktop/mobile shell
(React + TypeScript UI, Rust local backend). The scope is the **P0
validation build**: Patients, Visits (the clinical encounter), Appointments,
and Settings. The Go sidecar and cloud-server modules were removed in the
scope reset; the cloud tier (Rust + Axum + PostgreSQL, transactional-outbox
sync) is a planned future layer — the local database is the operational
database, never a cache of the cloud.

```
React UI (src/features — patients, visits, appointments, settings; app shell in src/app/layouts)
   |
   v
Store (src/app/store/store.tsx — reducer owns every invariant; debounced
   |    save with honest status: saving / saved at time / failed; a page
   |    hide flushes the pending write so drafts are recoverable)
   |
   +---> document: shared/api/persistence.ts
   |         +---> Tauri desktop/mobile: invoke() -> Rust commands
   |         |         (src-tauri/src/clinic.rs -> SQLite clinic_state, WAL)
   |         +---> Web: localStorage
   |
   +---> attachment bytes: shared/api/photos.ts
             +---> Tauri: invoke() -> Rust photo_* commands
             |         (src-tauri/src/photos.rs -> <app data>/photos/ files)
             +---> Web: IndexedDB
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
- Document shape has one home: `fixtures/clinic-document.json`. The guards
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
  `shared/api/persistence.ts` and `shared/api/photos.ts` are the only
  transport-aware modules.
- Schema: migrations are append-only under `src-tauri/migrations/` and
  registered explicitly in `src-tauri/src/db.rs`. 0001–0005 are history
  (0003 introduced the document store); 0006 dropped the retired normalized
  tables, leaving `clinic_state` + `schema_migrations`.

## Migration history

- 0001: initial normalized schema (owners/pets/visits/…) — superseded.
- 0002: drops 0001 tables, creates VetDesk model — superseded by 0003.
- 0003: `clinic_state` document store (current persistence).
- 0004: `sync_meta` pull cursor (sidecar — module retired).
- 0005: drops the unused 0002 VetDesk tables.
- 0006: P0 scope reset — drops the remaining 0001-era tables and `sync_meta`;
  the document in `clinic_state` is the only store.
