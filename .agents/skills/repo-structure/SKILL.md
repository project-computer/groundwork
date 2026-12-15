---
name: repo-structure
description: VetCare repo architecture rules — where code belongs, the UI → store → persistence → adapter layering, clinic-document invariants, migration rules, and test placement. Use when adding, moving, or reviewing files in this repo; changing migrations, the store, or persistence; deciding where new code belongs; or when oxlint complains about restricted imports.
---

# Repo Structure — VetCare

Read this before adding a file; follow it when reviewing structure. Domain
vocabulary lives in `CONTEXT.md`, folder details in [REFERENCE.md](REFERENCE.md).

## Layering — one direction only

```
src/features/** · src/shared/ui/** · src/app/layouts/**      (UI)
        │  may import only: @/app/store/store, @/shared/domain/types,
        │  @/shared/lib/{format,schedule,i18n}, @/shared/ui/patterns
        ▼
src/app/store/store.tsx                              (domain + orchestration)
        │  document I/O only through ↓            attachment bytes through ↓
        ▼                                          ▼
src/shared/api/persistence.ts                 src/shared/api/photos.ts
        │  interface: loadState · saveState        │  putPhoto · loadPhotoUrl
        │  owns: isClinicState · parseClinicState  │  · deletePhoto
        ├── Rust invoke()  (desktop)               ├── Rust photo_* commands
        └── IndexedDB      (web)                  └── IndexedDB      (web)

src/shared/api/backup.ts  (third transport seam: backup · restore · snapshots)
        ├── Rust backup_* commands (ZIP of document + photos)
        └── fflate ZIP + IndexedDB (web)
```

Imports point one way: a layer may know the layer below it, never the one
above. That is what keeps the UI swappable and the adapters testable.

- **UI never imports** `@tauri-apps/*`, `@/shared/api/persistence`,
  `@/shared/api/photos`, or `@/shared/lib/platform`; **store.tsx never
  imports** `@tauri-apps/*` or `@/shared/lib/platform` either. Both are
  enforced by `no-restricted-imports` overrides in `.oxlintrc.json`; only
  `persistence.ts` and `photos.ts` may touch transports.
- **All mutations go through the store reducer.** No component writes state,
  SQL, or HTTP directly.
- `commit` writes the record and its audit event in one state transition.
  Encounter section edits are the documented exception (no per-keystroke
  audit entries; `visit.start` records the encounter), and appointment
  status changes commit their own.

## The clinic document

- Persistence is **one JSON document** in SQLite `clinic_state` (ADR 0012),
  typed by `src/shared/domain/types.ts`. There is no per-table CRUD layer.
- The document shape has **one home**: `contracts/fixtures/clinic-document.json`. Its
  top-level arrays are the collection list, and every guard derives it from
  there: `isClinicState` (TS, pinned to the fixture's exact key set by a
  test), `validate_state` (Rust) and the sync server's validator (both
  `include_str!` the fixture). A collection added to the fixture and
  `types.ts` needs no other edits; one missing anywhere fails CI.
- Foreign payloads go through `parseClinicState`: missing collections are
  backfilled (legacy documents keep loading); a collection that is present
  but not an array is rejected.
- Attachment bytes live **beside** the document, never in it: `photos/` in
  the app data dir (desktop) or IndexedDB (web); the document carries
  metadata only (`Attachment` in types.ts).

## Migrations

- Append new versions under `crates/vetcare/storage/migrations/` (`00NN_*.sql`); never
  rewrite applied ones. Register each in the `MIGRATIONS` list in
  `crates/vetcare/storage/src/db.rs`.
- Update the migration history in `docs/architecture.md` and `docs/data-model.md`.

## Invariants belong in the reducer

New business rules (MRN sequencing, appointment transitions, attachment
dedupe, visit discard) go in the reducer, not in a disabled button: two
places computing one rule is a bug waiting to happen. Use `CONTEXT.md` terms,
not synonyms (Patient, Owner, Visit, Appointment, Attachment…). Retired terms
(`Vaccination`, `InventoryItem`, `StockMovement`, `StaffUser`…) are reserved
for later layers — don't repurpose them.

When the reducer refuses an action it records why: `session.lastRejection`
with a stable `code` (ADR-0015), cleared by `commit` on the next success.
Never add a silent `return store` guard. The UI renders it via
`app/layouts/rejection-banner.tsx` and derives dialogs from it; enforcement is
never duplicated in components — disabled buttons are presentation only.

## UI primitives — one shell per shape

Dialogs, tables and panels go through `shared/ui/patterns/`:

- `Modal` (`modal.tsx`) owns the backdrop, Escape, heading, close button and
  accessible name; dialogs describe content only.
- `DataTable` (`data-table.tsx`) owns `records-table` / `table-head` /
  `empty-state`; `columns` and `isEmpty`/`empty` replace hand-rolled markup.
  Per-table grid templates live in the stylesheet, keyed by the `className`
  you pass (`patients-table`, `visits-table`, …).
- `Field`/`Panel`/`Pill`/`PageHeader` (`fields.tsx`) own form and panel
  shells. Feature styles go in `src/shared/styles/index.css` against the
  token variables; never redefine tokens (`@theme` there is the color/font
  source and may be owned by a parallel design migration).

Keep the existing class hooks (`.modal-backdrop`, `.modal`, `.form-heading`,
`.table-row`, `.pill`) — stylesheets and query-based tests target them.
Don't add a one-off dialog or table wrapper; extend the primitive.

## Tests — through the interface

| Area | Location |
|---|---|
| Unit (jsdom / Node) | beside the module: `src/**/__tests__/*.test.{ts,tsx}` |
| Components | `<feature\|component>/__tests__/*.component.test.tsx` |
| Visual | `<folder>/__componentTests__/*.screenshot.test.tsx` (Vitest browser; `__screenshots__/` baselines beside them) |
| Pages | `apps/desktop/e2e/pages/` (Playwright) |
| Rust | beside the crate: `crates/vetcare/storage/tests/`, `server/tests/`, inline `#[cfg(test)]` modules |

Prefer the real reducer and real adapters; mock only what leaves the process.
Many mocks are a signal the seam is in the wrong place.

## Style gate

- Functions are arrow function expressions — see the `code-standard` skill.
- Root tasks live in the Makefile (`make lint-ts` = oxlint + knip); CI calls
  make targets. JS packages form the root pnpm workspace (`apps/desktop`,
  `packages/clinic-core`, `packages/design-tokens` per ADR-0039) with the
  lockfile at the repo root; run package commands via `pnpm -C <pkg> …`.
- `pnpm -C apps/desktop lint:strict` (oxlint `--deny-warnings`) is the strict
  gate; run it when cleaning a file so warnings don't accumulate.

## Pre-flight checklist

- [ ] New code sits in the folder named by [REFERENCE.md](REFERENCE.md)
- [ ] New Views live in `src/features/<view>/` — one folder per View; parts
      beside `index.tsx` (dialogs, panels, feature utils in
      `<view>/components/` once it grows); `index.tsx` exports only the View;
      tests in `<view>/__tests__/` (component) and
      `<view>/__componentTests__/` (screenshot)
- [ ] No UI import reaches past the store (oxlint enforces)
- [ ] New migration is append-only and registered in `db.rs`
- [ ] Document shape updated in `types.ts` **and** the fixture (the Rust
      guards derive their collection list from the fixture; tests pin them)
- [ ] New invariant lives in the reducer, not the UI
- [ ] Dialogs/tables/panels use the `Modal`/`DataTable`/`fields.tsx` primitives, not new markup
- [ ] Test placed per the table above; `make lint-ts` passes
- [ ] No throwaway debug scripts (`debug-*.mjs`) or one-off harnesses
      left in the tree
