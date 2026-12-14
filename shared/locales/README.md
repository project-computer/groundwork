# Canonical locales (single source for all 6 platforms)

`en.po` (source) and `th.po` are the one catalog set. The web app's
Lingui config (`groundwork-desktop/lingui.config.ts`) reads/writes them
directly; `make generate` (tools/vetcare-codegen) derives the Android
strings.xml, Apple xcstrings, Windows resw, and Linux string table
from these files. To change a string: edit the English source in the
web components (`<Trans>`/`t` macros), run `make i18n-extract`, fill
`msgstr` in `th.po`, then `make generate`. Untranslated Thai falls
back to English everywhere.
