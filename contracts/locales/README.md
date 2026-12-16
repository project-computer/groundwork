# Canonical locales (single source for all apps)

`en.po` (source) and `th.po` are the one catalog set. The web/desktop
app's Lingui config (`apps/desktop/lingui.config.ts`) reads/writes
them directly; `make generate` (`tools/vetcare-codegen`) derives the
Android `strings.xml` and iOS `Localizable.xcstrings` from these
files. Untranslated Thai falls back to English everywhere.

To change a string: edit the English source in the web components
(`<Trans>`/`t` macros), run `make i18n-extract`, fill `msgstr` in
`th.po`, then `make generate`. Native-only strings (Android/iOS
chrome with no web counterpart) are added to the PO files by the
codegen key list — see `tools/vetcare-codegen/README.md`.

## Mobile strings (Expo)

Mobile uses the runtime lookup in `apps/mobile/src/lib/i18n.ts`
(`translate('English source')` over the compiled `en.mjs`/`th.mjs`,
Phase 0 spike T0.3) — no Lingui macro transform. Strings already in
the web catalog (e.g. `Patients`, `Sync now`) need nothing new; every
other mobile string is added by hand:

1. Pass a plain string literal inline at the call site, e.g.
   `translate('Server address')`. Never pass a variable, a map lookup,
   or an interpolated template: the completeness test
   (`apps/mobile/src/lib/__tests__/i18n-completeness.test.ts`) scans
   `apps/mobile/app` and `apps/mobile/src` (excluding `__tests__`) and
   would fail on anything it cannot read literally.
2. Add the entry to both PO files in sorted position, in the usual
   style: a `#. mobile-only (apps/mobile): Thai translation pending
   review` translator comment, `#: apps/mobile/…` anchors naming the
   call-site files, `msgstr` equal to the `msgid` in `en.po`, and in
   `th.po` a Thai `msgstr` — or `msgstr ""` when no translation exists
   yet (keep the pending-review comment; empty Thai falls back to
   English and the completeness test reports it as a warning, not a
   failure). Do **not** expect `make i18n-extract` to create these
   entries: it only scans `apps/desktop/src` and runs with `--clean`,
   so it prunes mobile-only entries as obsolete. After an extract for
   web strings, check the PO diff and restore any mobile-only entries
   it removed before committing.
3. Run `make i18n-compile` (strict) and commit the regenerated
   `en.mjs`/`th.mjs` — mobile reads the compiled catalogs, so a
   PO-only change is invisible at runtime until compiled.
4. Run `make generate` and commit any drift: the iOS
   `Localizable.xcstrings` derives from every PO entry.
5. Run `make test-mobile`. The completeness test fails, naming each
   missing string and its call sites, until step 2–3 are done;
   strings with empty Thai are listed as `console.warn` warnings.
