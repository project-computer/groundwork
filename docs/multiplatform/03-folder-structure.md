# 3 — Final folder structure (target, phased)

Principle: **minimal diff from today.** Existing apps keep their layout and
rules. Mobile is one new app. Shared code is extracted into at most two
packages, in Phase 1, only because mobile is the second consumer ADR-0002
required. No `infrastructure/`, no `docs/adr/` (ADRs stay in
`docs/decisions/`), no Nx files — see ADR-0038/0039 for why the brief’s sample
tree was narrowed.

## 3.1 Target tree

```text
groundwork/
├── apps/
│   ├── clinic/                  # EXISTING — unchanged boundaries
│   │   ├── src/
│   │   │   ├── features/        #   patients visits appointments pharmacy settings onboarding
│   │   │   ├── app/store/       #   providers + effects ONLY after Phase 1
│   │   │   │                      #   (pure reducers move to packages/clinic-core;
│   │   │   │                      #    re-exported here during extraction)
│   │   │   ├── shared/
│   │   │   │   ├── ui/          #   Base UI primitives (web only)
│   │   │   │   ├── ui/patterns/ #   Modal DataTable fields DatePicker files-panel
│   │   │   │   ├── api/         #   Tauri invoke + IndexedDB adapters (web/desktop)
│   │   │   │   ├── lib/         #   platform theme pwa tab-lease i18n (web shell)
│   │   │   │   ├── domain/      #   re-exports clinic-core during/after extraction
│   │   │   │   └── styles/      #   index.css (tokens generated from design-tokens)
│   │   │   └── locales/         #   Lingui EN/TH catalogs (source of strings)
│   │   └── src-tauri/           #   Rust shell: clinic.db, photos, backup, migrations
│   │
│   ├── mobile/                  # NEW — Expo staff companion app
│   │   ├── app/                 #   Expo Router routes
│   │   │   ├── _layout.tsx      #     providers, enrollment gate, sync banner
│   │   │   ├── enroll.tsx       #     device-token enrollment (not user login)
│   │   │   ├── (tabs)/          #     index(Today) patients appointments pharmacy settings
│   │   │   ├── patients/        #     [id].tsx profile, history, new.tsx (modal)
│   │   │   ├── visits/          #     [id]/encounter.tsx, new.tsx
│   │   │   ├── appointments/    #     [id].tsx, book.tsx
│   │   │   └── pharmacy/        #     products stock drafts checkout
│   │   ├── src/
│   │   │   ├── features/        #   today patients visits appointments pharmacy settings
│   │   │   │                      #   (screen logic; mutations via clinic-core only)
│   │   │   ├── components/      #   RN primitives: Screen Field Sheet ListRow …
│   │   │   ├── platform/        #   ADAPTERS: sqlite.ts photos.ts secure-store.ts
│   │   │   │                      #   notifications.ts camera.ts network.ts haptics.ts
│   │   │   ├── store/           #   mobile provider: session + sync wiring (adapters)
│   │   │   └── theme.ts         #   RN theme built from packages/design-tokens
│   │   ├── assets/              #   icons/splash (from clinic icon set)
│   │   ├── app.json             #   Expo config (scheme vetcare, plugins listed)
│   │   └── eas.json             #   build profiles (development/preview/production)
│   │
│   ├── cloud/                   # EXISTING — Worker + D1, zero deps (unchanged)
│   └── sync-server/             # EXISTING — Rust Axum, SQLite/Postgres (unchanged)
│
├── packages/
│   ├── clinic-core/             # EXTRACTED (Phase 1) — framework-free TS
│   │   └── src/
│   │       ├── domain/          #   types.ts pharmacy-document.ts billing.ts
│   │       │                      #   pharmacy.ts import.ts (pure helpers)
│   │       ├── reducers/        #   clinic.ts pharmacy.ts (pure; no React/effects)
│   │       ├── sync/            #   engine.ts (runSync) transport.ts contracts.ts
│   │       │                      #   ports.ts (Persistence/Photo/Token/Clock/Id…)
│   │       └── validation/      #   fixture-pinned guards (isClinicState etc.)
│   └── design-tokens/           # EXTRACTED (Phase 1) — values as typed TS
│       └── src/tokens.ts        #   light/dark colors type radii shadows → RN theme
│                                #   + generated CSS vars consumed by clinic index.css
│
├── fixtures/                    # EXISTING — clinic-document.json, pharmacy-document.json
├── docs/
│   ├── multiplatform/           # NEW — this plan (01–07 + README)
│   ├── decisions/               # EXISTING append-only ADRs (0037+ on approval)
│   ├── design-system/           # EXISTING (+ mockups/ from earlier work)
│   └── architecture.md data-model.md PLAN.md BACKEND.md …  # EXISTING living docs
├── .github/workflows/           # EXISTING ci.yml release.yml (+ mobile jobs, Phase 2+)
├── Makefile                     # EXISTING orchestrator (+ mobile targets)
├── package.json                 # NEW (Phase 1 only) — private workspace root
├── pnpm-workspace.yaml          # NEW (Phase 1 only) — apps/* packages/*
└── CHANGELOG.txt                # EXISTING plain-text log
```

## 3.2 Responsibility of each major folder

| Folder | Owns | May import |
|---|---|---|
| `apps/clinic/src/features` | Web/desktop Views | store, domain types, patterns, lib helpers (existing oxlint rules) |
| `apps/clinic/src/app/store` | React providers, debounce/persist effects, sync polling wiring | `clinic-core` reducers/engine, `shared/api` seams |
| `apps/clinic/src/shared/api` | Tauri `invoke` + IndexedDB adapters for persistence/photos/backup | platform APIs (only place allowed) |
| `apps/clinic/src/shared/ui` + `patterns` | Web UI shells (ADR-0008) | Base UI, tokens via CSS |
| `apps/mobile/app` | Routes/navigation only | `src/features`, providers |
| `apps/mobile/src/features` | Touch workflows per domain word (Patient, Visit, …) | `clinic-core`, `src/components`, `src/platform` ports |
| `apps/mobile/src/platform` | Expo adapters implementing `clinic-core` ports | Expo/RN APIs (only mobile place allowed) |
| `apps/mobile/src/store` | Session state, enrollment, sync-cycle wiring | `clinic-core` engine + platform adapters |
| `packages/clinic-core` | Domain, invariants (reducers), sync protocol, guards | **nothing platform** — no React/DOM/Tauri/RN/localStorage |
| `packages/design-tokens` | Token values (single source) | nothing |
| `apps/cloud`, `apps/sync-server` | Servers implementing sync contract v1 | unchanged; contract types duplicated by design (Rust/TS), pinned by live e2e |
| `fixtures/` | Document shapes (single source for all guards) | — |

## 3.3 What was deliberately NOT created

- `packages/{contracts,validation,api-client,state,sync-core,data-access,
  application,ui-web,ui-native}` as separate packages — folded into
  `clinic-core` subfolders with port boundaries (ADR-0039). Each becomes a
  package only when a second consumer beyond clinic+mobile appears.
- `infrastructure/{database,deployment,monitoring}` — deployment stays
  Makefile + Wrangler/EAS + GitHub Actions as today; no new infra folders
  without an ops requirement.
- `docs/architecture/`, `docs/adr/`, `docs/mobile/`, `docs/sync/`,
  `docs/testing/` — repo already has `docs/architecture.md`,
  `docs/decisions/`, `docs/design-system/`; this plan adds only
  `docs/multiplatform/`.
- Nx (`nx.json`, `project.json`) — ADR-0038.
