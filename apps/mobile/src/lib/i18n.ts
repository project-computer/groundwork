import { setupI18n, type MessageDescriptor } from '@lingui/core'
import type { TokenStorePort } from '@groundwork/clinic-core'
import { messages as enMessages } from '../../../../contracts/locales/en.mjs'
import { messages as thMessages } from '../../../../contracts/locales/th.mjs'

export type MobileLocale = 'en' | 'th'

const catalogs: Record<MobileLocale, Record<string, string[]>> = {
  en: enMessages as Record<string, string[]>,
  th: thMessages as Record<string, string[]>,
}

export const i18n = setupI18n({ locale: 'en', messages: catalogs })

let activeLocale: MobileLocale = 'en'

export const activateLocale = (locale: MobileLocale): void => {
  activeLocale = locale
  i18n.activate(locale)
}

export const currentLocale = (): MobileLocale => activeLocale

export const deviceDefaultLocale = (): MobileLocale => {
  const tag = Intl.DateTimeFormat().resolvedOptions().locale
  return tag.toLowerCase().startsWith('th') ? 'th' : 'en'
}

const LOCALE_KEY = 'vetcare:mobile:locale:v1'

export const loadLocale = async (store: TokenStorePort): Promise<MobileLocale> => {
  const saved = await store.getToken(LOCALE_KEY)
  return saved === 'th' || saved === 'en' ? saved : deviceDefaultLocale()
}

export const saveLocale = async (store: TokenStorePort, locale: MobileLocale): Promise<void> => {
  await store.setToken(LOCALE_KEY, locale)
}

let idBySource: Map<string, string> | null = null
const sourceId = (message: string): string => {
  idBySource ??= new Map(Object.entries(catalogs.en).map(([id, values]) => [values[0], id]))
  return idBySource.get(message) ?? message
}

export const translate = (message: string, values?: Record<string, unknown>): string => {
  const id = sourceId(message)
  const descriptor: MessageDescriptor = { id, message }
  return values ? i18n._(id, values) : i18n._(descriptor)
}
