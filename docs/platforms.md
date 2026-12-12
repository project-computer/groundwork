# Native platforms — the plan

> **Status:** All phases implemented (Dec 12, 2026) — web/Linux/Android build and test locally; iOS/macOS/Windows compile on CI runners · Decision: [ADR-0034](decisions/0034-native-platforms-shared-rust-core.md)
> (supersedes ADR-0033). This is the folder-structure plan; code lands
> per platform in phases 1–6. Living reference for layout; `PLAN.md`
> stays the product scope.

One shared Rust core, one Rust sync server, and a fully native UI per
platform — the mainstream stack on each OS. All six apps ship the same
features (onboarding, patients, visits, appointments, pharmacy,
settings), the same theme, and EN/TH strings, all offline-first on the
same on-device store.

## Layout (actual, Phase 0)

```text
Cargo.toml                      # root workspace: core/*, server, platforms/linux
core/
  vetcare-domain/               # pure Rust domain: fixture-derived guards, pure rules
  vetcare-storage/              # SQLite document + photos + ZIP backup/snapshots + migrations/
  vetcare-ffi/                  # C-ABI bridge (Android, iOS, macOS, Windows)
  vetcare-wasm/                 # wasm-bindgen bridge (web)
server/                         # the one Rust sync server (Axum; was apps/sync-server)
platforms/
  web/      android/   apple-shared/  # VetCareAppleKit SwiftPM package (ios+macos)
  ios/      macos/     windows/  linux/
shared/
  design/tokens.json            # canonical theme tokens (light+dark) for every platform
  locales/                      # canonical EN/TH catalogs (move in Phase 1, see README there)
fixtures/                       # single-source document shapes (unchanged)
apps/clinic/                    # LEGACY transitional app (Tauri+React); deleted at Phase 1/5
docs/platforms.md               # this plan
```

`apps/cloud` (the undeployed Cloudflare Worker port, ADR-0033) is
deleted; `server/` is the only backend. The sync contract
(`/v1/sync/*`, ADR-0032) is unchanged.

## Per-platform stack

| Platform | UI stack | Core binding | On-device data |
|---|---|---|---|
| Web | React 19 + TS + Vite (PWA) | `vetcare-wasm` | IndexedDB + fflate ZIP |
| Android | Kotlin + Jetpack Compose (Material 3) | `vetcare-ffi` → `.so` | Rust store in app data dir |
| iOS | Swift + SwiftUI | `vetcare-ffi` → XCFramework | Rust store in App Sandbox |
| Windows | C# + WinUI 3 (Fluent) | `vetcare-ffi` → `vetcare_ffi.dll` (P/Invoke) | Rust store in `%APPDATA%\com.vetclinic.desktop\` |
| Linux | Rust + GTK4/libadwaita | direct crate link | Rust store in `$XDG_DATA_HOME/vetcare/` |
| macOS | Swift + SwiftUI/AppKit | `vetcare-ffi` → XCFramework | Rust store in `~/Library/Application Support/com.vetclinic.desktop/` |

Native platforms share the transitional app's data directory and
database filename where the OS allows it, so installs migrate in place.
Web keeps IndexedDB (and its one-time localStorage migration).

## Core API evolution

`vetcare-ffi`/`vetcare-wasm` start minimal (version handshake + document
guard) and grow an `AppEngine` handle per platform phase: open store →
dispatch action (clinic/pharmacy reducer) → read snapshot. The engine
owns the store connection, reducers, backup/snapshot, and sync client,
so each native UI is views + platform services (camera, file pickers,
share sheets) over one Rust API.

**Review follow-up (implemented Dec 12):** patient registration,
appointment booking/lifecycle/walk-in, and visit-start are
`vetcare_domain::actions` applied by `Engine::apply_clinic_action`
(load → apply → save → return new state) behind the FFI
`applyClinicAction` method used by every native shell; pharmacy
mutations still run UI-side over the engine's storage/guards. The FFI
boundary enforces the version handshake at engine open, returns stable
error `code`s beside messages, and `catch_unwind`-guards every call.
Load failures are distinct from empty stores. The web app still runs
its TypeScript reducer until that port lands in `vetcare-domain`.

## Phases

- **Phase 0 — structure + core (done).** Cloud removed; sync server
  moved to `server/`; storage extracted to `core/vetcare-storage`
  (legacy Tauri shell re-exports it — its tests pass unchanged);
  `vetcare-domain` (guards, blank visit, MRN rules + tests),
  `vetcare-ffi`, `vetcare-wasm` scaffolds; `platforms/linux` shell
  binary proves the core links natively; workspace `cargo test`/
  `clippy -D warnings` green; ADR-0034.
- **Phase 1 — web (done).** Migrated to `platforms/web`, browser-only
  adapters (IndexedDB), Tauri shell + deps deleted, `apps/` deleted,
  fonts in `shared/design/fonts`. **Deferred:** porting the TS reducers
  into `vetcare-domain` (web keeps its proven TS store; native apps
  implement actions over the core storage/engine API).
- **Phase 2 — Android (done).** Kotlin/Compose app on `vetcare-ffi`
  (JNI); `make android` builds the Rust `.so` per ABI (NDK clang) +
  `assembleDebug`; verified locally (APK contains `libvetcare_ffi.so`).
- **Phase 3 — iOS (authored).** SwiftUI app on the XCFramework
  (XcodeGen `project.yml`, `scripts/build-xcframework.sh`); compiles in
  CI on macOS (simulator build, unsigned .ipa in release).
- **Phase 4 — Windows (authored).** C#/WinUI 3 app on
  `vetcare_ffi.dll` (P/Invoke), MSIX manifest; `dotnet publish` in CI
  (Windows runner).
- **Phase 5 — Linux (done).** GTK4 UI in `platforms/linux` on the
  direct crate link (all six features); `.desktop` file in `data/`;
  builds + `--smoke` runs locally.
- **Phase 6 — macOS (authored).** SwiftUI/AppKit split-view app on
  the XCFramework (shares Phase 3 sources); compiles in CI on macOS,
  packaged unsigned (.app zip) in release.

Build reality: core, server, web, Android, and Linux build and test on
Linux. iOS/macOS need macOS+Xcode and Windows needs the Windows SDK —
sources and CI workflows are authored here, compilation runs on those
runners.

**Milestones 1–2 (done):** all mutations are core actions with typed
`DomainError`s; sync state lives in the engine; validators deduped;
read projections in core. `make generate` produces every platform's
strings/tokens (and UniFFI bindings) from `shared/`.
**Milestone 4 (done):** `platforms/apple-shared/` serves iOS+macOS
from one Swift implementation; Linux/Android/Apple shells split into
mirrored feature modules; ADR-0035 records the architecture.

## Verification

```bash
cargo test -p vetcare-domain -p vetcare-storage -p vetcare-ffi -p vetcare-wasm -p vetcare-sync
cargo test --manifest-path apps/clinic/src-tauri/Cargo.toml   # legacy shell, until Phase 1
cargo run -p vetcare-linux                                    # native shell smoke check
make test-sync-e2e                                            # legacy app ↔ server/ live sync
make lint-rust                                                # fmt + clippy over all crates
```
