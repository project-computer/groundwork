---
name: repo-structure
description: VetCare repo architecture rules — where code belongs, the UI → store → persistence → adapter layering, clinic-document and sync invariants, migration sync rules, and test placement. Use when adding, moving, or reviewing files in this repo; changing migrations, sync entities, the store, or persistence; deciding where new code belongs; or when oxlint complains about restricted imports.
---

# Repo Structure — VetCare

Read this before adding a file, and follow it when reviewing structure.
Domain vocabulary lives in `CONTEXT.md`; folder details in
[REFERENCE.md](REFERENCE.md).

## Layering — one direction only

```
src/features/** · src/components/** · src/app/**     (UI)
        │  may import only: @/lib/vet/store, @/lib/vet/types,
        │  @/lib/vet/format, @/lib/vet/schedule, @/lib/i18n, and the
        │  components/patterns primitives
        ▼
src/lib/vet/store.tsx                                 (domain + orchestration)
        │  document I/O only through ↓            attachment bytes through ↓
        ▼                                          ▼
src/lib/vet/persistence.ts                       src/lib/vet/photos.ts
        │  interface: loadState · saveState        │  putPhoto · loadPhotoUrl
        │  owns: isClinicState · parseClinicState  │  · deletePhoto
        ├── Rust invoke()  (desktop)               ├── Rust photo_* commands
        └── localStorage    (web)                  └── IndexedDB      (web)
```

- **UI never imports** `@tauri-apps/*`, `@/lib/vet/persistence`,
  `@/lib/vet/photos`, or `@/lib/platform`. **store.tsx never imports**
  `@tauri-apps/*` or `@/lib/platform` either — both enforced by
  `no-restricted-imports` overrides in `.oxlintrc.json`; only
  `persistence.ts` and `photos.ts` may touch transports.
- **All mutations go through the store reducer.** No component writes state,
  SQL, or HTTP directly.
- `commit` writes the record and its audit event in one state transition —
  never split those writes. (Encounter section edits are the documented
  exception: no per-keystroke audit entries — `visit.start` is the recorded
  event for the encounter; appointment status changes commit their own.)

## The clinic document

- Persistence is **one JSON document** in SQLite `clinic_state` (ADR 0012),
  typed by `src/lib/vet/types.ts`. There is no per-table CRUD layer.
- Document shape has **one home**: `fixtures/clinic-document.json`, mirrored
  by `CLINIC_STATE_COLLECTIONS` in `types.ts`. Two guards enforce it —
  `isClinicState` (TS), `validate_state` (Rust) — and conformance tests pin
  both to the fixture, so a key added in one language without the other
  fails CI.
- Foreign payloads (storage) go through `parseClinicState`: missing
  collections are backfilled (legacy documents keep loading), a collection
  that is present but not an array is rejected.
- Attachment bytes live **beside** the document, never in it: files under
  the app data dir's `photos/` (desktop) or IndexedDB (web); the document
  carries metadata only (`Attachment` in types.ts).

## Migrations

- Append new versions under `src-tauri/migrations/` (`00NN_*.sql`); don't
  rewrite applied ones. Register every migration in the `MIGRATIONS` list in
  `src-tauri/src/db.rs`.
- Update `docs/architecture.md` migration history and `docs/data-model.md`.

## Invariants belong in the reducer

New business rules (stock floors, refund headroom, RBAC, transitions) go in
the reducer, not in a disabled button. If two places compute the same rule,
one of them is a bug waiting to happen. Use `CONTEXT.md` terms, not synonyms
(Patient, Owner, Visit, Vaccination, InventoryItem, InventoryLot…).

When the reducer refuses an action it records why — `session.lastRejection`
with a stable `code` (ADR-0015) — and `commit` clears it on the next
success. Never add a new silent `return store` guard. The UI renders it via
`shell/rejection-banner.tsx`; enforcement is never duplicated in components —
disabled buttons are presentation only. The UI renders it via
`shell/rejection-banner.tsx` and derives dialogs from it; enforcement is
never duplicated in components — disabled buttons are presentation only.


## UI primitives — one shell per shape

Dialogs, tables and panels go through `components/patterns/`:

- `Modal` (`modal.tsx`) owns the backdrop, Escape, heading, close button and
  the accessible name. Dialogs describe content only.
- `DataTable` (`data-table.tsx`) owns `records-table` / `table-head` /
  `empty-state`; `columns` and `isEmpty`/`empty` replace the hand-rolled
  markup. Per-table grid templates live in the stylesheets, keyed by
  the `className` you pass (`patients-table`, `visits-table`, …).
- `Field`/`Panel`/`Pill`/`PageHeader` (`fields.tsx`) own the form and panel
  shells; feature styles go in `src/styles/features.css` against the token
  variables — never redefine tokens (`base.css` is the color/font source and
  may be owned by a parallel design migration).

Keep the existing class hooks (`.modal-backdrop`, `.modal`, `.form-heading`,
`.table-row`, `.pill`) — stylesheets and query-based tests target them.
Don't add a new one-off dialog or table wrapper; extend the primitive.

## Tests — through the interface

| Area | Location |
|---|---|
| Pure logic | `src/lib/vet/__tests__/*.test.ts` (plain Node) |
| Components | `<feature\|component>/__tests__/*.component.test.tsx` |
| Visual | `<folder>/__componentTests__/*.screenshot.test.tsx` (Vitest browser; `__screenshots__/` baselines beside them) |
| Pages | `apps/clinic/e2e/pages/` (Playwright) |
| Rust | `src-tauri/tests/` |

Prefer the real reducer and real adapters; mock only what leaves the process.
A test that needs many mocks is a signal the seam is in the wrong place.

## Style gate

- Functions are arrow function expressions — see the `code-standard` skill.
- Root tasks live in the Makefile (`make lint-ts` = oxlint + knip); CI
  calls make targets. pnpm is for JS inside `apps/clinic` only — the repo
  root has no package.json, lockfile, or workspace file.
- `pnpm -C apps/clinic lint:strict` = oxlint `--deny-warnings`; use it when
  cleaning a file so warnings don't accumulate.

## Pre-flight checklist

- [ ] New code sits in the folder named by [REFERENCE.md](REFERENCE.md)
- [ ] New Views live in `features/vet/<view>/` — one folder per View; the
      View's parts live beside `index.tsx` (dialogs, panels, feature utils
      in `<view>/components/` when the folder grows), `index.tsx` exports
      only the View, tests live in `<view>/__tests__/` (component) and
      `<view>/__componentTests__/` (screenshot)
- [ ] No UI import reaches past the store (oxlint enforces)
- [ ] New migration is append-only and registered in `db.rs`
- [ ] Document shape updated in **all** copies: types.ts, the fixture,
      Rust `validate_state` (tests pin them together)
- [ ] New invariant lives in the reducer, not the UI
- [ ] Dialogs/tables/panels use `Modal`/`DataTable`/`fields.tsx` primitives, not new markup
- [ ] Test placed per the table above; `make lint-ts` passes
