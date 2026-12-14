# VetCare — iOS (Phase 3)

**Stack:** Swift + SwiftUI — the mainstream native iOS stack.
**Core binding:** `apps/core/vetcare-ffi`, packaged as an XCFramework and
wrapped in Swift (`Core/` folder).
**Local storage:** the shared Rust store (`vetcare-storage`) in the App
Sandbox container — identical database and `photos/` layout to desktop.

**Status:** authored (Phase 3) — SwiftUI sources + XcodeGen `project.yml`;
compiled in CI on macOS (`make xcframework-ios`, iOS Simulator build) and
packaged unsigned in the release workflow. Needs macOS + Xcode to run.

Layout: `Sources/App` is the thin app host; the implementation is the
`apple-shared/` Swift package (see its README) — onboarding, patients,
visits, appointments, pharmacy, settings. `Resources/` holds the
generated `Localizable.xcstrings` (EN/TH) and bundled fonts. Theme
from `apps/shared/design/tokens.json`, strings from `apps/shared/locales/`.
Run/build: see `docs/RUN.md` (macOS + Xcode only).

UI/requirement parity vs the web app: see `docs/UI-PARITY.md`.
