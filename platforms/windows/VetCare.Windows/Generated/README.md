# Generated bindings (Windows)

Status: the Windows shell calls the core through the C ABI in
`Core/NativeEngine.cs` (P/Invoke over `vetcare_ffi.dll`, JSON envelope
with stable error codes). UniFFI C# bindings (`uniffi-bindgen-cs`) are
not in the toolchain yet, so generated DTOs do not land here today —
this folder is where they will live when that generator is adopted,
mirroring `platforms/android/.../uniffi/vetcare_ffi/` (Kotlin) and
`platforms/apple-shared/.../Generated/vetcare_ffi.swift` (Swift).
Theme tokens in `Styles/Tokens.xaml` and strings in
`Strings/{en-US,th-TH}/Resources.resw` ARE generated (by
`tools/vetcare-codegen` via `make generate`).
