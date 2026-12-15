# Shared design assets

Canonical look-and-feel inputs. Edit here, run `make generate` —
never edit the generated per-app outputs.

- `tokens.json` — semantic colors (light + dark), radii, shadows, and
  the font stack. Generates: web `tokens.generated.css`, Android
  `Tokens.kt` (Material 3 scheme), iOS `GeneratedTokens.swift`.
  Extracted originally from the web stylesheet's `:root`/`.dark`;
  the web CSS now imports the generated file so the two never drift.
  Prose mapping: `docs/design-system/design-tokens.md`.
- `fonts/` — LINE Seed Sans TH (self-hosted, offline): woff2 for web,
  TTF copies generated into Android `res/font/` and iOS `Resources/Fonts/`.
- `icons/` — source app icon (`icon.png`), used by the Tauri shell
  and packaging.
