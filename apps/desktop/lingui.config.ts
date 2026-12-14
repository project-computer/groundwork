import type { LinguiConfig } from '@lingui/conf'
import { formatter } from '@lingui/format-po'

const config: LinguiConfig = {
  locales: ['en', 'th'],
  sourceLocale: 'en',
  // The README promises untranslated Thai falls back to English; strict
  // compilation needs the fallback declared, not just assumed.
  fallbackLocales: { th: 'en' },
  catalogs: [
    {
      // Canonical catalogs live in contracts/locales (Milestone 2 codegen
      // source); Lingui reads/writes them there directly.
      path: '../../contracts/locales/{locale}',
      include: ['src'],
      exclude: ['**/*.test.*', '**/*.spec.*', '**/*.d.ts'],
    },
  ],
  format: formatter({ lineNumbers: false }),
  compileNamespace: 'es',
}

export default config
