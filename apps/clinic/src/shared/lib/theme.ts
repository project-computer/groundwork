import { isMobilePlatform } from '@/shared/lib/platform'

export type ThemeChoice = 'light' | 'dark' | 'system'

export const THEME_CHOICES: ThemeChoice[] = ['light', 'dark', 'system']

const THEME_KEY = 'clinicbook:theme'

/**
 * Android paints the status-bar icons to match the system theme, not the
 * WebView. Forcing "system" on mobile keeps the app and the status bar in
 * agreement without a native bridge (issue 0004); the toggle is hidden there.
 */
export const themeIsLocked = (): boolean => isMobilePlatform()

const systemPrefersDark = (): boolean => {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

export const getTheme = (): ThemeChoice => {
  if (themeIsLocked()) return 'system'
  try {
    const stored = window.localStorage.getItem(THEME_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
  } catch {
    // localStorage unavailable — fall through to system default.
  }
  return 'system'
}

const resolvedTheme = (choice: ThemeChoice = getTheme()): 'light' | 'dark' => {
  return choice === 'dark' || (choice === 'system' && systemPrefersDark()) ? 'dark' : 'light'
}

const THEME_EVENT = 'vetcare:theme'

/** Page background per theme, mirrored in index.html's pre-paint metas. */
const THEME_COLORS = { light: '#f7f8f7', dark: '#101310' }

const syncThemeColor = (dark: boolean) => {
  if (typeof document === 'undefined') return
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = dark ? THEME_COLORS.dark : THEME_COLORS.light
  }
}

/** Reflects the resolved theme on <html> as a `dark`/`light` class. */
export const applyTheme = (choice: ThemeChoice = getTheme()) => {
  const effective = themeIsLocked() ? 'system' : choice
  const dark = resolvedTheme(effective) === 'dark'
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.classList.toggle('light', !dark)
  syncThemeColor(dark)
}

/** Notifies same-window consumers (topbar toggle, Settings select) of a change. */
export const subscribeTheme = (listener: () => void): (() => void) => {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(THEME_EVENT, listener)
  return () => window.removeEventListener(THEME_EVENT, listener)
}

export const setTheme = (choice: ThemeChoice) => {
  // The mobile shell follows the system theme so native chrome and the
  // WebView cannot disagree; ignore any stale stored choice from a previous
  // desktop profile.
  if (themeIsLocked()) return
  try {
    window.localStorage.setItem(THEME_KEY, choice)
  } catch {
    // Choice stays session-only when persistence is unavailable.
  }
  // Suppress color transitions for one frame: otherwise every themed surface
  // animates at once and the switch smears.
  const root = document.documentElement
  root.classList.add('theme-switching')
  applyTheme(choice)
  // Force a style flush so the new colors commit while transitions are off.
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

export const watchSystemTheme = (): () => void => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia('(prefers-color-scheme: dark)')
  query.addEventListener('change', onSystemThemeChange)
  return () => query.removeEventListener('change', onSystemThemeChange)
}
