# 0035 — Parallel monorepo: frozen core contract, generated bindings, mirrored shells

- Status: accepted
- Date: 2026-12-13
- Amends: ADR-0034 (native apps per platform on a shared Rust core)
- Plan: `docs/PARALLEL-ARCHITECTURE-PLAN.md` (Milestones 1–5)

## Context

After ADR-0034 shipped six native shells, the mutation rules still
leaked: shells hand-built documents, wrote their own audit entries,
kept private sync state, and copied each other (iOS/macOS were
byte-identical Swift files). Six platforms edited in one tree drift
and conflict. The TDLib model — freeze the contract in core, generate
everything downstream, fan out per platform — removes that class of
bug structurally.

## Decision

- **Core owns 100% of state transitions.** Every mutation is a typed
  action (`ClinicAction`/`PharmacyAction` schemas in
  `vetcare-domain`, parsed at the boundary) applied and saved by the
  storage engine. Shells send intents and adopt the returned
  document. There is no raw document-save method on any bridge, and
  no shell-side audit helper. Read projections (`search_patients`,
  `patient_medical_record`, `day_board`, pharmacy overview) also live
  in the core.
- **Typed errors, versioned seam.** `DomainError` carries stable
  codes; the UniFFI surface (`UniEngine` + `StateListener` callbacks)
  is generated for Kotlin and Swift by `make generate`. The C ABI
  dispatch remains for Windows P/Invoke until bindgen-cs is adopted
  (documented deviation); both seams drive the same engine logic.
  WASM exports the same typed actions for the web.
- **One codegen pipeline.** `tools/vetcare-codegen` turns
  `shared/locales/{en,th}.po` and `shared/design/tokens.json` into
  every platform's strings/tokens; `make generate-check` gates drift
  in CI (Milestone 5).
- **Mirrored feature folders, one Apple implementation.**
  `platforms/apple-shared/` (`VetCareAppleKit` SwiftPM package, one
  `VetCareFFI.xcframework` with iOS+macOS slices) serves both Apple
  apps; iOS/macOS keep only entrypoints. Linux and Android monoliths
  split into the same six feature modules as
  `platforms/web/src/features/`.
- **Parallel CI.** Independent per-platform jobs gated by paths;
  touching `platforms/windows/**` runs only the Windows job, touching
  `core/**` fans out everywhere. Golden contract tests in
  `fixtures/contract-tests/` pin cross-platform behavior.

## Consequences

- A schema change in `vetcare-domain` fails compilation at the Rust
  boundary and regenerates bindings; shells cannot silently drift.
- The web TS reducers remain until they migrate onto `vetcare-wasm`
  (the typed actions already exist there) — tracked as the remaining
  M3 tail, not a blocker for the native contract.
- Adding a platform is: project skeleton + generated bindings +
  six feature views over the same actions/projections.
