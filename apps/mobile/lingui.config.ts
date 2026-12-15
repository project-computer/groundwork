import type { LinguiConfig } from '@lingui/conf'
import { formatter } from '@lingui/format-po'

const config: LinguiConfig = {
  locales: ['en', 'th'],
  sourceLocale: 'en',
  fallbackLocales: { th: 'en' },
  catalogs: [
    {
      // Single-source catalogs shared with the desktop app (see
      // apps/shared/locales/README.md). Mobile strings extract into the
      // same PO files; run `make generate` afterwards for native shells.
      path: '../shared/locales/{locale}',
      include: ['app', 'src'],
      exclude: ['**/*.test.*', '**/*.spec.*'],
    },
  ],
  format: formatter({ lineNumbers: false }),
  compileNamespace: 'es',
}

export default config
