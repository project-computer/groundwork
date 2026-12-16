# 0036 — Tauri desktop, native mobile UI, one shared Rust core

- Status: accepted
- Date: 2026-12-14
- Amends: ADR-0034 (native apps per platform on a shared Rust core)
- Plan: `docs/PLAN.md`; platform layout: `docs/platforms.md`

## Context

ADR-0034 replaced the single web UI in platform shells with a fully
native UI per platform. All six shells shipped, but the cost is now
visible in `docs/UI-PARITY.md`: every feature (POS cart, reports,
calendar, visit review, localization) is implemented once per UI
surface, surfaces lag each other (Windows reporting, full TH form
labels outside Android), and look-and-feel drift has to be chased per
shell (e.g. the Linux GTK theme overriding token colors).

Two asymmetries drive this amendment:

- **Desktop gains little from native shells.** There is no camera,
  barcode, background-execution, or OS-notification requirement that
  a WebView cannot serve adequately, while desktop/web consistency is
  free with Tauri: the same React app, the same store, only the
  persistence adapter differs (IndexedDB in the browser, SQLite +
  photo files under Tauri commands).
- **Mobile loses a lot under Tauri.** The daily clinic-floor features
  are exactly the ones a WebView serves worst: photo capture for
  visits, barcode receive/dispense at the pharmacy shelf, background
  sync, appointment/follow-up reminders, share/open-in file flows,
  biometric unlock, and smooth long lists. The "feeling" problem
  (scroll jank, gestures, back behavior, plugin camera/barcode UX)
  is structural to the WebView, not a CSS fix.

A spike on the development machine (Linux, Tauri 2 / wry /
WebKitGTK 2.54.4, 2026-12-14) checked the main desktop risk: Thai
input into `<input>` and `contenteditable` via the normal GNOME Thai
XKB layout works, combining marks shape correctly, and scrolling a
500-row list is fine (X11 session; the Wayland/IBus text-input path
still needs a short manual check — see Follow-ups). Linux likely has
few end users, but it is the development desktop, so this mattered.

## Decision

- **Desktop (Windows, macOS, Linux): Tauri 2 shell hosting the
  existing `apps/desktop` React app.** A thin Rust command layer
  over `apps/core/vetcare-storage` (the code extracted from the original
  Tauri shell in ADR-0034 — same database, same
  `com.vetclinic.desktop` data directory, installs migrate in
  place). The browser/PWA build is unchanged. No new desktop UI
  code: desktop web and desktop local are the same UI by
  construction.
- **Mobile (Android, iOS): native UI continues** — Kotlin/Jetpack
  Compose and Swift/SwiftUI on the shared Rust core via
  `vetcare-ffi`, per ADR-0034/0035 (typed core actions, generated
  bindings, version handshake). Native is justified by photo
  capture, continuous barcode scanning, background sync
  (WorkManager / background tasks), exact local notifications
  (appointment and follow-up reminders), share/open-in flows,
  biometrics, and list performance.
- **Native desktop shells are frozen.** `platforms/linux` (GTK),
  `platforms/windows` (WinUI 3), and `platforms/macos` (Swift) get
  no new features. They keep building until the Tauri desktop passes
  the install/upgrade/backup-restore trial on all three OSes, then
  the shell directories and their CI jobs are deleted.
  `apps/ios/apple-shared` continues serving iOS only.
- **Unchanged:** the shared Rust core (`apps/core/`), the one Rust sync
  server (`server/`, ADR-0032 contract), design tokens and codegen
  (`shared/`, `make generate`), and all on-device data formats.
- UI surfaces going forward: **three** — React (web + Tauri
  desktop), Android, iOS. Every feature is implemented at most
  three times, and desktop features once.

## Consequences

- Desktop/web look-and-feel cannot drift; desktop bugs are fixed in
  the one React app.
- Feature cost drops from up to six implementations to three
  (desktop/web, Android, iOS). Mobile remains two native UIs — the
  accepted cost of the mobile features above.
- The Tauri command surface is a new maintained seam, but it is
  thin: commands call the same storage engine the FFI exposes, no
  business rules in the shell.
- Tauri/Linux risks remain: WebKitGTK quirks and performance tail,
  and the unverified Wayland/IBus Thai-input path. Windows
  (WebView2) and macOS (WKWebView) are the primary desktop targets.
- Packaging/signing for desktop consolidates on the Tauri bundler
  instead of three native toolchains (MSIX, GTK/AppImage, Xcode).

## Follow-ups

1. Restore the Tauri shell (`src-tauri` over `apps/core/vetcare-storage`)
   and a `make tauri` target; prove install/upgrade/backup-restore
   on Windows/macOS/Linux against the frozen native shells' data.
2. Manual Wayland check on the dev machine: Thai typing in the
   Tauri spike under the native Wayland session.
3. After the 1-week clinic trial on Tauri desktop, delete
   `platforms/linux`, `platforms/windows`, `platforms/macos` and
   their CI/release jobs; update `docs/platforms.md` layout.

## Status update (Dec 14, same day)

- Follow-up 1 done: Tauri shell restored at
  `apps/desktop/src-tauri` (thin commands over the storage
  engine; TS adapters branch on `isTauriRuntime()`), `make tauri` /
  `make tauri-build` added. Dev-mode verified (window renders the
  web UI, SQLite store created in the shared data dir). Release
  mode on Linux/WebKitGTK 2.54 renders blank (also reproduced with
  a minimal spike app — upstream wry asset-serving issue, not
  app-specific); Windows/macOS release verification still pending.
- Follow-up 3 done early: native desktop shells and their
  CI/Makefile/codegen outputs deleted Dec 14 (uncommitted WIP
  snapshotted to a patch outside the repo first). Apps renamed to
  `apps/desktop` / `apps/android` / `apps/ios`
  in this one repo; a true multi-repo split can follow via subtree
  once the layout settles.
- Follow-up 2 (Wayland Thai typing) still open — 2-minute manual
  check in a Wayland session.

## Status update (2026-12-16) — blank Linux release window resolved (#45)

- Root cause found: not an upstream WebKitGTK/wry asset-serving bug.
  A plain `cargo build --release` (what `make tauri-build` used to
  run) compiles the `tauri` crate in dev mode — `tauri::is_dev()` is
  `!cfg!(feature = "custom-protocol")`, and that feature is not in
  tauri's defaults; the Tauri CLI normally enables it, bare cargo
  does not. In dev mode the app URL is `devUrl`
  (`http://127.0.0.1:1420`) and `tauri-build` embeds no `frontendDist`
  assets, so the "release" binary showed WebKitGTK's
  "Could not connect to 127.0.0.1: Connection refused" page. A minimal
  spike built the same cargo-only way reproduces it identically.
- Versions checked 2026-12-16: lockfile tauri 2.13.0 / wry 0.58.2 /
  tauri-runtime-wry 2.13.0 on WebKitGTK 2.54.4. wry 0.58.2 is the
  latest stable wry; tauri 2.13.1 / tauri-runtime-wry 2.14.0 exist but
  still depend on wry 0.58.2, and no upgrade is needed — the same
  versions render correctly once built in release (custom-protocol)
  mode.
- Fix: `apps/desktop/src-tauri/Cargo.toml` defines a
  `custom-protocol` feature forwarding to `tauri/custom-protocol`
  (deliberately not default, so `make tauri` dev runs keep loading
  the Vite server), and `make tauri-build` passes
  `--features custom-protocol`. The CI desktop job and the release
  workflow both call `make tauri-build`, so they pick the fix up;
  previously built Linux binaries were dev-mode builds pointing at
  `devUrl`.
- Verified 2026-12-16 on the Linux dev machine (WebKitGTK 2.54.4):
  `make tauri-build` succeeds; the release binary renders the full
  UI (the pre-fix binary showed the connection-refused page under
  the same conditions); with a fresh data directory the clinic was
  created and a patient registered in the release window, and both
  were still there after restarting the binary. Screenshot capture
  used the X11/XWayland backend; a native Wayland-session window
  screenshot was not captured (the window was occluded in the
  desktop-wide portal capture, which was discarded).
