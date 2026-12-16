# Platforms — the plan

> **Status:** desktop/web and mobile are the shipping apps; the former
> native mobile apps are frozen pending retirement · Decisions:
> [ADR-0034](decisions/0034-native-platforms-shared-rust-core.md)
> (supersedes ADR-0033), [ADR-0036](decisions/0036-tauri-desktop-native-mobile-ui.md)
> (Dec 14), [ADR-0046](decisions/0046-mobile-to-expo-desktop-stays-tauri.md)
> (Dec 16). **ADR-0036:** desktop returns to a Tauri shell over the web
> UI; the former native desktop shells were frozen and deleted the
> same day once Tauri was restored. **ADR-0046:** Android and iOS move
> to the Expo app (`apps/mobile`) on the TypeScript core; the former
> native mobile apps are frozen, then retired after the parity +
> pilot gates; desktop stays Tauri. This is the folder-structure
> plan; the Expo phases and gates are in
> [`multiplatform/10-decision-and-revised-phases.md`](multiplatform/10-decision-and-revised-phases.md).
> Living reference for layout; `PLAN.md` stays the product scope.

One Rust sync server, Rust storage behind the Tauri desktop, the
TypeScript `clinic-core` as the mobile core, and two shipping apps —
desktop/web (one React UI, browser or Tauri) and mobile (one Expo
app for Android + iOS). Both ship the same features (onboarding,
patients, visits, appointments, pharmacy, settings), the same theme,
and EN/TH strings, all offline-first on the same clinic-document
model.

## Desktop/mobile split (ADR-0036 desktop half; ADR-0046 mobile)

- **Desktop (Windows/macOS/Linux): Tauri 2 shell hosting
  `apps/desktop`** — identical UI to the browser build; a thin
  Rust command layer over `crates/vetcare/storage` (same SQLite
  document, photos, snapshots, and `com.vetclinic.desktop` data
  directory as the retired former desktop shells, so installs migrate
  in place). Restored Dec 14 (`apps/desktop/src-tauri`, `make
  tauri`); known issue: release-mode asset serving is blank on
  Linux WebKitGTK 2.54 + wry 0.58 (see RUN.md).
- **Mobile (Android, iOS): the Expo app** (`apps/mobile`, React
  Native) running `packages/clinic-core` directly — Expo SQLite /
  SecureStore / FileSystem / Camera / Notifications behind the
  `src/platform/` ports (ADR-0042/0044, amended by ADR-0046). No Rust
  core on the phone. The app is local-first: onboarding first, sync
  optional in Settings. Photo capture, barcode scanning, local
  notifications, share/open-in and biometrics come from the approved
  Expo modules (ADR-0044 as amended — `expo-image-manipulator`
  added; Reanimated/Gesture Handler when Today swipe actions land).
- **Frozen (ADR-0046):** the former native mobile apps
  (`apps/android`, `apps/ios`) get no new features. They stay in the
  tree (and building) until the Expo app passes the parity gate
  (Android column of `UI-PARITY.md`) and a pilot week, then they are
  retired. `apps/ios/apple-shared` serves only the frozen iOS app.
- **Deleted (Dec 14):** the former native desktop shells (former Linux
  GTK, Windows WinUI, macOS Swift apps) and their CI jobs were
  removed once Tauri was restored and verified in dev mode; their
  uncommitted work was snapshotted to a patch before deletion.

## Layout (actual, Phase 0)

```text
Cargo.toml                      # root workspace: crates/vetcare/*, server, tools/vetcare-codegen
crates/vetcare/
  domain/                       # vetcare-domain: pure Rust domain, fixture-derived guards, typed actions
  storage/                      # vetcare-storage: SQLite document + photos + ZIP backup/snapshots + migrations/
  ffi/                          # vetcare-ffi: UniFFI bridge for the frozen former mobile apps (desktop uses Tauri commands)
  wasm/                         # vetcare-wasm: wasm-bindgen bridge (web)
server/                         # the one Rust sync server (Axum; was apps/sync-server)
packages/                       # shared TypeScript core (ADR-0039/0046)
  clinic-core/                  # domain + reducers + sync engine + platform ports (mobile runs this directly)
  design-tokens/                # typed tokens for web + mobile
contracts/                      # what every platform agrees on, no code (ADR-0045)
  fixtures/                     # single-source document shapes (clinic/pharmacy JSON)
  design/tokens.json            # canonical theme tokens (light+dark) for every platform
  locales/                      # canonical EN/TH catalogs
tools/vetcare-codegen/          # contracts/ -> platform locale/token generation
apps/desktop/                   # React web app (PWA) + src-tauri desktop shell (ADR-0036)
apps/mobile/                    # Expo app for Android + iOS on clinic-core (ADR-0046); src/platform/ holds native adapters
apps/android/                   # frozen former native Android app on vetcare-ffi (no new features)
apps/ios/                       # frozen former native iOS app + apple-shared/ (no new features)
docs/platforms.md               # this plan
```

`apps/cloud` (the undeployed Cloudflare Worker port, ADR-0033) is
deleted; `server/` is the only backend. The sync contract
(`/v1/sync/*`, ADR-0032) is unchanged.

## Per-platform stack

| Platform | UI stack | Core binding | On-device data |
|---|---|---|---|
| Web | React 19 + TS + Vite (PWA) | `clinic-core` + `vetcare-wasm` | IndexedDB + fflate ZIP |
| Desktop (Win/mac/Linux) | React 19 in Tauri 2 shell (ADR-0036) | Tauri commands → `vetcare-storage` | Rust store in `com.vetclinic.desktop` |
| Mobile (Android + iOS) | Expo / React Native + TS (ADR-0046) | `clinic-core` ports → Expo SQLite/SecureStore/FileSystem (`src/platform/`) | Expo SQLite document + photo files in the app sandbox |
| Android / iOS (frozen) | Former platform UIs — no new features | `vetcare-ffi` → `.so` / XCFramework | Rust store in app data dir / App Sandbox |

Desktop keeps the `com.vetclinic.desktop` data directory and database
filename, so installs migrate in place from the former shells. Mobile
(single bundle id `com.vetclinic.mobile`) uses its own sandbox store.
Web keeps IndexedDB (and its one-time localStorage migration).

## Core API evolution

`vetcare-ffi`/`vetcare-wasm` start minimal (version handshake + document
guard) and grow an `AppEngine` handle per platform phase: open store →
dispatch action (clinic/pharmacy reducer) → read snapshot. The engine
owns the store connection, reducers, backup/snapshot, and sync client,
so each former native shell was views + platform services (camera,
file pickers, share sheets) over one Rust API.

**Review follow-up (implemented Dec 12):** patient registration,
appointment booking/lifecycle/walk-in, and visit-start are
`vetcare_domain::actions` applied by `Engine::apply_clinic_action`
(load → apply → save → return new state) behind the FFI
`applyClinicAction` method used by every former native shell; pharmacy
mutations still run UI-side over the engine's storage/guards. The FFI
boundary enforces the version handshake at engine open, returns stable
error `code`s beside messages, and `catch_unwind`-guards every call.
Load failures are distinct from empty stores. (Historical note: the web
app kept its TypeScript reducer at that point; it now consumes the
extracted `packages/clinic-core`.)

**Mobile core (ADR-0046):** the Expo app does not use the Rust engine
or FFI. It runs `packages/clinic-core` — the same reducers, sync
engine and port interfaces — with Expo adapters in
`apps/mobile/src/platform/` (ADR-0042/0043/0044). The Rust engine
above remains the Tauri desktop storage path and the frozen apps'
legacy binding until retirement.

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
  fonts in `contracts/design/fonts`. (The TS reducers were later
  extracted to `packages/clinic-core` instead of ported into
  `vetcare-domain` — ADR-0039; the former native apps kept using the
  core storage/engine API.)
- **Phase 2 — Android (done; app frozen Dec 16, ADR-0046).** Former
  native Android app on `vetcare-ffi` (JNI); `make android` builds the
  Rust `.so` per ABI (NDK clang) + `assembleDebug`; verified locally
  (APK contains `libvetcare_ffi.so`). `make android` is rewired to the
  Expo `expo prebuild` + Gradle build in ADR-0046 Phase A.
- **Phase 3 — iOS (authored; app frozen Dec 16, ADR-0046).** Former
  native iOS app on the XCFramework (XcodeGen `project.yml`,
  `scripts/build-xcframework.sh`); compiles in CI on macOS (simulator
  build, unsigned .ipa in release).
- **Phase 4 — Windows (authored; former shell deleted Dec 14, ADR-0036).** Former
  Windows desktop app on `vetcare_ffi.dll` (P/Invoke), MSIX manifest;
  `dotnet publish` in CI (Windows runner).
- **Phase 5 — Linux (done; former shell deleted Dec 14, ADR-0036).** Former
  Linux desktop app in `platforms/linux` on the direct crate link
  (all six features); `.desktop` file in `data/`; builds + `--smoke`
  runs locally.
- **Phase 6 — macOS (authored; former shell deleted Dec 14, ADR-0036).** Former
  macOS desktop app on the XCFramework (shares Phase 3 sources);
  compiles in CI on macOS, packaged unsigned (.app zip) in release.

**Expo mobile phases (ADR-0046):** Phase A (decide & wire) →
Phases 2–7 (read-only on device → clinical writes → pharmacy →
photos/backup/import → hardening/release → cutover/retirement),
with gates in
[`multiplatform/10-decision-and-revised-phases.md`](multiplatform/10-decision-and-revised-phases.md).

Build reality: core, server, web/desktop, and the Expo app's
Metro/Jest layer build and test on Linux. Expo device builds need
JDK 17 + Android SDK (Gradle) and, for iOS, macOS+Xcode; the frozen
iOS app likewise compiles only on macOS runners.

**Milestones 1–2 (done):** all mutations are core actions with typed
`DomainError`s; sync state lives in the engine; validators deduped;
read projections in core. `make generate` produces every platform's
strings/tokens (and UniFFI bindings for the frozen apps) from
`contracts/`.
**Milestone 4 (done; historical):** `apps/ios/apple-shared/` served
iOS+macOS from one implementation; the former shells split into
mirrored feature modules; ADR-0035 records that architecture. The
macOS/Linux/Windows shells are deleted and the iOS app is frozen
(ADR-0036/0046); the TS `clinic-core` ports are the mobile contract
now.

## Verification

```bash
cargo test -p vetcare-domain -p vetcare-storage -p vetcare-ffi -p vetcare-wasm -p vetcare-sync
cargo build --manifest-path apps/desktop/src-tauri/Cargo.toml  # Tauri desktop shell
make lint-mobile typecheck-mobile test-mobile                 # Expo mobile app
make test-sync-e2e                                            # web app ↔ server/ live sync
make lint-rust                                                # fmt + clippy over all crates
```

## Parity across apps

Desktop hosts the web UI (Tauri), so desktop/web parity is exact by
construction. Mobile is the Expo app on `clinic-core` (ADR-0046);
the former native Android/iOS apps are frozen, and their Android
column in `UI-PARITY.md` is the parity bar for the Expo app.
"Same build" means:

- **Data:** the same clinic-document model everywhere — desktop via
  `crates/vetcare/storage` (SQLite document + `photos/`), mobile via
  Expo SQLite + photo files behind the `clinic-core` ports; backup
  ZIPs restore across apps unchanged.
- **Rules:** identical where it matters — document guards, MRN
  sequencing, appointment transitions + clash warnings, FEFO stock
  allocation, ledger-derived quantities, CSV import semantics. On
  mobile these are the `clinic-core` reducers (the same code web
  runs); on desktop/server they are `crates/vetcare/domain` / the
  storage engine validators over the same fixture.
- **Screens:** same six features with the same fields and lifecycle
  rules; presentation differs by UI stack by design (ADR-0041) —
  web Base UI vs mobile RN primitives, token-level parity.

Core-action parity: patient registration, appointment
book/transition/walk-in, visit-start and all pharmacy mutations go
through the core reducers — the Tauri shell via Rust commands, the
frozen apps via FFI (historical), mobile via `clinic-core` dispatch
adopting the returned document. Load failure ≠ empty store; failed
MRN/quantity calls surface errors (no fabricated `PT-…-0001`); stable
error codes ride beside messages; sync runs off the UI thread.

Known follow-ups (not P0-trial blockers), measured for the Expo app
against the frozen Android column: calendar month/time-grid; photo
thumbnails; pharmacy compliance workspace parity (reports +
compliance sections); full TH localization of mobile form labels;
snapshot list/restore UI; visit review print output.
