# Native platforms — the plan

> **Status:** All phases implemented (Dec 12, 2026) — web/Linux/Android build and test locally; iOS/macOS/Windows compile on CI runners · Decision: [ADR-0034](decisions/0034-native-platforms-shared-rust-core.md)
> (supersedes ADR-0033). **Amended Dec 14 by [ADR-0036](decisions/0036-tauri-desktop-native-mobile-ui.md):** desktop returns to a Tauri shell over the web UI; the native desktop shells were frozen and deleted the same day once Tauri was restored; Android/iOS keep native UIs. This is the folder-structure plan; code lands
> per platform in phases 1–6. Living reference for layout; `PLAN.md`
> stays the product scope.

One shared Rust core, one Rust sync server, and three apps —
desktop/web (one React UI, browser or Tauri), Android, iOS. All ship
the same features (onboarding, patients, visits, appointments,
pharmacy, settings), the same theme, and EN/TH strings, all
offline-first on the same on-device store.

## Desktop/mobile split (ADR-0036, Dec 14)

- **Desktop (Windows/macOS/Linux): Tauri 2 shell hosting
  `apps/desktop`** — identical UI to the browser build; a thin
  Rust command layer over `crates/vetcare/storage` (same SQLite
  document, photos, snapshots, and `com.vetclinic.desktop` data
  directory as the retired native shells, so installs migrate in
  place). Restored Dec 14 (`apps/desktop/src-tauri`, `make
  tauri`); known issue: release-mode asset serving is blank on
  Linux WebKitGTK 2.54 + wry 0.58 (see RUN.md).
- **Mobile (Android, iOS): native UI continues** on `vetcare-ffi`
  (Compose / SwiftUI) — photo capture, continuous barcode scanning,
  background sync, exact local notifications, share/open-in,
  biometrics.
- **Deleted (Dec 14):** the native desktop shells (former Linux
  GTK, Windows WinUI, macOS Swift apps) and their CI jobs were
  removed once Tauri was restored and verified in dev mode; their
  uncommitted work was snapshotted to a patch before deletion.
  `apps/ios/apple-shared` continues for iOS only.

## Layout (actual, Phase 0)

```text
Cargo.toml                      # root workspace: crates/vetcare/*, server, tools/vetcare-codegen
crates/vetcare/
  domain/                       # vetcare-domain: pure Rust domain, fixture-derived guards, typed actions
  storage/                      # vetcare-storage: SQLite document + photos + ZIP backup/snapshots + migrations/
  ffi/                          # vetcare-ffi: UniFFI bridge (Android, iOS; desktop via Tauri commands)
  wasm/                         # vetcare-wasm: wasm-bindgen bridge (web)
server/                         # the one Rust sync server (Axum; was apps/sync-server)
contracts/                      # what every platform agrees on, no code (ADR-0045)
  fixtures/                     # single-source document shapes (clinic/pharmacy JSON)
  design/tokens.json            # canonical theme tokens (light+dark) for every platform
  locales/                      # canonical EN/TH catalogs
tools/vetcare-codegen/          # contracts/ -> platform locale/token generation
apps/desktop/                   # React web app (PWA) + src-tauri desktop shell (ADR-0036)
apps/android/                   # Kotlin/Compose app on vetcare-ffi
apps/ios/                       # SwiftUI app + apple-shared/ (VetCareAppleKit package)
docs/platforms.md               # this plan
```

`apps/cloud` (the undeployed Cloudflare Worker port, ADR-0033) is
deleted; `server/` is the only backend. The sync contract
(`/v1/sync/*`, ADR-0032) is unchanged.

## Per-platform stack

| Platform | UI stack | Core binding | On-device data |
|---|---|---|---|
| Web | React 19 + TS + Vite (PWA) | `vetcare-wasm` | IndexedDB + fflate ZIP |
| Desktop (Win/mac/Linux) | React 19 in Tauri 2 shell (ADR-0036) | Tauri commands → `vetcare-storage` | Rust store in `com.vetclinic.desktop` (same as natives) |
| Android | Kotlin + Jetpack Compose (Material 3) | `vetcare-ffi` → `.so` | Rust store in app data dir |
| iOS | Swift + SwiftUI | `vetcare-ffi` → XCFramework | Rust store in App Sandbox |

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
  moved to `server/`; storage extracted to `crates/vetcare/storage`
  (legacy Tauri shell re-exports it — its tests pass unchanged);
  `vetcare-domain` (guards, blank visit, MRN rules + tests),
  `vetcare-ffi`, `vetcare-wasm` scaffolds; `platforms/linux` shell
  binary proves the core links natively; workspace `cargo test`/
  `clippy -D warnings` green; ADR-0034.
- **Phase 1 — web (done).** Migrated to `apps/desktop`, browser-only
  adapters (IndexedDB), Tauri shell + deps deleted, `apps/` deleted,
  fonts in `contracts/design/fonts`. **Deferred:** porting the TS reducers
  into `vetcare-domain` (web keeps its proven TS store; native apps
  implement actions over the core storage/engine API).
- **Phase 2 — Android (done).** Kotlin/Compose app on `vetcare-ffi`
  (JNI); `make android` builds the Rust `.so` per ABI (NDK clang) +
  `assembleDebug`; verified locally (APK contains `libvetcare_ffi.so`).
- **Phase 3 — iOS (authored).** SwiftUI app on the XCFramework
  (XcodeGen `project.yml`, `scripts/build-xcframework.sh`); compiles in
  CI on macOS (simulator build, unsigned .ipa in release).
- **Phase 4 — Windows (authored; native shell deleted Dec 14, ADR-0036).** C#/WinUI 3 app on
  `vetcare_ffi.dll` (P/Invoke), MSIX manifest; `dotnet publish` in CI
  (Windows runner).
- **Phase 5 — Linux (done; native shell deleted Dec 14, ADR-0036).** GTK4 UI in `platforms/linux` on the
  direct crate link (all six features); `.desktop` file in `data/`;
  builds + `--smoke` runs locally.
- **Phase 6 — macOS (authored; native shell deleted Dec 14, ADR-0036).** SwiftUI/AppKit split-view app on
  the XCFramework (shares Phase 3 sources); compiles in CI on macOS,
  packaged unsigned (.app zip) in release.

Build reality: core, server, web, Android, and Linux build and test on
Linux. iOS/macOS need macOS+Xcode and Windows needs the Windows SDK —
sources and CI workflows are authored here, compilation runs on those
runners.

**Milestones 1–2 (done):** all mutations are core actions with typed
`DomainError`s; sync state lives in the engine; validators deduped;
read projections in core. `make generate` produces every platform's
strings/tokens (and UniFFI bindings) from `contracts/`.
**Milestone 4 (done):** `apps/ios/apple-shared/` serves iOS+macOS
from one Swift implementation; Linux/Android/Apple shells split into
mirrored feature modules; ADR-0035 records the architecture.

## Verification

```bash
cargo test -p vetcare-domain -p vetcare-storage -p vetcare-ffi -p vetcare-wasm -p vetcare-sync
cargo build --manifest-path apps/desktop/src-tauri/Cargo.toml  # Tauri desktop shell
make test-sync-e2e                                            # web app ↔ server/ live sync
make lint-rust                                                # fmt + clippy over all crates
```

## Parity across apps

Desktop hosts the web UI (Tauri), so desktop/web parity is exact by
construction; Android/iOS are native. "Same build" means:

- **Data:** identical — same SQLite document + `photos/` via
  `crates/vetcare/storage`; backup ZIPs restore across apps unchanged.
- **Rules:** identical where it matters — document guards, MRN
  sequencing, appointment transitions + clash warnings, FEFO stock
  allocation, ledger-derived quantities, CSV import semantics, all
  from `crates/vetcare/domain` / the storage engine validators.
- **Screens:** same six features with the same fields and lifecycle
  rules; presentation follows platform idioms (Material 3, SwiftUI).

Core-action parity: patient registration, appointment
book/transition/walk-in, visit-start and all pharmacy mutations are
applied by the Rust core — shells send intents and adopt the returned
document. Load failure ≠ empty store; failed MRN/quantity calls
surface errors (no fabricated `PT-…-0001`); stable error codes ride
beside messages; the version handshake is enforced at engine open;
the FFI boundary panic-guards calls; sync runs off the UI thread
(Android IO dispatcher, Swift detached tasks).

Known follow-ups (not P0-trial blockers): calendar month/time-grid
in natives (day list interim); photo thumbnails in natives (Android
done); pharmacy compliance workspace parity (reports + compliance
sections on natives); full TH localization for iOS form labels
(Android done); snapshot list/restore UI in natives (Android done;
core keeps them everywhere); visit review print output on natives
(VetCare-file merge import done on Android via core `import.merge`).
