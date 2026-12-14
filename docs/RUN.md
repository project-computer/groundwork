# How to run each platform

Three apps (ADR-0036): **groundwork-desktop** (web + Tauri desktop),
**groundwork-android**, **groundwork-ios** — plus the shared Rust core
(`core/`) and sync server (`server/`). All commands run from the repo
root; `make help` lists every target.

| App | Run | Needs |
|---|---|---|
| Desktop/web | `make install`, then `make dev` → <http://localhost:1420> | Node 20+, pnpm |
| Desktop window | `make tauri` (starts Vite + Tauri) | Rust, GTK/WebKit dev libs on Linux |
| Android | `make android`, then install the APK | Linux, JDK 17, Android SDK/NDK |
| iOS | Open in Xcode, press Run | **macOS only:** Xcode, XcodeGen |

Common first step (needed once, for the web/desktop app):

```bash
make install   # pnpm install inside groundwork-desktop
```

You also need Rust stable and GNU `make`. iOS cannot be built on
Linux/Windows — that step runs on a Mac (or in CI).

## Desktop / web — groundwork-desktop

Browser (data in IndexedDB):

```bash
make install   # once
make dev       # http://127.0.0.1:1420
make build     # production build -> groundwork-desktop/dist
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

> Known issue (Dec 2026): the *release* Tauri binary renders blank
> on Linux with WebKitGTK 2.54 + wry 0.58 (reproduced with a minimal
> spike app; dev mode via `make tauri` works). Windows/macOS use
> different WebViews and are unaffected in principle — verify there.

## Android — groundwork-android (build on Linux)

Needs JDK 17, the Android SDK with NDK `27.2.12479018`, and the Rust
Android targets. If needed, export `ANDROID_HOME` and `JAVA_HOME`
(the Makefile defaults to `~/Android/Sdk` and `~/.jdks/temurin-17`).

```bash
rustup target add aarch64-linux-android x86_64-linux-android
make android    # builds the Rust core (.so, both ABIs) + debug APK
adb install -r groundwork-android/app/build/outputs/apk/debug/app-debug.apk
```

Connect a phone (USB debugging on) or start an emulator before the
`adb install` step. Or open `groundwork-android/` in Android Studio
and press Run. Minimum Android 8 (API 26).

## iOS — groundwork-ios (macOS only)

Needs macOS with Xcode, plus XcodeGen (`brew install xcodegen`).

```bash
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios aarch64-apple-darwin
make xcframework-ios
cd groundwork-ios && xcodegen generate && open VetCare.xcodeproj
```

In Xcode: pick a simulator, press **Run** (⌘R).

Build only (same command CI uses):

```bash
cd groundwork-ios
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
