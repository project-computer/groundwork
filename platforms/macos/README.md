# VetCare — macOS (Phase 6)

**Stack:** Swift + SwiftUI/AppKit — the mainstream native macOS stack.
**Core binding:** `core/vetcare-ffi`, packaged as an XCFramework and
wrapped in Swift (`Core/` folder); shares the iOS binding work.
**Local storage:** the shared Rust store (`vetcare-storage`) in
`~/Library/Application Support/com.vetclinic.desktop/` — identical
database and `photos/` layout to the other desktop platforms.

**Status:** authored (Phase 6) — SwiftUI/AppKit sources + XcodeGen
`project.yml`; compiled in CI on macOS (`make xcframework-macos`) and
packaged unsigned in the release workflow. Needs macOS + Xcode to run.

Layout when built: `Sources/{App,Core,Features,DesignSystem}` (split-view
shell, menu commands, multi-window), `Resources/` as on iOS — features:
onboarding, patients, visits, appointments, pharmacy, settings. Theme
from `shared/design/tokens.json`, strings from `shared/locales/`.

UI/requirement parity vs the web app: see `docs/UI-PARITY.md`.
