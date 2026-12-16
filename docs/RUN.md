# How to run each platform

Three apps (ADR-0036): **apps/desktop** (web + Tauri desktop),
**apps/android**, **apps/ios** — plus the shared Rust core
(`crates/vetcare/`) and sync server (`server/`). All commands run from the repo
root; `make help` lists every target.

| App | Run | Needs |
|---|---|---|
| Desktop/web | `make install`, then `make dev` → <http://localhost:1420> | Node 20+, pnpm |
| Desktop window | `make tauri` (starts Vite + Tauri) | Rust + per-OS desktop deps below |
| Android | `make android`, then install the APK | JDK 17, Android SDK/NDK (any dev OS) |
| iOS | Open in Xcode, press Run | **macOS only:** Xcode, XcodeGen |

Common first step (needed once, for the web/desktop app):

```bash
make install   # pnpm install (root workspace)
```

You also need Rust stable and GNU `make`. iOS cannot be built on
Linux/Windows — that step runs on a Mac (or in CI).

## Prerequisites by OS

Common to all: **Node 20+**, **pnpm** (`corepack enable`), **Rust
stable** (rustup), **GNU make** running under a **bash** shell
(the Makefile sets `SHELL := bash`).

### Linux (Ubuntu/Debian)

```bash
sudo apt install build-essential pkg-config curl
# Tauri desktop build deps:
sudo apt install libwebkit2gtk-4.1-dev libsoup-3.0-dev libgtk-3-dev librsvg2-dev
# Android only: JDK 17 + Android SDK/NDK 27.2.12479018 (see Android section)
```

### macOS

```bash
brew install node pnpm rustup make   # GNU make: brew's is newer than Apple's
# Desktop (Tauri) needs Xcode Command Line Tools: xcode-select --install
# iOS only: Xcode.app + brew install xcodegen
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
- Android: set `JAVA_HOME` (Temurin 17 or Android Studio's bundled
  JBR) and `ANDROID_HOME` (your SDK dir, typically
  `%LOCALAPPDATA%\Android\Sdk`); install NDK `27.2.12479018` via
  Android Studio's SDK Manager or `sdkmanager`. The Makefile picks
  the `windows-x86_64` NDK prebuilt automatically (MSYS/Cygwin/Win
  detection).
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
```

Desktop data: `com.vetclinic.desktop` app-data dir (Linux
`~/.local/share/com.vetclinic.desktop/`, Windows
`%APPDATA%\com.vetclinic.desktop\`, macOS
`~/Library/Application Support/com.vetclinic.desktop/`) — the same
store the retired native desktop shells used, so installs migrate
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

## Android — apps/android (any dev OS; see Prerequisites)

Needs JDK 17, the Android SDK with NDK `27.2.12479018`, and the Rust
Android targets. If needed, export `ANDROID_HOME` and `JAVA_HOME`
(the Makefile defaults to `~/Android/Sdk` and `~/.jdks/temurin-17`).

```bash
rustup target add aarch64-linux-android x86_64-linux-android
make android    # builds the Rust core (.so, both ABIs) + debug APK
adb install -r apps/android/app/build/outputs/apk/debug/app-debug.apk
```

Connect a phone (USB debugging on) or start an emulator before the
`adb install` step. Or open `apps/android/` in Android Studio
and press Run. Minimum Android 8 (API 26).

## iOS — apps/ios (macOS only)

Needs macOS with Xcode, plus XcodeGen (`brew install xcodegen`).

```bash
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios aarch64-apple-darwin
make xcframework-ios
cd apps/ios && xcodegen generate && open VetCare.xcodeproj
```

In Xcode: pick a simulator, press **Run** (⌘R).

Build only (same command CI uses):

```bash
cd apps/ios
xcodebuild build -scheme VetCare -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO
```

## Sync server (optional)

The apps work offline without it. Run it when you want devices to sync:

```bash
SYNC_DB=./sync.db SYNC_TOKEN=pick-a-token make sync-server
curl http://127.0.0.1:8787/health
```

Details and options (PostgreSQL, device tokens): [`../server/README.md`](../server/README.md).

## If it does not start

- **Web/desktop, port 1420 busy:** stop the other process using 1420, then retry.
- **Android:** check `ANDROID_HOME`, `JAVA_HOME` and the NDK version above,
  and that both Rust targets are installed.
- **iOS on the wrong OS:** iOS only builds on macOS. Use a Mac, or CI
  (`.github/workflows/ci.yml`).
- **After changing shared strings/design:** run `make generate` once to
  refresh every app's generated files.
