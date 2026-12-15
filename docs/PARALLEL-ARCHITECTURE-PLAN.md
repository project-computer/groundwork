# Parallel 6-Platform Monorepo Architecture Plan (TDLib Model)

> **Copy-paste / handoff prompt for active agent session.**
> Pause ad-hoc shell edits and align all ongoing work with this plan. Keep the recent core pharmacy action work (`f8c2582` — `apply_pharmacy_action` in `core/vetcare-domain/src/actions.rs`, `core/vetcare-storage/src/engine.rs`, `core/vetcare-ffi/src/lib.rs`, `core/vetcare-wasm/src/lib.rs`) — it directly advances Milestone 1. Finish or stash any in-flight `platforms/ios` / `platforms/macos` edits cleanly before moving to Milestone 1 and deduplicating Apple sources in Milestone 4.

---

## Objective

Keep **one monorepo** containing all **6 native platforms** (`web`, `android`, `ios`, `macos`, `windows`, `linux`) plus `core/` and `server/`, and restructure it after **Telegram's TDLib + schema-driven monorepo model** so all 6 platforms can be developed, built, and tested **in parallel** with **zero drift and zero merge conflicts**.

### Non-Negotiable Architecture Principle

> **Freeze the contract in `core/` + `shared/` + `fixtures/` first, generate everything downstream (`make generate`), then fan out across `platforms/*` in parallel.**

When each platform directory contains only thin declarative UI + generated bindings/tokens/locales, up to 6 parallel branches, git worktrees, agents, or CI runners can work on `platforms/*` simultaneously with zero overlapping files and compile-time parity guarantees.

---

## Target Directory Layout

```text
groundwork/
├── fixtures/                   # Single-source document schemas + golden action test vectors
├── shared/
│   ├── locales/                # Canonical en.po, th.po (single source for all 6 platforms)
│   └── design/                 # tokens.json, fonts/, icons/
├── core/                       # TDLib-style core: 100% of domain rules, storage, sync, threads
│   ├── vetcare-domain/         # Typed models, ClinicAction/PharmacyAction, queries, DomainError
│   ├── vetcare-storage/        # SQLite, photos, ZIP backup/snapshots, sync state machine, actor queue
│   ├── vetcare-ffi/            # UniFFI contract + StateListener observer (Kotlin/Swift/C#)
│   └── vetcare-wasm/           # wasm-bindgen + TS types (Web)
├── tools/
│   └── vetcare-codegen/        # Rust workspace CLI (`make generate`): locales + tokens + bindings
├── server/                     # Axum sync server (depends on vetcare-domain)
└── platforms/                  # 6 isolated UI shells — mirrored feature folders, zero business logic
    ├── web/           src/features/{onboarding,patients,appointments,visits,pharmacy,settings}/
    ├── android/       app/src/main/java/com/vetcare/{core,generated,design,features/{...}}/
    ├── apple-shared/  VetCareAppleKit SwiftPM package (shared by ios + macos; zero copy-paste)
    ├── ios/           Sources/App/ + project.yml  (depends on ../apple-shared)
    ├── macos/         Sources/App/ + project.yml  (depends on ../apple-shared)
    ├── windows/       VetCare.Windows/{Core,Generated,Styles,Features/{...}}/
    └── linux/         src/{core,generated,ui,features/{...}}/
```

---

## 5 Hard Architectural Rules

1. **Core owns 100% of state transitions, audit entries, read projections, and sync state.**
   Shells send typed intents and render state — never raw document writes (`saveClinic` / `savePharmacy`) and never shell-side `addAudit(...)`.
2. **One typed schema + generated bindings (no untyped JSON bags across FFI).**
   Replace `serde_json::Value` at the FFI/WASM seam with typed Rust structs/enums + `DomainError` (no string-prefix error parsing in `core/vetcare-ffi/src/lib.rs:52-77`). Auto-generate Kotlin, Swift, C# bindings via **UniFFI** and TS bindings via **`core/vetcare-wasm`**.
3. **One codegen pipeline for `shared/` (`make generate` + `make generate-check`).**
   Never hand-copy theme hex values or EN/TH strings into platform folders. `tools/vetcare-codegen` generates native locale and token files for all 6 platforms from `shared/locales/` and `shared/design/tokens.json`.
4. **Mirrored feature folders & zero duplicated Apple code.**
   Extract `platforms/apple-shared/` (`VetCareAppleKit`) so iOS and macOS share one Swift implementation instead of byte-for-byte duplicate files. Split monolithic UI files (`platforms/linux/src/main.rs`, `VetCareApp.kt`, `Features.swift`) into the same 6 feature slices as `platforms/web/src/features/`.
5. **Two-stage parallel workflow + decoupled CI.**
   - **Stage 1 (Core/Shared):** land `fixtures/` + `shared/` + `core/` + `make generate` first.
   - **Stage 2 (Platform Fan-Out):** each parallel branch/worktree/agent touches **only** its own `platforms/<os>/**` directory.
   - CI runs `core-and-server`, `codegen-check`, `sync-e2e`, and 6 independent platform jobs in parallel.

---

## Phased Execution Plan

Execute **one milestone at a time in order (M1 → M5)**. Keep `make lint` and `make test` green at the end of every milestone.

### Milestone 1 — Deepen `core/` (Build on `f8c2582`)

**Goal:** Eliminate every business-rule leak between `core/` and `platforms/*`.

**Tasks:**
1. Finish porting **all** remaining mutations into `core/vetcare-domain/src/actions.rs`:
   - Clinic: `clinic.create`, `clinic.update`, `patient.register`, `patient.update`, `appointment.book`, `appointment.transition`, `appointment.walkIn`, `visit.start`, `visit.update`, `attachment.add`, `attachment.remove`, `import.apply`.
   - Pharmacy (extending `f8c2582`): `product.create`, `product.update`, `purchase.receive`, `stock.adjust`, `sale.dispense`, `sale.create`, `sale.pay`, `sale.refund`, `supplier.upsert`.
2. Introduce a typed `DomainError` enum in `core/vetcare-domain` with stable machine-readable codes and replace string-prefix/substring matching in `core/vetcare-ffi/src/lib.rs:52-77`.
3. Deduplicate fixture validation: remove the duplicated `include_str!` + `validate_state` in `core/vetcare-storage/src/clinic.rs:16-58` and `core/vetcare-storage/src/pharmacy.rs:14-52`; delegate directly to `vetcare_domain::validate_clinic_document` and `vetcare_domain::validate_pharmacy_document`.
4. Add core read projections / queries (`search_patients`, `patient_medical_record`, `day_board`, `pharmacy_overview`, `low_stock_products`) in `core/vetcare-domain` + expose via `Engine`.
5. Move sync state (`SyncConfig`, `baseVersion`, pending conflict, idempotent `request_id`) and serialized execution inside `core/vetcare-storage/src/engine.rs` + `sync.rs`, replacing ad-hoc per-shell threading (`Task.detached`, `Task.Run`, `glib::timeout_add_local(120ms)`, blocking UI-thread JNI).
6. Migrate all native shells to call `applyClinicAction` / `applyPharmacyAction` for every mutation, then **delete `saveClinic`, `savePharmacy` from `core/vetcare-ffi`** and **delete `addAudit(...)` from every platform shell**.

**Acceptance & Verification:**
- `make lint-rust` and `make test-rust` pass.
- No shell calls `saveClinic`, `savePharmacy`, or defines `addAudit`.
- `core/vetcare-storage` has zero duplicated `include_str!("../../../fixtures/...")` validator logic.

---

### Milestone 2 — Shared Codegen (`shared/` → All 6 Platforms)

**Goal:** Single source of truth for EN/TH strings and design tokens across all 6 platforms.

**Tasks:**
1. Move canonical catalogs from `platforms/web/src/locales/{en,th}/messages.po` to `shared/locales/{en,th}.po` and repoint `platforms/web/lingui.config.ts`.
2. Add a Rust workspace crate `tools/vetcare-codegen` (added to root `Cargo.toml`; obeys no-root-JS rule) that reads:
   - `shared/locales/{en,th}.po` → generates:
     - Web: Lingui catalogs
     - Android: `platforms/android/app/src/main/res/values/strings.xml` + `values-th/strings.xml`
     - Apple: `platforms/apple-shared/Resources/Localizable.xcstrings` (or `ios`/`macos` until M4)
     - Windows: `platforms/windows/VetCare.Windows/Strings/{en-US,th-TH}/Resources.resw`
     - Linux: generated Rust/gettext string table in `platforms/linux/src/generated/`
   - `shared/design/tokens.json` → generates:
     - Web CSS `@theme` block, Android `Tokens.kt`, Apple `Tokens.swift`, Windows `Tokens.xaml`, Linux `tokens.css`.
3. Add `make generate` and `make generate-check` (runs `make generate` and asserts `git diff --exit-code` on generated outputs) to `Makefile`.

**Acceptance & Verification:**
- `make generate-check`, `make i18n-compile`, `make build`, `make lint`, and `make test` pass.
- Every native platform renders both English (`en`) and Thai (`th`) from generated catalogs.

---

### Milestone 3 — Typed Contract Seam (UniFFI + WASM Store)

**Goal:** Compile-time safety across all 6 platforms whenever `core/` changes; retire duplicate TS reducers.

**Tasks:**
1. Define typed domain structs, action enums, query result structs, and `DomainError` in `core/vetcare-domain`.
2. Upgrade `core/vetcare-ffi` to **UniFFI** (with a `StateListener` callback interface for TDLib-style pushed updates on mutations and background sync).
3. Generate typed Kotlin, Swift, and C# bindings via `make generate` into each platform's `generated/` folder; delete hand-written JNI boilerplate, `core/vetcare-ffi/include/vetcare_ffi.h`, `NativeBridge.kt`, `VetCareEngine.swift`, `NativeEngine.cs`, and raw `JSONObject`/`[String: Any]`/`JsonObject` parsing in shells.
4. Expose the same typed actions and queries from `core/vetcare-wasm` (with generated TypeScript types) and migrate `platforms/web/src/app/store/store.tsx` + `pharmacy-store.tsx` onto `vetcare-wasm`, retiring the ~1,938 LOC of duplicated TypeScript reducers while keeping IndexedDB persistence adapters untouched.

**Acceptance & Verification:**
- `make ci` passes (TS lint, typecheck, build, vitest, Playwright, PWA offline e2e, Rust tests, sync e2e).
- `make android` builds cleanly against generated Kotlin UniFFI bindings.
- Changing an action field in `core/vetcare-domain` fails compilation in every affected platform job.

---

### Milestone 4 — Shell Modularization & Apple Deduplication

**Goal:** Eliminate monolith files and cross-platform copy-paste so 6 platforms (and features within each platform) can be edited in parallel with zero merge conflicts.

**Tasks:**
1. Create `platforms/apple-shared/` (`Package.swift` exporting `VetCareAppleKit`) and move the duplicated Swift files (`VetCareEngine.swift`/`Core`, `VetCareStore.swift`, `Features/`) out of `platforms/ios/` and `platforms/macos/` into one shared package.
2. Update `platforms/ios/project.yml` and `platforms/macos/project.yml` to depend on `../apple-shared`, keeping only platform-specific app entrypoints and shell chrome in `ios/` and `macos/`.
3. Split monolithic UI files into mirrored 6-feature modules (`onboarding/`, `patients/`, `appointments/`, `visits/`, `pharmacy/`, `settings/`):
   - `platforms/linux/src/main.rs` (currently 2,764 LOC in 1 file) → `src/{core,generated,ui,features/*}`
   - `platforms/android/.../VetCareApp.kt` (currently 1,493 LOC in 1 file) → `{core,generated,design,features/*}`
   - `platforms/apple-shared/.../Features.swift` (currently 1,050 LOC in 1 file) → `Features/{Onboarding,Patients,Appointments,Visits,Pharmacy,Settings}/`
   - Align `platforms/windows/VetCare.Windows/` to the same `{Core,Generated,Styles,Features/*}` layout.
4. Record this architecture in a new append-only ADR: `docs/decisions/0035-parallel-monorepo-typed-core-contract.md` (updating `docs/decisions/README.md` and `docs/platforms.md`).

**Acceptance & Verification:**
- Zero duplicated Swift source files between `platforms/ios` and `platforms/macos`.
- `make build-linux`, `make linux-shell`, `make android`, and Apple/Windows CI builds pass.
- Every platform shares identical top-level feature folder names matching `platforms/web/src/features/`.

---

### Milestone 5 — Parallel CI & Golden Cross-Platform Contract Suite

**Goal:** Fast, isolated 6-way CI feedback and single-source behavioral verification.

**Tasks:**
1. Refactor `.github/workflows/ci.yml` into independent parallel jobs gated by `dorny/paths-filter`:
   - `core-and-server`: pure Rust fmt/clippy/tests + Postgres sync tests (**remove** `libgtk-4-dev` and `platforms/linux/**` from this job).
   - `codegen-check`: runs `make generate-check` (~15s drift gate).
   - `web`: TS lint/typecheck/i18n/build/vitest/playwright/pwa.
   - `linux`: `libgtk-4-dev` + `cargo build -p vetcare-linux` + `make linux-shell`.
   - `android`: NDK `.so` + Gradle debug APK.
   - `ios`: `xcframework-ios` + iOS Simulator build (watch `platforms/ios/**`, `platforms/apple-shared/**`, `core/**`).
   - `macos`: `xcframework-macos` + macOS build (**separate parallel job** from `ios`, watching `platforms/macos/**`, `platforms/apple-shared/**`, `core/**`).
   - `windows`: `vetcare_ffi.dll` + MSBuild WinUI 3 publish.
   - `sync-e2e`: live clinic ↔ server sync test.
2. Add golden cross-platform contract fixtures under `fixtures/contract-tests/` exercising full workflows:
   - Register `Patient` + `Owner` → book `Appointment` + clash override → check in → start & edit `Visit` + `Attachment` → Pharmacy `Purchase` receive + FEFO `Dispensing` + `Stock Movement` adjustment → `Backup` / restore → sync conflict.
3. Run the same golden contract suite against `vetcare-domain`, `vetcare-storage`, `vetcare-ffi`, and `vetcare-wasm`.

**Acceptance & Verification:**
- Touching `platforms/windows/**` runs only `windows`; touching `platforms/linux/**` runs only `linux`; touching `core/**` or `shared/**` fans out across all 6 platform jobs in parallel.
- Golden contract tests pass across Rust core, FFI, and WASM.

---

## Guardrails (Respect Repo Non-Negotiables)

- **Vocabulary (`CONTEXT.md`):** Always use `Patient` (never pet), `Owner` (never client), `Visit` (never consultation/encounter), `Appointment`, `Attachment`, `Medical Record`, `MRN`, `Product`, `Batch`, `Stock Movement`, `Purchase`, `Dispensing`, `Sale`, `Payment`, `Refund`.
- **Root tooling (`AGENT.md`):** Never add a root `package.json` or JS workspace; `Makefile` + Cargo workspace are the only root orchestrators.
- **TypeScript style (`.agents/skills/code-standard/SKILL.md`):** Arrow function expressions assigned to `const`, named exports only, no `export default`.
- **Migrations (`AGENT.md` rule 7):** Append-only under `core/vetcare-storage/migrations/`; never rewrite applied migrations; keep existing `clinic.db` / `photos/` / `snapshots/` data layout compatible in place.
- **ADRs (`docs/decisions/README.md`):** Append `ADR-0035`; never edit or renumber old ADRs.
