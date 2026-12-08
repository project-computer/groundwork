# Repo Structure Reference — VetCare

## Where code lives

```
apps/clinic/                  Tauri 2 + React + TS desktop app
├── src/
│   ├── app/                    composition
│   │   ├── App.tsx             root: providers + layout
│   │   ├── error-boundary.tsx
│   │   ├── layouts/            shell: nav, topbar, boot screen, save status,
│   │   │                       rejection banner, language/theme toggles
│   │   ├── store/              store.tsx: reducer + ClinicProvider + save loop
│   │   │                       (tests in store/__tests__/)
│   │   └── __tests__/          app-shell tests
│   ├── features/               one folder per View
│   │   ├── onboarding/         clinic identity on first run (gates the shell)
│   │   ├── patients/           index, profile, register-dialog
│   │   ├── visits/             index (picker), encounter, review-dialog
│   │   ├── appointments/       index + components/ (calendar, booking dialog,
│   │   │                       waiting queue, walk-ins, cards, month calendar,
│   │   │                       upcoming list)
│   │   └── settings/           clinic profile, preferences, export
│   ├── shared/
│   │   ├── api/                persistence.ts, photos.ts — the only
│   │   │                       transport-aware modules
│   │   ├── domain/             types.ts: clinic document model + guards
│   │   ├── lib/                format, schedule (slot math + conflicts), i18n,
│   │   │                       theme, utils, platform/ (isTauri)
│   │   ├── styles/             index.css: Tailwind v4 entry, @theme tokens,
│   │   │                       :root/.dark values, app classes
│   │   └── ui/                 primitives (button, input, switch, tabs, card,
│   │       │                   badge, label)
│   │       ├── patterns/       Modal, DataTable, fields, DatePicker,
│   │       │                   SaveErrorBanner, FilesPanel
│   │       ├── __tests__/      component tests
│   │       └── __componentTests__/  screenshot tests + baselines
│   ├── assets/fonts/           self-hosted LINE Seed Sans TH
│   ├── locales/                lingui catalogs (en source, th translated)
│   ├── test/setup.ts
│   ├── lingui.d.ts · vite-env.d.ts
│   └── main.tsx                entry: init i18n, import styles, mount App
├── e2e/pages/                  Playwright page tests
├── src-tauri/                  Rust local backend
│   ├── src/                    lib.rs (commands), db.rs (SQLite + migrations),
│   │                           clinic.rs (document load/save + validate_state),
│   │                           photos.rs (attachment files)
│   ├── migrations/             append-only, registered in db.rs
│   └── tests/clinic_state.rs   fixture-pinned document + photo roundtrip
└── .oxlintrc.json              lint + layering enforcement
```

Tests sit beside their module: `__tests__/` for behaviour (unit or component),
`__componentTests__/` for screenshots (baselines in `__screenshots__/` beside
them), page tests under `e2e/pages/`.

The fixture lives at the repo root and documentation under `docs/`:

```
fixtures/clinic-document.json  the document-shape single source
docs/
├── README.md                 docs map: plan / living reference / decisions / history
├── PLAN.md                   the active P0 plan (goal, scope, progress, next)
├── HISTORY.md                frozen record of the move to P0 (never updated)
├── architecture.md           how the app is wired
├── data-model.md             clinic document + storage tables
├── decisions/                ADRs (append-only series) + index
└── design-system/            design tokens + UI inventory
```

## Store seams

| Module | Owns |
|---|---|
| `app/store/store.tsx` | reducer (all invariants), ClinicProvider, debounced save + page-hide flush, save-status |
| `shared/api/persistence.ts` | document I/O: `state_load_command`/`state_save_command` (desktop) or localStorage (web), parse guards |
| `shared/api/photos.ts` | attachment bytes: `photo_*_command` (desktop) or IndexedDB (web), downscale, content hash |
| `shared/domain/types.ts` | clinic document types, `CLINIC_STATE_COLLECTIONS`, `isClinicState` |
| `src-tauri/src/clinic.rs` | SQLite document store, `validate_state` (collection list derived from the fixture) |
| `src-tauri/src/photos.rs` | attachment files under `<app data>/photos/`, path-traversal guards |

## Views

| View | Route (session.view) | Folder |
|---|---|---|
| Onboarding | (gates the shell until named) | `features/onboarding/` |
| Patients | `patients` | `features/patients/` |
| Visits | `visits` | `features/visits/` |
| Appointments | `appointments` | `features/appointments/` |
| Settings | `settings` | `features/settings/` |

Navigation is the 4-item sidebar in `app/layouts/`.
