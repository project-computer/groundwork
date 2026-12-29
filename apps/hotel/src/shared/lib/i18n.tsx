import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { messages as enMessages } from '../../locales/en.mjs'
import { messages as thMessages } from '../../locales/th.mjs'

export const LOCALES = ['en', 'th'] as const
export type Locale = (typeof LOCALES)[number]

export const localeLabel: Record<Locale, string> = {
  en: 'English',
  th: 'ไทย',
}

const STORAGE_KEY = 'hotel.locale'

const isLocale = (value: string | null): value is Locale =>
  value != null && (LOCALES as readonly string[]).includes(value)

const getStoredLocale = (): Locale => {
  if (typeof window === 'undefined') return 'en'
  const stored = window.localStorage.getItem(STORAGE_KEY)
  if (isLocale(stored)) return stored
  const preferred = window.navigator.languages?.find((lang) => lang.toLowerCase().startsWith('th'))
  return preferred ? 'th' : 'en'
}

// Both catalogs are small; loading them up front means switching language is
// synchronous and tests always see real messages.
i18n.load({ en: enMessages, th: thMessages })
i18n.activate(getStoredLocale())

type LocaleContextValue = {
  locale: Locale
  setLocale: (locale: Locale) => void
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: i18n.locale as Locale,
  setLocale: () => {},
})

export const LocaleProvider = ({ children }: { children: ReactNode }) => {
  const [locale, setLocaleState] = useState<Locale>(() => i18n.locale as Locale)

  const setLocale = useCallback((next: Locale) => {
    i18n.activate(next)
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, next)
      document.documentElement.lang = next
    }
    setLocaleState(next)
  }, [])

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale])

  return (
    <LocaleContext.Provider value={value}>
      <I18nProvider i18n={i18n}>{children}</I18nProvider>
    </LocaleContext.Provider>
  )
}

export const useLocale = () => useContext(LocaleContext)
