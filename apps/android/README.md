# VetCare — Android (Phase 2)

**Stack:** Kotlin + Jetpack Compose (Material 3) — the mainstream native
Android stack.
**Core binding:** `crates/vetcare/ffi` (UniFFI-generated Kotlin
bindings; `.so` built per ABI with the NDK clang into `jniLibs/` by
`make android-lib`).
**Local storage:** the shared Rust store (`vetcare-storage`) opening
SQLite + `photos/` in the app data directory — identical to desktop.

**Status:** done (Phase 2) — `make android` builds the debug APK locally
and in CI (`assembleDebug`); the release workflow builds/signs the release APK.

Layout: `app/src/main/java/com/vetcare/{core,ui}` (Engine wrapper +
one screen file per feature), `res/values` (EN) + `res/values-th` (TH)
generated from `contracts/locales/`, Material 3 theme generated from
`contracts/design/tokens.json`. Run/build: see `docs/RUN.md`.

UI/requirement parity vs the web app: see `docs/platforms.md` (§ Parity).

## Installing the release APK

Download `VetCare_<v>_arm64.apk` from the GitHub release and open it on
an arm64 Android phone (Android 8 / API 26+); enable "install via this
source" when prompted. The shipped APK is **signed** — an unsigned APK
will not install. It is lean (arm64-only, stripped native libs, ~24 MB):
the release workflow strips the `.so` files, drops non-arm64 ABIs,
repackages with stored libs/`resources.arsc`, zipaligns, and signs with
the stable release keystore.

Signing key: the release keystore lives on the dev machine at
`~/.vetcare/vetcare-release.keystore` (password in
`~/.vetcare/keystore-password.txt`) and in GitHub Actions secrets
(`ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS=vetcare`). Back both files up somewhere safe — losing
the key means every installed copy must be uninstalled before a future
update can install. Do not commit the keystore or password.
