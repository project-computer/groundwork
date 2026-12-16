# How to run each platform

Two shipping apps (ADR-0036 desktop half; ADR-0046 mobile):
**apps/desktop** (web + Tauri desktop) and **apps/mobile** (Expo for
Android + iOS, on the TS core `packages/clinic-core`) — plus the Rust
core (`crates/vetcare/`, desktop storage) and sync server (`server/`).
The former native apps in `apps/android` / `apps/ios` are frozen
(legacy sections at the end). All commands run from the repo root;
`make help` lists every target.

| App | Run | Needs |
|---|---|---|
| Desktop/web | `make install`, then `make dev` → <http://localhost:1420> | Node 20+, pnpm |
| Desktop window | `make tauri` (starts Vite + Tauri) | Rust + per-OS desktop deps below |
| Mobile (Expo) | `make install`, then `make dev-mobile` (Metro dev server); `make android` / `make android-release` for installable APKs; `make ios` for the iOS simulator app | Node 20+, pnpm; JDK 17 + Android SDK for Gradle builds (no NDK/Rust targets); **iOS builds: macOS + Xcode** |
| Frozen Android (legacy) | `make android-native`, then install the APK | JDK 17, Android SDK/NDK + Rust Android targets |
| Frozen iOS (legacy) | Open in Xcode, press Run | **macOS only:** Xcode, XcodeGen |

Common first step (needed once, for the web/desktop/mobile JS apps):

```bash
make install   # pnpm install (root workspace)
```

You also need Rust stable and GNU `make` for desktop/server work.
iOS cannot be built on Linux/Windows — that step runs on a Mac (or
in CI).

## Prerequisites by OS

Common to all: **Node 20+**, **pnpm** (`corepack enable`), **Rust
stable** (rustup), **GNU make** running under a **bash** shell
(the Makefile sets `SHELL := bash`).

### Linux (Ubuntu/Debian)

```bash
sudo apt install build-essential pkg-config curl
# Tauri desktop build deps:
sudo apt install libwebkit2gtk-4.1-dev libsoup-3.0-dev libgtk-3-dev librsvg2-dev
# Expo mobile Gradle builds: JDK 17 + Android SDK (see Mobile section)
# Frozen Android app only: additionally NDK 27.2.12479018 + Rust targets
```

### macOS

```bash
brew install node pnpm rustup make   # GNU make: brew's is newer than Apple's
# Desktop (Tauri) needs Xcode Command Line Tools: xcode-select --install
# iOS (Expo builds and the frozen iOS app): Xcode.app (+ brew install xcodegen for the frozen app)
```

### Windows

Easiest: run the bundled setup script from PowerShell (installs Git,
Node LTS, Rust MSVC, Visual Studio Build Tools, WebView2, MSYS2 for
bash+make, and verifies everything):

```powershell
powershell -ExecutionPolicy Bypass -File tools\setup-windows.ps1
powershell -ExecutionPolicy Bypass -File tools\setup-windows.ps1 -Android  # + JDK 17 & Android targets
```

Or manually with winget:

```powershell
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Rustlang.Rustup -e        # then: rustup default stable
winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override "--passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
winget install --id Microsoft.EdgeWebView2Runtime -e   # Tauri desktop (preinstalled on Win11)
winget install --id MSYS2.MSYS2 -e            # then in MSYS2 bash: pacman -Sy make zip
corepack enable                               # pnpm
```

Windows notes:

- Run `make` from **Git Bash or MSYS2 bash**, not cmd/PowerShell
  directly — the Makefile invokes `bash` and uses Unix tools
  (`curl`, `seq`, `zip`).
- Clone into a **short path** (e.g. `C:\dev\groundwork`) and/or enable
  long paths — Rust `target/` paths can exceed 260 characters.
- Android (Expo Gradle builds, and the frozen app): set `JAVA_HOME`
  (Temurin 17 or Android Studio's bundled JBR) and `ANDROID_HOME`
  (your SDK dir, typically `%LOCALAPPDATA%\Android\Sdk`). The frozen
  app additionally needs NDK `27.2.12479018` via Android Studio's SDK
  Manager or `sdkmanager`; the Makefile picks the `windows-x86_64`
  NDK prebuilt automatically (MSYS/Cygwin/Win detection).
- iOS: impossible on Windows (needs macOS + Xcode) — use CI or a Mac.

## Desktop / web — apps/desktop

Browser (data in IndexedDB):

```bash
make install   # once
make dev       # http://127.0.0.1:1420
make build     # production build -> apps/desktop/dist
```

Tauri desktop window (same UI, data in SQLite + photo files via the
Rust core; dev flow starts Vite automatically):

```bash
make tauri        # Vite dev server + Tauri window (Ctrl-C stops both)
make tauri-build  # release binary with embedded web dist
make tauri-bundle # installers for this OS, unsigned (see below)
```

`make tauri-bundle` runs the Tauri bundler (`tauri build --ci --no-sign`,
CLI pinned in the Makefile and fetched via `pnpm dlx`): it builds the web
dist and the release binary, then bundles for the host OS — NSIS `.exe` +
MSI on Windows, `.app` + `.dmg` on macOS, deb/AppImage on Linux — under
`apps/desktop/src-tauri/target/release/bundle/`. The bundles are
**unsigned** (no code-signing identity/certificate is configured, so
SmartScreen/Gatekeeper will warn); signing is a later decision, after the
installers are verified on real machines. The release workflow
(`.github/workflows/release.yml`) calls this same target on
`windows-latest`/`macos-latest` and uploads OS-named artifacts
(`vetcare-desktop-windows-x64-setup.exe`/`.msi`,
`vetcare-desktop-macos-<arch>.dmg`/`-app.tar.gz`); its Linux desktop job
still ships the plain `tauri-build` binary tarball.
Windows CI/dev needs GNU make under Git Bash/MSYS2 bash (see above) —
`windows-latest` does not ship it, so the workflow installs it via
Chocolatey before calling make.

Desktop data: `com.vetclinic.desktop` app-data dir (Linux
`~/.local/share/com.vetclinic.desktop/`, Windows
`%APPDATA%\com.vetclinic.desktop\`, macOS
`~/Library/Application Support/com.vetclinic.desktop/`) — the same
store the retired former desktop shells used, so installs migrate
in place.

> Fixed (2026-12-16, #45): the *release* Tauri binary used to render
> blank on Linux. The cause was build mode, not WebKitGTK/wry: a plain
> `cargo build --release` compiles Tauri in dev mode (no
> `custom-protocol` feature), so the window loads `devUrl`
> (`http://127.0.0.1:1420`) and no `frontendDist` assets are embedded —
> WebKitGTK showed "Could not connect to 127.0.0.1". `make tauri-build`
> now passes `--features custom-protocol` (defined in
> `apps/desktop/src-tauri/Cargo.toml`), which embeds the web dist and
> serves it over `tauri://localhost`. Always build the release binary
> with `make tauri-build`, not a bare `cargo build --release`.

## Mobile — Expo app, apps/mobile (Android + iOS)

One Expo codebase for both phones, running `packages/clinic-core`
(ADR-0046). It is local-first: clinic onboarding on the device first,
sync optional in Settings afterwards — a phone needs no server to be
usable. (The current scaffold still has the ADR-0040 enrollment gate;
replacing it with onboarding is Phase A/2 follow-up work — see
[`multiplatform/10-decision-and-revised-phases.md`](multiplatform/10-decision-and-revised-phases.md).)

Dev server and checks (any dev OS for the JS layer):

```bash
make install                       # once, root workspace
make dev-mobile                    # Expo CLI / Metro dev server
make android                       # installable Android debug APK (below)
make android-release               # unsigned release APK (signing lands with H2)
make ios                           # iOS simulator app, unsigned (macOS only; Xcode)
make lint-mobile typecheck-mobile test-mobile
```

Installable Android builds go through the root make target, which runs
`expo prebuild -p android --clean` (generating `apps/mobile/android`
from `app.json`/`app.config.js` — build output, gitignored) and then
Gradle `assembleDebug` there:

```bash
make install   # once
make android   # prebuild + Gradle debug APK (JDK 17 + Android SDK only;
               # no NDK or Rust Android targets, no Expo account)
adb install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

`make android` prints the APK path when it finishes. The release
`versionName` is sourced from the workspace release version (root
`Cargo.toml` `[workspace.package] version`) by `apps/mobile/app.config.js`
— bump it there, not in `app.json`. iOS builds are generated the same
way (`expo prebuild -p ios`, gitignored) and built with Xcode:
`make ios` produces the unsigned simulator app on a Mac
(`apps/mobile/ios/build/Build/Products/Debug-iphonesimulator/VetCare.app`);
CI uploads it as an artifact. EAS later only if release needs it. The
Expo app's data lives in its sandbox (bundle id `com.vetclinic.mobile`):
Expo SQLite document + photo files.

## Frozen former native apps (legacy — no new features)

### Android — apps/android (any dev OS; see Prerequisites)

The frozen app needs JDK 17, the Android SDK with NDK
`27.2.12479018`, and the Rust Android targets. If needed, export
`ANDROID_HOME` and `JAVA_HOME` (the Makefile defaults to
`~/Android/Sdk` and `~/.jdks/temurin-17`).

```bash
rustup target add aarch64-linux-android x86_64-linux-android
make android-native    # builds the Rust core (.so, both ABIs) + debug APK of the frozen app
adb install -r apps/android/app/build/outputs/apk/debug/app-debug.apk
```

Connect a phone (USB debugging on) or start an emulator before the
`adb install` step. Or open `apps/android/` in Android Studio
and press Run. Minimum Android 8 (API 26). Details:
[`../apps/android/README.md`](../apps/android/README.md).

### iOS — apps/ios (macOS only, legacy)

The frozen iOS app needs macOS with Xcode, plus XcodeGen
(`brew install xcodegen`).

```bash
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios aarch64-apple-darwin
make xcframework-ios
cd apps/ios && xcodegen generate && open VetCare.xcodeproj
```

`make ios-native-build` / `make ios-native-ipa` run the whole frozen-app
build (XCFramework + XcodeGen + `xcodebuild`) non-interactively.

In Xcode: pick a simulator, press **Run** (⌘R). Build only (same
command CI uses):

```bash
cd apps/ios
xcodebuild build -scheme VetCare -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO
```

## Sync server (optional)

The apps work offline without it. Run it when you want devices to sync
(desktop/web via the sync panel; mobile via Settings → Sync, after
onboarding — ADR-0046):

```bash
SYNC_DB=./sync.db SYNC_TOKEN=pick-a-token make sync-server
curl http://127.0.0.1:8787/health
```

Details and options (PostgreSQL, device tokens): [`../server/README.md`](../server/README.md).

## If it does not start

- **Web/desktop, port 1420 busy:** stop the other process using 1420, then retry.
- **Expo mobile dev server:** run `make install` once at the root, then
  `pnpm -C apps/mobile start`. For Gradle device builds check
  `ANDROID_HOME` / `JAVA_HOME` (JDK 17).
- **Frozen Android:** check `ANDROID_HOME`, `JAVA_HOME` and the NDK
  version above, and that both Rust targets are installed.
- **iOS on the wrong OS:** iOS only builds on macOS. Use a Mac, or CI
  (`.github/workflows/ci.yml`).
- **After changing shared strings/design:** run `make generate` once to
  refresh every app's generated files.
