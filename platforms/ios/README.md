# VetCare — iOS (Phase 3)

**Stack:** Swift + SwiftUI — the mainstream native iOS stack.
**Core binding:** `core/vetcare-ffi`, packaged as an XCFramework and
wrapped in Swift (`Core/` folder).
**Local storage:** the shared Rust store (`vetcare-storage`) in the App
Sandbox container — identical database and `photos/` layout to desktop.

**Status:** authored (Phase 3) — SwiftUI sources + XcodeGen `project.yml`;
compiled in CI on macOS (`make xcframework-ios`, iOS Simulator build) and
packaged unsigned in the release workflow. Needs macOS + Xcode to run.

Layout when built: `Sources/{App,Core,Features,DesignSystem}`,
`Resources/{Assets.xcassets,Localizable.xcstrings (EN/TH),fonts}` —
features: onboarding, patients, visits, appointments, pharmacy, settings.
Theme from `shared/design/tokens.json`, strings from `shared/locales/`.

UI/requirement parity vs the web app: see `docs/UI-PARITY.md`.
