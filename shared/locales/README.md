# Shared locales — canonical catalog location (from Phase 1)

English (`en`, source) and Thai (`th`) UI strings for **every** platform
live here as one catalog set (`en.po` / `th.po`); each platform phase
generates its native catalogs from these files (web: Lingui PO bundles,
Android: `values/` + `values-th/`, iOS/macOS: `.xcstrings`,
Windows: `.resw`, Linux: gettext).

Until Phase 1 the shipping catalogs remain at
`apps/clinic/src/locales/{en,th}/messages.po` (the legacy app still
builds from them). Phase 1 moves them here and repoints
`lingui.config.ts`; do not fork the catalogs in both places.
