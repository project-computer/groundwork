# vetcare-ffi — UniFFI bridge for Android & iOS

Exposes `vetcare-storage`'s `Engine` to Kotlin and Swift:

- `src/lib.rs` — `UniEngine` (open/load/apply/save/photos/backup/sync)
  with a version handshake at open, stable error codes beside
  messages, and `catch_unwind` guards so a Rust panic can never cross
  into a mobile app.
- `src/bin/uniffi-bindgen` — the generator binary `make generate`
  runs to produce:
  - Kotlin bindings → `apps/android/app/src/main/java/uniffi/`
  - Swift bindings → `apps/ios/apple-shared/Sources/VetCareAppleKit/Generated/`

Built as `libvetcare_ffi.so` for Android (`make android-lib`, NDK
clang per ABI) and as an XCFramework for iOS (`make xcframework-ios`,
macOS only). The FFI surface is additive-only once shipped; shells
send typed actions and adopt the returned document (ADR-0035).
