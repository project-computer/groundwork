# contracts/ — what every platform agrees on

The inputs that every app and the server derive from. Nothing here is
code and nothing here ships: `tools/vetcare-codegen` turns `design/` and
`locales/` into each app's native files, and the Rust guards compile the
fixtures in. Editing here + running `make generate` updates all apps at
once; editing a generated copy in an app will be overwritten (and fails
`make generate-check`).

| Path | What | Consumed by |
|---|---|---|
| `fixtures/` | Canonical document shapes (`clinic-document.json`, `pharmacy-document.json`); their top-level arrays are the collection lists | `include_str!` in `vetcare-domain`; read by the storage, server and desktop TS tests |
| `design/tokens.json` | Canonical colors (light+dark), radii, type scale, font stack (prose mapping: `docs/design-system/design-tokens.md`; the web CSS imports the generated file so the two never drift) | codegen, into web `tokens.generated.css`, Android `Tokens.kt` and iOS `GeneratedTokens.swift` |
| `design/fonts/` | LINE Seed Sans TH (woff2 for web, TTF copies for mobile) | the web stylesheet directly; codegen copies the TTFs into Android/iOS |
| `design/icons/` | App icon source | the Tauri shell and packaging |
| `locales/en.po`, `locales/th.po` | All UI strings (English source, Thai translation) | Lingui in `apps/desktop` reads and writes them; codegen derives the Android/iOS strings |

Per-folder editing rules: `fixtures/README.md` and
`locales/README.md`. The fixtures are hand-edited contract; `design/` and
`locales/` are codegen inputs. This folder is *not* part of the Rust
workspace (`crates/vetcare/`) — it is data that codegen and `include_str!`
turn into each platform's resources (ADR-0045).
