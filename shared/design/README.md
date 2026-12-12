# Shared design assets

- `tokens.json` — canonical semantic colors (light + dark), radii,
  shadows, and the font stack. Every platform generates its native theme
  from this file (web `@theme` block, Android Material 3 color scheme,
  SwiftUI/AppKit colors, WinUI resources, GTK/libadwaita CSS).
  Extracted in Phase 0 from `apps/clinic/src/shared/styles/index.css`
  (`:root` / `.dark`); Phase 1 makes this file generate the web block so
  the two never drift. Prose mapping: `docs/design-system/design-tokens.md`.
- Fonts — LINE Seed Sans TH (self-hosted, offline) currently lives at
  `apps/clinic/src/assets/fonts/`; Phase 1 moves the woff2 files here
  (`shared/design/fonts/`) and every platform bundles from there.
- Icons — source icon set lands here when the first native platform
  needs platform icon variants (Phase 2+).
