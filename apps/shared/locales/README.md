# Canonical locales (single source for all apps)

`en.po` (source) and `th.po` are the one catalog set. The web/desktop
app's Lingui config (`apps/desktop/lingui.config.ts`) reads/writes
them directly; `make generate` (apps/tools/vetcare-codegen) derives the
Android `strings.xml` and iOS `Localizable.xcstrings` from these
files. Untranslated Thai falls back to English everywhere.

To change a string: edit the English source in the web components
(`<Trans>`/`t` macros), run `make i18n-extract`, fill `msgstr` in
`th.po`, then `make generate`. Native-only strings (Android/iOS
chrome with no web counterpart) are added to the PO files by the
codegen key list — see `apps/tools/vetcare-codegen/README.md`.
