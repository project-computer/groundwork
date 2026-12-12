# VetCare — Windows (Phase 4)

**Stack:** C# + WinUI 3 (Windows App SDK, Fluent) — the mainstream
native Windows stack.
**Core binding:** `core/vetcare-ffi` (`vetcare_ffi.dll`) via P/Invoke or
UniFFI-generated C# bindings.
**Local storage:** the shared Rust store (`vetcare-storage`) in
`%APPDATA%\com.vetclinic.desktop\` (`clinic.db`, `photos/`, `snapshots/`)
— identical to the Tauri build's data directory, so existing installs
migrate in place.

**Status:** authored (Phase 4) — WinUI 3 sources + MSIX manifest;
compiled/published in CI on windows-latest (`dotnet publish`, release
workflow zips it). Needs Windows + the Windows SDK to run.

Layout when built: `VetCare.sln` → `VetCare.Windows/{App,Core,Features,
Styles,Strings}` — features: onboarding, patients, visits, appointments,
pharmacy, settings. Fluent theme from `shared/design/tokens.json`,
strings (`en-US`/`th-TH` `.resw`) from `shared/locales/`.

UI/requirement parity vs the web app: see `docs/UI-PARITY.md`.
