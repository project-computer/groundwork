# apps/shared/ — shared VetCare inputs (not a package)

Data shared by the VetCare web UI (`apps/web`). The hotel app has its own
catalogs in `apps/hotel/src/locales/` and uses the `@vetcare/design-tokens`
workspace package.

| Path | What |
|---|---|
| `clinic-core/` | Platform-free domain logic, reducers and sync protocol, imported by `apps/web` through the `@clinic-core/*` path alias |
| `design/tokens.json`, `design/fonts/`, `design/icons/` | Canonical colors, radii, type scale, LINE Seed Sans TH fonts and the app icon; `apps/web/src/shared/styles/tokens.generated.css` is the generated CSS copy |
| `locales/en.po`, `locales/th.po` | Canonical Lingui catalogs for `apps/web` (English source, Thai translation) |

See `design/README.md` and `locales/README.md` for the per-folder editing
rules.
