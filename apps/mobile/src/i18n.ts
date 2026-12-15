import { setupI18n } from '@lingui/core'
import { messages as enMessages } from '../../shared/locales/en.mjs'
import { messages as thMessages } from '../../shared/locales/th.mjs'

export type Locale = 'en' | 'th'

export const i18n = setupI18n({
  locale: 'en',
  locales: ['en', 'th'],
  messages: { en: enMessages, th: thMessages },
})

export const activateLocale = (locale: Locale): void => {
  i18n.activate(locale)
}
