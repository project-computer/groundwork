# Repo Structure Reference — VetCare

## Where code lives

```
apps/desktop/                 React + TS web app, hosted by the Tauri 2 shell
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
│   ├── test/setup.ts
│   ├── lingui.d.ts · vite-env.d.ts
│   └── main.tsx                entry: init i18n, import styles, mount App
├── e2e/pages/                  Playwright page tests
├── src-tauri/                  Tauri 2 shell: thin commands over crates/vetcare/storage
│   └── src/                    lib.rs (commands), main.rs
└── .oxlintrc.json              lint + layering enforcement
```

Fonts and catalogs are not in the app: the stylesheet imports
`contracts/design/fonts/` and the catalogs live in `contracts/locales/`.

Tests sit beside their module: `__tests__/` for behaviour (unit or component),
`__componentTests__/` for screenshots (baselines in `__screenshots__/` beside
them), page tests under `e2e/pages/`.

Around the app — one top-level folder per kind of thing (ADR-0045):
`apps/` holds only what ships to a user.

```
crates/vetcare/               shared Rust core: domain, storage, ffi, wasm
server/                       the one sync server
contracts/                    what every platform agrees on, no code
├── fixtures/clinic-document.json   the document-shape single source
├── design/                   tokens.json, fonts/, icons/
└── locales/                  en.po, th.po (+ compiled .mjs)
tools/                        vetcare-codegen, setup-windows.ps1 — build-time only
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
| `crates/vetcare/storage/src/clinic.rs` | SQLite document store, `validate_state` (collection list derived from the fixture) |
| `crates/vetcare/storage/src/photos.rs` | attachment files under `<app data>/photos/`, path-traversal guards |

## Views

| View | Route (session.view) | Folder |
|---|---|---|
| Onboarding | (gates the shell until named) | `features/onboarding/` |
| Patients | `patients` | `features/patients/` |
| Visits | `visits` | `features/visits/` |
| Appointments | `appointments` | `features/appointments/` |
| Settings | `settings` | `features/settings/` |

Navigation is the 4-item sidebar in `app/layouts/`.
