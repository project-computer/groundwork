# Canonical locales (VetCare web)

`en.po` (source) and `th.po` are the Lingui catalogs for `apps/web`; its
`lingui.config.ts` reads and writes them directly. Untranslated Thai falls
back to English (`fallbackLocales` in the config).

To change a string: edit the English source in the web components
(`<Trans>` / `t` macros), run `pnpm --filter @vetcare/web i18n:extract`,
fill `msgstr` in `th.po`, then `pnpm --filter @vetcare/web i18n:compile`.

The hotel back office keeps its own catalogs in `apps/hotel/src/locales/`.
