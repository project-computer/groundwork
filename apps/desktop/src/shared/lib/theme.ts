import { isMobilePlatform } from '@/shared/lib/platform'

export type ThemeChoice = 'light' | 'dark' | 'system'

export const THEME_CHOICES: ThemeChoice[] = ['light', 'dark', 'system']

const THEME_KEY = 'clinicbook:theme'

export const themeIsLocked = (): boolean => isMobilePlatform()

const systemPrefersDark = (): boolean => {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

export const getTheme = (): ThemeChoice => {
  if (themeIsLocked()) return 'system'
  try {
    const stored = window.localStorage.getItem(THEME_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
  } catch {}
  return 'system'
}

const resolvedTheme = (choice: ThemeChoice = getTheme()): 'light' | 'dark' => {
  return choice === 'dark' || (choice === 'system' && systemPrefersDark()) ? 'dark' : 'light'
}

const THEME_EVENT = 'vetcare:theme'

const THEME_COLORS = { light: '#f7f8f7', dark: '#101310' }

const syncThemeColor = (dark: boolean) => {
  if (typeof document === 'undefined') return
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = dark ? THEME_COLORS.dark : THEME_COLORS.light
  }
}

export const applyTheme = (choice: ThemeChoice = getTheme()) => {
  const effective = themeIsLocked() ? 'system' : choice
  const dark = resolvedTheme(effective) === 'dark'
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.classList.toggle('light', !dark)
  syncThemeColor(dark)
}

export const subscribeTheme = (listener: () => void): (() => void) => {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(THEME_EVENT, listener)
  return () => window.removeEventListener(THEME_EVENT, listener)
}

export const setTheme = (choice: ThemeChoice) => {
  if (themeIsLocked()) return
  try {
    window.localStorage.setItem(THEME_KEY, choice)
  } catch {}
  const root = document.documentElement
  root.classList.add('theme-switching')
  applyTheme(choice)
  void root.offsetWidth
  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => root.classList.remove('theme-switching'))
  } else {
    root.classList.remove('theme-switching')
  }
  window.dispatchEvent(new Event(THEME_EVENT))
}

const onSystemThemeChange = () => applyTheme()

export const watchSystemTheme = (): () => void => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia('(prefers-color-scheme: dark)')
  query.addEventListener('change', onSystemThemeChange)
  return () => query.removeEventListener('change', onSystemThemeChange)
}
