# apps/shared/ — single-source look & language (not code)

Non-code inputs every app is generated from. Editing here + running
`make generate` updates all apps at once; editing a generated copy
in an app will be overwritten (and fails `make generate-check`).

| Path | What |
|---|---|
| `design/tokens.json` | Canonical colors (light+dark), radii, type scale, font stack |
| `design/fonts/` | LINE Seed Sans TH fonts (woff2 for web, TTF copies for mobile) |
| `design/icons/` | App icon source |
| `locales/en.po`, `locales/th.po` | All UI strings (English source, Thai translation) |

Generated outputs (by `apps/tools/vetcare-codegen`): web
`tokens.generated.css`, Android `strings.xml` + `Tokens.kt`, iOS
`Localizable.xcstrings` + `GeneratedTokens.swift`, plus UniFFI
bindings. See `design/README.md` and `locales/README.md` for the
per-folder editing rules. This folder is *not* part of the Rust
`apps/core/` workspace — it's data that codegen turns into each app's
native resources.
