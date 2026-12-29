import type { LinguiConfig } from '@lingui/conf'
import { formatter } from '@lingui/format-po'

const config: LinguiConfig = {
  locales: ['en', 'th'],
  sourceLocale: 'en',
  // Untranslated Thai falls back to English.
  fallbackLocales: { th: 'en' },
  catalogs: [
    {
      path: 'src/locales/{locale}',
      include: ['src'],
      exclude: ['**/*.test.*', '**/*.spec.*', '**/*.d.ts'],
    },
  ],
  format: formatter({ lineNumbers: false }),
  compileNamespace: 'es',
}

export default config
