export type ThemeChoice = 'light' | 'dark' | 'system'

export const THEME_CHOICES: ThemeChoice[] = ['light', 'dark', 'system']

const THEME_KEY = 'hotel.theme'
const THEME_EVENT = 'hotel:theme'
/** Page background per theme, mirrored in index.html's pre-paint metas. */
const THEME_COLORS = { light: '#f7f8f7', dark: '#101310' }

const systemPrefersDark = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-color-scheme: dark)').matches

export const getTheme = (): ThemeChoice => {
  try {
    const stored = window.localStorage.getItem(THEME_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
  } catch {
    // localStorage unavailable — fall through to the system default.
  }
  return 'system'
}

const resolvedTheme = (choice: ThemeChoice = getTheme()): 'light' | 'dark' =>
  choice === 'dark' || (choice === 'system' && systemPrefersDark()) ? 'dark' : 'light'

const syncThemeColor = (dark: boolean) => {
  if (typeof document === 'undefined') return
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = dark ? THEME_COLORS.dark : THEME_COLORS.light
  }
}

/** Reflects the resolved theme on <html> as a `dark`/`light` class. */
export const applyTheme = (choice: ThemeChoice = getTheme()) => {
  const dark = resolvedTheme(choice) === 'dark'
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
  try {
    window.localStorage.setItem(THEME_KEY, choice)
  } catch {
    // Choice stays session-only when persistence is unavailable.
  }
  // Suppress color transitions for one frame so the switch does not smear.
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

/** Re-applies the theme when the OS preference changes while on "system". */
const onSystemThemeChange = () => applyTheme()

export const watchSystemTheme = (): (() => void) => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia('(prefers-color-scheme: dark)')
  query.addEventListener('change', onSystemThemeChange)
  return () => query.removeEventListener('change', onSystemThemeChange)
}
