# VetCare — Android (Phase 2)

**Stack:** Kotlin + Jetpack Compose (Material 3) — the mainstream native
Android stack.
**Core binding:** `core/vetcare-ffi` (C-ABI → JNI/Kotlin wrappers or
UniFFI-generated bindings; `.so` built with `cargo-ndk` into `jniLibs/`).
**Local storage:** the shared Rust store (`vetcare-storage`) opening
SQLite + `photos/` in the app data directory — identical to desktop.

**Status:** done (Phase 2) — `make android` builds the debug APK locally
and in CI (`assembleDebug`); the release workflow builds/signs the release APK.

Layout when built: `app/src/main/kotlin/com/vetcare/{app,core,features,ui}`,
`res/values` (EN) + `res/values-th` (TH) generated from `shared/locales/`,
Material 3 theme generated from `shared/design/tokens.json`.

UI/requirement parity vs the web app: see `docs/UI-PARITY.md`.
