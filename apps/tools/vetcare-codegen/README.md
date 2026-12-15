# vetcare-codegen — apps/shared/ → per-app generated files

Run: `make generate` (repo root). Drift check: `make generate-check`
(CI fails if outputs differ from sources).

Inputs: `apps/shared/design/tokens.json`, `apps/shared/locales/{en,th}.po`,
`apps/shared/design/fonts/*.ttf`.

Outputs:

| App | Files |
|---|---|
| Web/desktop | `apps/desktop/src/shared/styles/tokens.generated.css` |
| Android | `apps/android/app/src/main/res/values{,-th}/strings.xml`, `…/java/com/vetcare/design/Tokens.kt`, font TTFs in `res/font/` |
| iOS | `apps/ios/Resources/Localizable.xcstrings`, `apps/ios/apple-shared/…/Core/GeneratedTokens.swift`, font TTFs in `Resources/Fonts/` |

`make generate` additionally rebuilds the UniFFI bindings
(Kotlin/Swift) from `apps/core/vetcare-ffi` — that part lives in the
Makefile, not here. Never hand-edit generated outputs; change the
source in `apps/shared/` (or a token/string in code) and regenerate.
