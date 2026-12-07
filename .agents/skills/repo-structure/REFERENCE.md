# Repo Structure Reference — VetCare

## Where code lives

```
apps/clinic/                  Tauri 2 + React + TS desktop app
├── src/
│   ├── app/                    App.tsx (root) + error-boundary.tsx — composition
│   ├── components/
│   │   ├── ui/                low-level primitives (button, input, switch, …)
│   │   └── patterns/          clinic shells + fields: modal.tsx (the one
│   │                         dialog shell), data-table.tsx (DataTable),
│   │                         fields.tsx (Field/NativeSelect/Panel/Pill/
│   │                         PageHeader), date-picker.tsx,
│   │                         save-error-banner.tsx
│   ├── features/vet/           folder per View — shell/ (nav + topbar +
│   │                           boot-screen + save-status + toggles),
│   │                           first-run/, patients/ (search, profile,
│   │                           register-dialog, files-panel), visits/
│   │                           (picker, encounter, review-dialog),
│   │                           schedule/ (calendar + booking-dialog +
│   │                           waiting-queue + cards), settings/ — each
│   │                           View keeps its parts beside `index.tsx`,
│   │                           tests in `<view>/__tests__/`
│   │                           (component) and `<view>/__componentTests__/`
│   │                           (screenshot + `__screenshots__/` baselines)
│   ├── lib/
│   │   ├── vet/              domain: store.tsx (reducer + provider + save
│   │   │                     loop), types.ts (the clinic document),
│   │   │                     persistence.ts (the I/O seam: Tauri invoke →
│   │   │                     localStorage), photos.ts (attachment bytes:
│   │   │                     invoke photo_* commands → IndexedDB),
│   │   │                     format.ts, schedule.ts (slot math + conflict
│   │   │                     rules) + unit tests
│   │   ├── platform/index.ts   isTauri() — persistence layer only
│   │   ├── i18n.tsx          lingui wrapper
│   │   └── theme.ts · utils.ts
│   ├── locales/              lingui catalogs (en source, th translated)
│   ├── index.css             the single stylesheet: Tailwind imports,
│   │                         @theme tokens, palette :root/.dark, base
│   │                         resets, then unlayered app classes (shell,
│   │                         schedule, features) in one file
│   │                         (src/styles/ no longer exists)
│   └── test/setup.ts
├── e2e/pages/                Playwright page tests
├── src-tauri/                Rust local backend
│   ├── src/                  lib.rs (commands), db.rs (SQLite + migration
│   │                         runner), clinic.rs (document load/save +
│   │                         validate_state), photos.rs (attachment files)
│   ├── migrations/           0001–0003, 0005 (history), 0006 (P0 scope
│   │                         reset) — append only, registered in db.rs
│   └── tests/clinic_state.rs fixture-pinned document + photo roundtrip
└── .oxlintrc.json            lint + layering enforcement

fixtures/clinic-document.json  the document-shape single source
docs/
├── README.md                 docs map: plan / living reference / decisions / history
├── PLAN.md                   the active P0 plan (goal, scope, milestones, next)
├── HISTORY.md                frozen record of the move to P0 (never updated)
├── architecture.md           how the app is wired
├── data-model.md             clinic document + storage tables
├── decisions/                ADRs (governing series, append-only) + index
└── design-system/            design tokens + UI inventory
```

## Store seams

| Module | Owns |
|---|---|
| `lib/vet/store.tsx` | reducer (all invariants), ClinicProvider, debounced save + page-hide flush, save-status |
| `lib/vet/persistence.ts` | document I/O: `state_load_command`/`state_save_command` (desktop) or localStorage (web), parse guards |
| `lib/vet/photos.ts` | attachment bytes: `photo_*_command` (desktop) or IndexedDB (web), downscale, content hash |
| `src-tauri/src/clinic.rs` | SQLite document store, `validate_state` mirror of `CLINIC_STATE_COLLECTIONS` |
| `src-tauri/src/photos.rs` | attachment files under `<app data>/photos/`, path-traversal guards |

## Views

| View | Route (session.view) | Folder |
|---|---|---|
| Patients | `patients` | `features/vet/patients/` |
| Visits | `visits` | `features/vet/visits/` |
| Appointments | `appointments` | `features/vet/schedule/` |
| Settings | `settings` | `features/vet/settings/` |

First run (`features/vet/first-run/`) gates the shell until the clinic is
named. Navigation is the 4-item sidebar in `features/vet/shell/`.
